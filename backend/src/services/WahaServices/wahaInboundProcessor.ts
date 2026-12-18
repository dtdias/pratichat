import crypto from "crypto";
import fs from "fs";
import path from "path";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { applyInboundEdit, handleInboundCall, processInboundMessage, InboundResult } from "../InboundMessage/InboundMessageService";
import { mapWahaCall, mapWahaEdit, mapWahaMessage, resolveWahaChatId } from "../InboundMessage/wahaMapper";
import { InboundMessage } from "../InboundMessage/types";
import WahaClient from "./WahaClient";
import { WhatsAppGatewayError } from "../WhatsAppGateway";
import { revokeWahaMessage, updateWahaMessageAck } from "./WahaMessageService";
import { enqueueWahaInbound, recordInboundFailure, startWahaInboundWorkers, WahaInboundJob, WahaInboundKind } from "./wahaInboundQueue";
import { sanitizeError } from "./safeError";
import { isBotStageError } from "../InboundMessage/bots/botStage";

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

/** Extensão segura: só [a-zA-Z0-9]; sem nada válido, "bin". */
const safeExtension = (raw: string): string => {
  const clean = raw.replace(/[^a-zA-Z0-9]/g, "");
  return clean ? `.${clean}` : ".bin";
};

/** Id seguro para nome de arquivo. Se a sanitização esvazia o id, usa um hash do id original. */
const safeIdPart = (id: string): string => {
  const clean = id.replace(/[^a-zA-Z0-9_-]/g, "");
  if (clean) return clean;
  return crypto.createHash("sha256").update(String(id)).digest("hex").slice(0, 16);
};

/**
 * Nome determinístico da mídia: waha-<whatsappId>-<id><ext>. Depende só da conexão e do id da
 * mensagem, então o retry reaproveita o mesmo arquivo.
 */
export const wahaMediaFileName = (whatsappId: number, msg: InboundMessage): string => {
  const ext = safeExtension(
    path.extname(msg.media?.filename || "") || (msg.media?.mimetype?.split("/")[1]?.split(";")[0] || "")
  );
  return `waha-${whatsappId}-${safeIdPart(msg.id)}${ext}`;
};

/**
 * Baixa a mídia para public/ (nome determinístico). Se o arquivo já existe (retry anterior),
 * reaproveita e devolve downloaded=false: quem chamou NÃO pode descartá-lo.
 */
export const saveWahaMedia = async (
  whatsappId: number,
  msg: InboundMessage
): Promise<{ fileName: string; downloaded: boolean } | null> => {
  if (!msg.media?.url) return null;
  fs.mkdirSync(publicFolder, { recursive: true });
  const fileName = wahaMediaFileName(whatsappId, msg);
  const dest = path.join(publicFolder, fileName);
  if (fs.existsSync(dest)) return { fileName, downloaded: false };

  // baixa em .part e renomeia: um download interrompido nunca vira arquivo "final"
  const partial = `${dest}.part`;
  await new WahaClient().downloadMedia(msg.media.url, partial);
  fs.renameSync(partial, dest);
  return { fileName, downloaded: true };
};

