import axios from "axios";
import { logger } from "../../../utils/logger";
import { sanitizeError } from "../../WahaServices/safeError";
import { InboundMessage } from "../types";

/**
 * Integrações de fila/conexão (N8N e webhook). Formato NOVO e documentado (DTO neutro), com o payload
 * original do provider em `raw`. Breaking em relação ao Baileys, que enviava o WAMessage inteiro
 * (ver docs/waha-inbound-pipeline.md, "Integrações N8N/webhook").
 */

export interface IntegrationTicket {
  id: number;
  status?: string | null;
  queueId?: number | null;
  userId?: number | null;
}

export interface IntegrationContact {
  id: number;
  name?: string | null;
  number: string;
  isGroup: boolean;
}

export interface IntegrationPayload {
  id: string;
  chatId: string;
  fromMe: boolean;
  body: string;
  type: string;
  media: { url?: string; mimetype?: string; filename?: string } | null;
  quotedId: string | null;
  contact: IntegrationContact;
  ticket: IntegrationTicket;
  whatsappId: number;
  timestamp: number;
  raw: unknown;
}

export const buildIntegrationPayload = (
  msg: InboundMessage,
  ticket: IntegrationTicket,
  contact: IntegrationContact,
  whatsappId: number
): IntegrationPayload => ({
  id: msg.id,
  chatId: msg.chatId,
  fromMe: msg.fromMe,
  body: msg.body,
  type: msg.mediaType ?? "chat",
  media: msg.media
    ? { url: msg.media.url, mimetype: msg.media.mimetype, filename: msg.media.filename }
    : null,
  quotedId: msg.quotedId ?? null,
  contact: {
    id: contact.id,
    name: contact.name ?? null,
    number: contact.number,
    // booleano sempre presente (o contato carregado pelo ticket pode não trazer o campo)
    isGroup: contact.isGroup === true
  },
  ticket: {
    id: ticket.id,
    status: ticket.status ?? null,
    queueId: ticket.queueId ?? null,
    userId: ticket.userId ?? null
  },
  whatsappId,
  timestamp: msg.timestamp,
  raw: msg.raw
});

/**
 * Timeout do POST (padrão 4 s). O POST é feito com await e dentro do shard da conversa: um destino
 * lento atrasa só as mensagens do mesmo shard, por no máximo este tempo por mensagem. Sem retry do POST
 * (um POST repetido duplicaria o efeito no destino).
 */
export const integrationTimeoutMs = (): number => Number(process.env.WAHA_INTEGRATION_TIMEOUT_MS) || 4000;

/**
 * POST da integração. Nunca lança: falha (timeout, 4xx/5xx, rede) vai para o log com resumo
 * sanitizado (sem config/headers). Retorna true se o destino respondeu 2xx.
 */
export const postIntegration = async (url: string, payload: IntegrationPayload): Promise<boolean> => {
  try {
    const response = await axios.post(url, payload, {
      timeout: integrationTimeoutMs(),
      headers: { "Content-Type": "application/json" }
    });
    return response.status >= 200 && response.status < 300;
  } catch (error) {
    logger.warn({ event: "waha_integration_failed", ticketId: payload.ticket.id, error: sanitizeError(error) }, "[WAHA] integração não respondeu; seguindo");
    return false;
  }
};

/**
 * Dispara a integração do tipo. N8N e webhook: POST com o DTO novo. Typebot e OpenAI: ainda não
 * portados (etapa 3): registra e não faz nada.
 */
export const runIntegration = async (
  integration: { type: string; urlN8N?: string | null; id?: number },
  msg: InboundMessage,
  ticket: IntegrationTicket,
  contact: IntegrationContact,
  whatsappId: number
): Promise<boolean> => {
  if (integration.type === "n8n" || integration.type === "webhook") {
    if (!integration.urlN8N) return false;
    return postIntegration(integration.urlN8N, buildIntegrationPayload(msg, ticket, contact, whatsappId));
  }
  // TODO(3): typebot (typebotListener) e OpenAI (handleOpenAi) entram na etapa 3
  logger.info({ event: "waha_integration_pending", type: integration.type }, "[WAHA] integração ainda não suportada no pipeline (etapa 3)");
  return false;
};
