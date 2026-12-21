import ListWhatsAppsService from "../WhatsappService/ListWhatsAppsService";
import { StartWhatsAppSession } from "./StartWhatsAppSession";
import * as Sentry from "@sentry/node";
import { isWahaProvider } from "../WahaServices/WahaSessionService";
import { logger } from "../../utils/logger";

/**
 * Sobe as sessões da empresa. Etapa 4: só conexões WAHA. Conexão legada (não WAHA) não sobe Baileys
 * e é registrada no log (ela precisa migrar para WAHA; a migração é da etapa 5).
 */
export const StartAllWhatsAppsSessions = async (
  companyId: number
): Promise<void> => {
  try {
    const whatsapps = await ListWhatsAppsService({ companyId });
    if (whatsapps.length > 0) {
      whatsapps.forEach(whatsapp => {
        if (!isWahaProvider(whatsapp)) {
          logger.warn({ event: "legacy_connection_skipped", whatsappId: whatsapp.id, companyId }, "conexão legada: migre para WAHA");
          return;
        }
        StartWhatsAppSession(whatsapp, companyId);
      });
    }
  } catch (e) {
    Sentry.captureException(e);
  }
};
