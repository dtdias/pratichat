import { initWASocket } from "../../libs/wbot";
import Whatsapp from "../../models/Whatsapp";
import { wbotMessageListener } from "./wbotMessageListener";
import { getIO } from "../../libs/socket";
import wbotMonitor from "./wbotMonitor";
import { logger } from "../../utils/logger";
import * as Sentry from "@sentry/node";
import { isWahaProvider, startWahaSession } from "../WahaServices/WahaSessionService";
import { sanitizeError, toSentryError } from "../WahaServices/safeError";
import { toPublicWhatsapp } from "../../helpers/publicSecrets";

export const StartWhatsAppSession = async (
  whatsapp: Whatsapp,
  companyId: number
): Promise<void> => {
  if (isWahaProvider(whatsapp)) {
    try {
      await startWahaSession(whatsapp, companyId);
    } catch (err) {
      // WAHA: resumo sanitizado (o erro do axios leva X-Api-Key em config.headers)
      Sentry.captureException(toSentryError(err));
      logger.error(sanitizeError(err), "[WAHA] falha ao iniciar sessão");
    }
    return;
  }

  await whatsapp.update({ status: "OPENING" });

  const io = getIO();
  io.to(`company-${whatsapp.companyId}-mainchannel`).emit("whatsappSession", {
    action: "update",
    session: toPublicWhatsapp(whatsapp)
  });

  try {
    const wbot = await initWASocket(whatsapp);
    wbotMessageListener(wbot, companyId);
    wbotMonitor(wbot, whatsapp, companyId);
  } catch (err) {
    Sentry.captureException(err);
    logger.error(err);
  }
};
