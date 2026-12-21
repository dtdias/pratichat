import AppError from "../../errors/AppError";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { requireWahaConnection } from "../WahaServices/WahaSessionService";
import { WhatsAppGateway, WhatsAppGatewayError } from "../WhatsAppGateway";

interface IOnWhatsapp {
  jid: string;
  exists: boolean;
}

const digitsOf = (value: string): string => String(value ?? "").replace(/\D/g, "");

/** checkExists com timeout interativo e checagem prévia de sessão (erro rápido). */
export const checkWahaNumberInteractive = (whatsapp: Whatsapp, number: string) =>
  WhatsAppGateway.checkExists(whatsapp, number, { interactive: true });

/**
 * Converte erro do gateway em AppError 503 para request do usuário.
 * Registra o code tipado do gateway no log.
 */
export const toWahaAppError = (error: unknown): AppError => {
  const code = error instanceof WhatsAppGatewayError ? error.code : "UNEXPECTED";
  logger.warn(`WAHA checkExists falhou: ${code}`);
  const sessionDown = code === "WAHA_SESSION_NOT_WORKING" || code === "WAHA_SESSION_NOT_FOUND";
  return new AppError(sessionDown ? "ERR_WAHA_SESSION_NOT_WORKING" : "ERR_WAHA_UNAVAILABLE", 503);
};

/**
 * Conexão explícita (whatsapp) tem prioridade sobre a padrão da empresa.
 * Número inexistente lança Error("ERR_CHECK_NUMBER") (mesmo contrato do legado).
 * Etapa 4: só WAHA; conexão legada → "conexão legada: migre para WAHA".
 */
const CheckContactNumber = async (
  number: string,
  companyId: number,
  whatsapp?: Whatsapp
): Promise<IOnWhatsapp> => {
  const connection = whatsapp ?? (await GetDefaultWhatsApp(companyId));
  requireWahaConnection(connection);

  let result;
  try {
    result = await checkWahaNumberInteractive(connection, number);
  } catch (error) {
    throw toWahaAppError(error);
  }
  if (!result.exists || !result.chatId) {
    throw new Error("ERR_CHECK_NUMBER");
  }
  return { jid: result.chatId, exists: true };
};

/**
 * Validação para listas de contato sem lançar quando o número não existe.
 * Erros de infraestrutura (sessão caída, timeout) continuam sendo lançados.
 * Legado: mantém o comportamento anterior (não existe => lança ERR_CHECK_NUMBER).
 */
export const CheckWhatsappNumber = async (
  number: string,
  companyId: number,
  whatsapp?: Whatsapp,
  opts: { interactive?: boolean } = {}
): Promise<{ valid: boolean; number: string }> => {
  const connection = whatsapp ?? (await GetDefaultWhatsApp(companyId));
  requireWahaConnection(connection);

  // interactive: request do usuário (preflight + timeout curto); importação em lote não
  const result = await WhatsAppGateway.checkExists(connection, number, {
    interactive: Boolean(opts.interactive)
  });
  return {
    valid: result.exists,
    number: result.exists && result.chatId ? digitsOf(result.chatId) : digitsOf(number)
  };
};

export default CheckContactNumber;