/** Descarta a mídia baixada nesta tentativa (criação falhou). Só nomes waha-<n>-*. */
export const discardWahaMedia = (fileName: string): void => {
  if (!/^waha-\d+-[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(fileName)) return;
  try {
    fs.unlinkSync(path.join(publicFolder, fileName));
  } catch (error) {
    logger.warn({ event: "waha_media_discard_failed", file: fileName }, "[WAHA] não foi possível remover mídia órfã");
  }
};

/** Chave de ordenação (chat) de cada tipo de evento: define o shard. */
export const chatKeyOf = (kind: WahaInboundKind, payload: any): string => {
  if (kind === "call") return payload?.from || "";
  if (kind === "revoked") return resolveWahaChatId(payload?.after || payload?.before || {}) || "";
  return resolveWahaChatId(payload) || "";
};

/** Id do evento de negócio (mensagem/chamada/edição) para log e registro de falha. */
export const messageIdOf = (kind: WahaInboundKind, payload: any): string | null => {
  if (kind === "edited") return payload?.editedMessageId || payload?.id || null;
  if (kind === "revoked") return payload?.revokedMessageId || payload?.after?.id || payload?.before?.id || null;
  return payload?.id ?? null;
};

/** Processa um job uma vez. Carrega a conexão atual pelo id (não usa instância antiga). */
export const processWahaInboundJob = async (job: WahaInboundJob): Promise<InboundResult> => {
  const whatsapp = await Whatsapp.findByPk(job.whatsappId);
  if (!whatsapp) return { status: "skipped", reason: "connection_not_found" };

  if (job.kind === "message") {
    const msg = mapWahaMessage(job.payload);
    if (!msg) return { status: "skipped", reason: "unmappable" };
    return processInboundMessage(whatsapp, msg, {
      saveMedia: m => saveWahaMedia(whatsapp.id, m),
      discardMedia: discardWahaMedia
    });
  }
  if (job.kind === "edited") {
    const edit = mapWahaEdit(job.payload);
    if (!edit) return { status: "skipped", reason: "unmappable" };
    return applyInboundEdit(whatsapp, edit);
  }
  if (job.kind === "call") {
    const call = mapWahaCall(job.payload);
    if (!call) return { status: "skipped", reason: "unmappable" };
    return handleInboundCall(whatsapp, call);
  }
  if (job.kind === "ack") {
    await updateWahaMessageAck(whatsapp, job.payload);
    return { status: "processed", messageId: job.payload?.id };
  }
  if (job.kind === "revoked") {
    await revokeWahaMessage(whatsapp, job.payload);
    return { status: "processed", messageId: messageIdOf("revoked", job.payload) || undefined };
  }
  return { status: "skipped", reason: "unknown_kind" };
};

// Códigos de infraestrutura (rede, conexão, Postgres) — qualquer um destes é transitório.
const TRANSIENT_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ECONNABORTED", "EPIPE", "EAI_AGAIN", "EHOSTUNREACH",
  "MaxRetriesPerRequestError"
]);
// Códigos do Postgres (SQLSTATE): deadlock, serialização, shutdown, conexão recusada, sem conexões.
const TRANSIENT_PG_CODES = new Set(["40P01", "40001", "57P01", "57P03", "53300"]);
const DETERMINISTIC_NAMES = /ValidationError|UniqueConstraintError|ForeignKeyConstraintError|ConstraintError/;
const TRANSIENT_NAMES = /^(SequelizeConnection|ConnectionError|ConnectionRefusedError|ConnectionTimedOutError|ConnectionAcquireTimeoutError|SequelizeHostNotFound|SequelizeConnectionAcquireTimeout|MaxRetriesPerRequestError)/;
// Último recurso: só para erro SEM código e sem nome próprio, com frase típica de infraestrutura.
const TRANSIENT_MESSAGE = /connection terminated|connection is closed|socket hang up|connect timeout|timed out|\bECONN|\bETIMEDOUT/i;

const pgCodeOf = (error: any): string | undefined => {
  const code = error?.original?.code ?? error?.parent?.code;
  return typeof code === "string" ? code : undefined;
};

/**
 * Classifica o erro: true só para INFRAESTRUTURA (banco/Redis fora, timeout, rede, 5xx e 429 do
 * WAHA). Determinísticos (AppError de negócio, validação, unique/FK, payload, bugs) são falha
 * definitiva. AppError com `cause` transitório (ERR_SENDING_WAPP_MSG com WAHA fora) é transitório.
 */
export const isTransientError = (error: any, depth = 0): boolean => {
  if (!error || depth > 4) return false;
  const name = String(error.name || "");
  if (DETERMINISTIC_NAMES.test(name)) return false;

  if (TRANSIENT_CODES.has(error.code)) return true;
  const pg = pgCodeOf(error);
  if (pg && (TRANSIENT_PG_CODES.has(pg) || pg.startsWith("08"))) return true;
  if (TRANSIENT_NAMES.test(name)) return true;

  if (error instanceof WhatsAppGatewayError) {
    if (error.code === "WAHA_TIMEOUT" || error.code === "WAHA_UNREACHABLE") return true;
    return error.code === "WAHA_HTTP_ERROR" && ((error.status || 0) >= 500 || error.status === 429);
  }
  const status = error.response?.status;
  if (typeof status === "number") return status >= 500 || status === 429;
  if (error.request && !error.response) return true; // axios sem resposta (rede)

  if (error.cause && isTransientError(error.cause, depth + 1)) return true;

  // Sem código e sem nome próprio (Error genérico): a frase decide, como último recurso
  const generic = error.code === undefined && (name === "" || name === "Error");
  return generic && TRANSIENT_MESSAGE.test(String(error.message || ""));
};

/**
 * Retry EM LINHA: tenta de novo sem liberar o shard (preserva a ordem do chat). Só repete erros
 * transitórios (isRetryable, padrão isTransientError). Espera base * 2^(tentativa-1): 2, 4, 8, 16 s.
 */
export const runWithRetry = async <T>(
  work: () => Promise<T>,
  opts: {
    attempts: number;
    /** limite de tentativas por erro (ex.: etapas de bot têm menos); padrão: attempts */
    attemptsFor?: (error: unknown) => number;
    baseMs: number;
    sleep: (ms: number) => Promise<void>;
    isRetryable?: (error: unknown) => boolean;
    onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
  }
): Promise<T> => {
  const retryable = opts.isRetryable ?? ((error: unknown) => isTransientError(error));
  let lastError: unknown;
  for (let attempt = 1; attempt <= opts.attempts; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      lastError = error;
      const limit = Math.min(opts.attempts, opts.attemptsFor ? opts.attemptsFor(error) : opts.attempts);
      if (!retryable(error) || attempt >= limit) break;
      const delayMs = opts.baseMs * 2 ** (attempt - 1);
      if (opts.onRetry) opts.onRetry(error, attempt, delayMs);
      await opts.sleep(delayMs);
    }
  }
  throw lastError;
};

