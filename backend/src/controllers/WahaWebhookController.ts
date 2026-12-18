import { Request, Response } from "express";
import { logger } from "../utils/logger";
import { processWahaWebhook } from "../services/WahaServices/WahaMessageService";
import { findWahaConnectionBySession } from "../services/WahaServices/wahaConnectionIndex";
import { dispatchWahaEvent } from "../services/WahaServices/wahaInboundProcessor";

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

  // Índice por nome de sessão (cache com TTL), não findAll a cada evento
  const whatsapp = await findWahaConnectionBySession(session);
  if (!whatsapp) {
    logger.warn({ event, session }, "[WAHA] webhook para sessão sem conexão no banco (404)");
    return res.status(404).json({ error: "WAHA session not found" });
  }

  // Mensagens/edições/chamadas/ack/revogação: enfileiradas (200 imediato). Demais: síncronos.
  // id do envelope quando vier; o dispatch deriva a chave quando não vier (ex.: ack com valor)
  const envelopeId = req.body?.id ? String(req.body.id) : undefined;
  let outcome: "queued" | "ignored" | "inline";
  try {
    outcome = await dispatchWahaEvent(whatsapp.id, event, payload, envelopeId);
  } catch (error) {
    // Redis parado/lento: 503 para o WAHA reentregar (o jobId evita duplicata na reentrega)
    logger.error(
      { event: "waha_webhook_503", webhookEvent: event, session, envelopeId, error: (error as Error)?.message },
      "[WAHA] fila de entrada indisponível; webhook respondido com 503 para reentrega"
    );
    return res.status(503).json({ error: "Inbound queue unavailable, retry later" });
  }
  if (outcome === "inline") {
    await processWahaWebhook(whatsapp, event, payload);
  }
  return res.status(200).json({ received: true });
};
