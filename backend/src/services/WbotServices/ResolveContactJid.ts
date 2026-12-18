import AppError from "../../errors/AppError";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import Whatsapp from "../../models/Whatsapp";
import { isWahaProvider } from "../WahaServices/WahaSessionService";
import CheckContactNumber, { checkWahaNumberInteractive, toWahaAppError } from "./CheckNumber";
import CheckIsValidContact from "./CheckIsValidContact";

/**
 * Valida um número para criação/edição de contato e devolve o JID.
 * WAHA: UMA consulta check-exists (com checagem prévia de sessão).
 * Legado: CheckIsValidContact + CheckContactNumber (comportamento anterior).
 * Não existe => AppError ERR_WAPP_INVALID_CONTACT (400), como antes.
 */
const ResolveContactJid = async (
  number: string,
  companyId: number,
  whatsapp?: Whatsapp
): Promise<string> => {
  const connection = whatsapp ?? (await GetDefaultWhatsApp(companyId));

  if (isWahaProvider(connection)) {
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
  }

  await CheckIsValidContact(number, companyId, connection);
  const validNumber = await CheckContactNumber(number, companyId, connection);
  return validNumber.jid;
};

export default ResolveContactJid;
