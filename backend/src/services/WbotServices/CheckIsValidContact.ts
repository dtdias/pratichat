import AppError from "../../errors/AppError";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import Whatsapp from "../../models/Whatsapp";
import { requireWahaConnection } from "../WahaServices/WahaSessionService";
import { checkWahaNumberInteractive, toWahaAppError } from "./CheckNumber";

const CheckIsValidContact = async (
  number: string,
  companyId: number,
  whatsapp?: Whatsapp
): Promise<void> => {
  const connection = whatsapp ?? (await GetDefaultWhatsApp(companyId));
  requireWahaConnection(connection);

  let result;
  try {
    result = await checkWahaNumberInteractive(connection, number);
  } catch (error) {
    // toWahaAppError registra o code tipado do gateway no log
    throw toWahaAppError(error);
  }
  if (!result.exists) {
    throw new AppError("ERR_WAPP_INVALID_CONTACT");
  }
};

export default CheckIsValidContact;