const retryAttempts = (): number => Number(process.env.WAHA_INBOUND_RETRY_ATTEMPTS) || 5;
/**
 * Tentativas em linha para erro de ETAPA DE BOT. Padrão 2 (1 retry): cada tentativa pode gastar até
 * WAHA_BOT_BUDGET_MS (110 s); com 2, o pior caso de head-of-line do shard é ~2×110 s + 2 s ≈ 3,7 min
 * (com 5 seriam ~9 min). O retry continua sem chamar a IA/Typebot de novo (marcadores).
 */
const botRetryAttempts = (): number => Number(process.env.WAHA_BOT_RETRY_ATTEMPTS) || 2;
const retryBaseMs = (): number => Number(process.env.WAHA_INBOUND_RETRY_BASE_MS) || 2000;

/**
 * Worker: processa com retry em linha (só infraestrutura). Falha definitiva: log error com ids e
 * resumo do erro (sem conteúdo, sem config/headers), registro na lista waha:inbound:failed (também
 * só o resumo) e rethrow. Se o registro no Redis falhar, fica só o log.
 */
export const processWahaInboundJobWithRetry = async (job: WahaInboundJob): Promise<InboundResult> => {
  const messageId = messageIdOf(job.kind, job.payload);
  const chatId = chatKeyOf(job.kind, job.payload);
  let attemptsUsed = 0;
  try {
    return await runWithRetry(
      () => {
        attemptsUsed += 1;
        return processWahaInboundJob(job);
      },
      {
        attempts: retryAttempts(),
        attemptsFor: error => (isBotStageError(error) ? botRetryAttempts() : retryAttempts()),
        baseMs: retryBaseMs(),
        sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
        isRetryable: isTransientError,
        onRetry: (error, attempt, delayMs) =>
          logger.warn(
            { event: "waha_inbound_retry", kind: job.kind, messageId, chatId, attempt, delayMs, error: sanitizeError(error) },
            "[WAHA] falha transitória na entrada; tentando de novo em linha"
          )
      }
    );
  } catch (error) {
    const summary = sanitizeError(error);
    const retryable = isTransientError(error);
    logger.error(
      { event: "waha_inbound_failed", kind: job.kind, messageId, chatId, attempts: attemptsUsed, retryable, error: summary },
      "[WAHA] entrada falhou definitivamente; registrada em waha:inbound:failed"
    );
    try {
      await recordInboundFailure({ kind: job.kind, messageId, chatId, whatsappId: job.whatsappId, attempts: attemptsUsed, retryable, error: summary });
    } catch (recordError) {
      logger.error(
        { event: "waha_inbound_failure_record_failed", kind: job.kind, messageId, chatId, error: sanitizeError(recordError) },
        "[WAHA] não foi possível registrar a falha no Redis; só o log guarda o registro"
      );
    }
    throw error;
  }
};

/**
 * Liga os workers da fila COM o retry em linha. Único ponto de ligação (usado pelo server.ts),
 * para que o worker nunca rode sem o wrapper de retry e de registro de falhas.
 */
export const startWahaInboundProcessing = (): void => {
  startWahaInboundWorkers(processWahaInboundJobWithRetry);
};

/**
 * Chave do evento de ack. Sem id no envelope, o eventId inclui o valor do ack: acks sucessivos
 * da mesma mensagem (ex.: 1 e depois 2) não são descartados como duplicados.
 */
export const ackEventId = (payload: any): string =>
  `${payload?.id ?? "ack"}-ack${payload?.ack ?? "x"}-${payload?.ackName ?? ""}`;

/**
 * Despacho dos eventos do webhook. Mensagens, edições, chamadas, ack e revogação vão para a
 * fila (chave = chat). Reação: ignorada com log debug nesta etapa. Sessão e demais: inline.
 * envelopeId: id do envelope do WAHA (quando vier). Lança InboundEnqueueError se o
 * enfileiramento falhar (o controller responde 503).
 */
export const dispatchWahaEvent = async (
  whatsappId: number,
  event: string,
  payload: any,
  envelopeId?: string
): Promise<"queued" | "ignored" | "inline"> => {
  const kindByEvent: Record<string, WahaInboundKind> = {
    "message": "message",
    "message.any": "message",
    "message.edited": "edited",
    "call.received": "call",
    "message.ack": "ack",
    "message.revoked": "revoked"
  };
  const kind = kindByEvent[event];
  if (kind) {
    const fallback = kind === "ack" ? ackEventId(payload) : payload?.id ?? `${event}-${Date.now()}`;
    await enqueueWahaInbound(chatKeyOf(kind, payload), envelopeId || String(fallback), { whatsappId, kind, payload });
    return "queued";
  }
  if (event === "message.reaction") {
    // Reações não são exibidas pela UI nesta etapa: ignoradas com log debug.
    logger.debug({ event, id: payload?.id }, "[WAHA] reação ignorada nesta etapa");
    return "ignored";
  }
  return "inline";
};
