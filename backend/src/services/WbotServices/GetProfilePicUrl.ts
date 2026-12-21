import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { requireWahaConnection } from "../WahaServices/WahaSessionService";
import { WhatsAppGateway, WhatsAppGatewayError } from "../WhatsAppGateway";

const GetProfilePicUrl = async (
  number: string,
  companyId: number,
  whatsapp?: Whatsapp
): Promise<string> => {
  const connection = whatsapp ?? (await GetDefaultWhatsApp(companyId));
  requireWahaConnection(connection);

  try {
    const url = await WhatsAppGateway.getProfilePicture(connection, number, {
      interactive: true
    });
    return url || "";
  } catch (error) {
    const code = error instanceof WhatsAppGatewayError ? error.code : "UNEXPECTED";
    logger.warn(`Foto de perfil indisponível via WAHA: ${code}`);
    return "";
  }
};

export default GetProfilePicUrl;
