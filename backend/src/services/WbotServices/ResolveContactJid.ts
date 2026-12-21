import AppError from "../../errors/AppError";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import Whatsapp from "../../models/Whatsapp";
import { requireWahaConnection } from "../WahaServices/WahaSessionService";
import { checkWahaNumberInteractive, toWahaAppError } from "./CheckNumber";

/**
 * Valida um número para criação/edição de contato e devolve o JID.
 * WAHA: UMA consulta check-exists (com checagem prévia de sessão).
 * Conexão legada: "conexão legada: migre para WAHA" (etapa 4).
 * Não existe => AppError ERR_WAPP_INVALID_CONTACT (400), como antes.
 */
const ResolveContactJid = async (
  number: string,
  companyId: number,
  whatsapp?: Whatsapp
): Promise<string> => {
  const connection = whatsapp ?? (await GetDefaultWhatsApp(companyId));
  requireWahaConnection(connection);

  let result;
  try {
    result = await checkWahaNumberInteractive(connection, number);
  } catch (error) {
    throw toWahaAppError(error);
  }
  if (!result.exists || !result.chatId) {
    throw new AppError("ERR_WAPP_INVALID_CONTACT");
  }
  return result.chatId;
};

export default ResolveContactJid;
