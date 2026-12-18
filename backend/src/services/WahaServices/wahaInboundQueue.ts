import BullQueue, { Queue } from "bull";
import { logger } from "../../utils/logger";

/**
 * Fila de entrada do WAHA (separada da fila de envio).
 *
 * Ordem por chat: o Bull não tem grupos nativos. Usamos N filas (shards); o chat é mapeado
 * para um shard por hash (FNV-1a). Cada shard processa um job por vez (concorrência 1).
 * Mensagens do mesmo chat passam pelo mesmo shard, em série, na ordem de chegada.
 *
 * Head-of-line: as filas são globais da instalação. Um chat lento (ou um retry longo) ocupa
 * o shard e atrasa ~1/N de todos os chats. N = WAHA_INBOUND_SHARDS (padrão 8).
 *
 * Retry: NÃO usa o retry do Bull (reordenaria o shard). O processador faz retry em linha
 * (ver wahaInboundProcessor.ts), mantendo o shard ocupado. Bull attempts = 1.
 *
 * Dedup: jobId = `${whatsappId}-${kind}-${envelopeId}`. Bull ignora add com jobId existente
 * (aguardando, ativo ou concluído dentro da janela de removeOnComplete).
 *
 * Enfileiramento com timeout: se o Redis não responder em WAHA_INBOUND_ENQUEUE_TIMEOUT_MS
 * (padrão 3000), enqueueWahaInbound rejeita com InboundEnqueueError e o webhook responde 503.
 * O add pendurado pode ainda concluir depois; o WAHA reentregará e o jobId evita duplicata.
 */

export type WahaInboundKind = "message" | "edited" | "call" | "ack" | "revoked";

export interface WahaInboundJob {
  whatsappId: number;
  kind: WahaInboundKind;
  payload: any;
}

export const WAHA_INBOUND_SHARDS = Number(process.env.WAHA_INBOUND_SHARDS || 8);
const connection = process.env.REDIS_URI || "";

export const enqueueTimeoutMs = (): number => {
  const value = Number(process.env.WAHA_INBOUND_ENQUEUE_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : 3000;
};

export class InboundEnqueueError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, InboundEnqueueError.prototype);
    this.name = "InboundEnqueueError";
  }
}

/** FNV-1a 32 bits, módulo o número de shards. Estável entre processos. */
export const shardForChat = (chatId: string, shards = WAHA_INBOUND_SHARDS): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < chatId.length; i += 1) {
    hash ^= chatId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % shards;
};

export const wahaInboundJobId = (whatsappId: number, kind: WahaInboundKind, eventId: string): string =>
  `${whatsappId}-${kind}-${eventId}`.replace(/[^a-zA-Z0-9_-]/g, "_");

/**
 * Lock e stall. O Bull renova o lock do job ativo enquanto o worker estiver vivo; lockDuration
 * só importa se o processo morrer no meio. Pior caso de um job (retry em linha):
 *   5 tentativas x (timeout WAHA de consulta 20 s + getGroup/mídia 30 s) + esperas 2+4+8+16 s
 *   ~= 5 x 50 s + 30 s = 280 s. Por isso o lock de 120 s é renovado pelo Bull (lockRenewTime
 *   = lockDuration/2) e só expira de verdade se o worker morrer. maxStalledCount: um job que
 *   "estagnou" (worker morreu) mais de N vezes falha em vez de ser reexecutado sem fim.
 */
export const lockDurationMs = (): number => {
  const value = Number(process.env.WAHA_INBOUND_LOCK_MS);
  return Number.isFinite(value) && value > 0 ? value : 120000;
};

export const maxStalledCount = (): number => {
  const value = Number(process.env.WAHA_INBOUND_MAX_STALLED);
  return Number.isFinite(value) && value >= 0 ? value : 1;
};

let queues: Queue<WahaInboundJob>[] | undefined;

const getQueues = (): Queue<WahaInboundJob>[] => {
  if (!queues) {
    queues = Array.from(
      { length: WAHA_INBOUND_SHARDS },
      (_, shard) =>
        new BullQueue<WahaInboundJob>(`WahaInbound${shard}`, connection, {
          settings: {
            lockDuration: lockDurationMs(),
            maxStalledCount: maxStalledCount()
          },
          defaultJobOptions: {
            attempts: 1,
            removeOnComplete: 5000,
            removeOnFail: 1000
          }
        })
    );
  }
  return queues;
};

export interface EnqueueResult {
  jobId: string;
  shard: number;
}

const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new InboundEnqueueError(`timeout de ${ms} ms ao enfileirar (Redis indisponível?)`)),
      ms
    );
    work.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(new InboundEnqueueError(`falha ao enfileirar: ${error?.code || error?.message || "erro"}`));
      }
    );
  });

export const enqueueWahaInbound = async (
  chatKey: string,
  eventId: string,
  job: WahaInboundJob
): Promise<EnqueueResult> => {
  const shard = shardForChat(chatKey || "");
  const jobId = wahaInboundJobId(job.whatsappId, job.kind, eventId);
  try {
    await withTimeout(getQueues()[shard].add(job, { jobId }), enqueueTimeoutMs());
  } catch (error) {
    logger.error(
      { event: "waha_inbound_enqueue_failed", kind: job.kind, whatsappId: job.whatsappId, eventId, shard, error: (error as Error)?.message },
      "[WAHA] falha ao enfileirar evento de entrada (webhook responde 503)"
    );
    throw error;
  }
  return { jobId, shard };
};

/** Liga um worker por shard (concorrência 1). Chamado no boot do servidor. */
export const startWahaInboundWorkers = (
  processor: (job: WahaInboundJob) => Promise<unknown>
): void => {
  getQueues().forEach(queue => {
    queue.process(1, async job => processor(job.data));
  });
};

/** Lista global de falhas definitivas (Redis). Consultável com LRANGE waha:inbound:failed. */
export const INBOUND_FAILED_KEY = "waha:inbound:failed";
export const INBOUND_FAILED_MAX = 1000;

export const recordInboundFailure = async (entry: Record<string, unknown>): Promise<void> => {
  const client = (getQueues()[0] as any).client;
  await client.lpush(INBOUND_FAILED_KEY, JSON.stringify({ at: new Date().toISOString(), ...entry }));
  await client.ltrim(INBOUND_FAILED_KEY, 0, INBOUND_FAILED_MAX - 1);
};

export const listInboundFailures = async (limit = 50): Promise<Record<string, unknown>[]> => {
  const client = (getQueues()[0] as any).client;
  const rows: string[] = await client.lrange(INBOUND_FAILED_KEY, 0, limit - 1);
  return rows.map(row => JSON.parse(row));
};
