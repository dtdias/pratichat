import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import { getWbot } from "../../libs/wbot";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { isWahaProvider } from "../WahaServices/WahaSessionService";
import { WhatsAppGateway, WhatsAppGatewayError } from "../WhatsAppGateway";

const GetProfilePicUrl = async (
  number: string,
  companyId: number,
  whatsapp?: Whatsapp
): Promise<string> => {
  const connection = whatsapp ?? (await GetDefaultWhatsApp(companyId));

  if (isWahaProvider(connection)) {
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
  }

  // Ramo legado (Baileys). Removido na etapa 5.
  const wbot = getWbot(connection.id);

  let profilePicUrl: string;
  try {
    profilePicUrl = await wbot.profilePictureUrl(`${number}@s.whatsapp.net`);
  } catch (error) {
    profilePicUrl = "";
  }

  return profilePicUrl;
};

export default GetProfilePicUrl;
