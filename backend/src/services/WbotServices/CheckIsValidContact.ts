import AppError from "../../errors/AppError";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import { getWbot } from "../../libs/wbot";
import Whatsapp from "../../models/Whatsapp";
import { isWahaProvider } from "../WahaServices/WahaSessionService";
import { checkWahaNumberInteractive, toWahaAppError } from "./CheckNumber";

const CheckIsValidContact = async (
  number: string,
  companyId: number,
  whatsapp?: Whatsapp
): Promise<void> => {
  const connection = whatsapp ?? (await GetDefaultWhatsApp(companyId));

  if (isWahaProvider(connection)) {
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
    return;
  }

  // Ramo legado (Baileys). Removido na etapa 5.
  const wbot = getWbot(connection.id);

  try {
    const isValidNumber = await wbot.onWhatsApp(`${number}`);
    if (!isValidNumber) {
      throw new AppError("invalidNumber");
    }
  } catch (err: any) {
    if (err.message === "invalidNumber") {
      throw new AppError("ERR_WAPP_INVALID_CONTACT");
    }
    throw new AppError("ERR_WAPP_CHECK_CONTACT");
  }
};

export default CheckIsValidContact;
