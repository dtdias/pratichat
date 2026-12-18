import { Request, Response } from "express";
import Whatsapp from "../models/Whatsapp";
import { logger } from "../utils/logger";
import {
  getWahaSessionName
} from "../services/WahaServices/WahaSessionService";
import { processWahaWebhook } from "../services/WahaServices/WahaMessageService";

export const handle = async (req: Request, res: Response): Promise<Response> => {
  const expectedSecret = process.env.WAHA_WEBHOOK_SECRET;
  if (expectedSecret && req.header("X-WAHA-Webhook-Secret") !== expectedSecret) {
    // Sem logar o segredo: a sessão WAHA ainda guarda um segredo antigo (rotacionado no .env).
    logger.warn(
      { event: req.body?.event, session: req.body?.session, headerPresent: Boolean(req.header("X-WAHA-Webhook-Secret")) },
      "[WAHA] webhook recusado (401): segredo diferente do WAHA_WEBHOOK_SECRET atual; sessão com config antiga"
    );
    return res.status(401).json({ error: "Invalid webhook secret" });
  }

  const { event, session, payload } = req.body || {};
  if (!event || !session) {
    return res.status(400).json({ error: "Invalid WAHA event" });
  }

  const whatsapps = await Whatsapp.findAll({ where: { provider: "waha" } });
  const whatsapp = whatsapps.find(item => getWahaSessionName(item) === session);
  if (!whatsapp) {
    logger.warn({ event, session }, "[WAHA] webhook para sessão sem conexão no banco (404)");
    return res.status(404).json({ error: "WAHA session not found" });
  }

  await processWahaWebhook(whatsapp, event, payload);
  return res.status(200).json({ received: true });
};
