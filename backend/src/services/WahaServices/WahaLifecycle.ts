import type { WahaSession } from "./WahaClient";
import { mergeWahaSessionConfig, wahaConfigDivergence } from "./WahaUtils";

// Lógica de ciclo de vida da sessão WAHA sem dependências de banco/socket,
// para ser testada com dublês. O WahaSessionService liga isso ao modelo e ao socket.

export interface WahaLifecycleClient {
  getSession(name: string): Promise<WahaSession>;
  createSession(name: string, config: Record<string, unknown>): Promise<WahaSession>;
  updateSession(name: string, config: Record<string, unknown>): Promise<WahaSession>;
  startSession(name: string): Promise<WahaSession>;
  restartSession(name: string): Promise<WahaSession>;
  logoutSession(name: string): Promise<WahaSession>;
  getQrCode(name: string): Promise<string>;
}

export type WahaLogLevel = "info" | "warn" | "error";
export type WahaLog = (
  level: WahaLogLevel,
  message: string,
  context?: Record<string, unknown>
) => void;

const ACTIVE_STATUSES = ["STARTING", "SCAN_QR_CODE", "WORKING"];

// Status de webhook que mapeiam para queda (DISCONNECTED) ou estado transitório. Durante start/reset
// ou com monitor vivo, eles NÃO são gravados: o logout do reset dispara STOPPED e isso fecharia o modal.
const QUEDA_OU_TRANSITORIO = [
  "STOPPED",
  "STARTING",
  "FAILED",
  "PASSKEY_REQUIRED",
  "PASSKEY_CONFIRMATION_REQUIRED"
];

export const shouldIgnoreWebhookStatus = (status: string | undefined, busy: boolean): boolean =>
  busy && !!status && QUEDA_OU_TRANSITORIO.includes(status);

// Status final de uma conexão no prazo do monitor: se o WAHA já está WORKING, conecta; senão desconecta.
export const resolveTimeoutStatus = (sessionStatus?: string): "CONNECTED" | "DISCONNECTED" =>
  sessionStatus === "WORKING" ? "CONNECTED" : "DISCONNECTED";

// Resolve uma promessa em no máximo ms; se estourar, devolve null (não lança).
export const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
  new Promise<T | null>(resolve => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      }
    );
  });

export type StaleQrOutcome =
  | { action: "skip" }
  | { action: "connect" }
  | { action: "disconnect"; message: string };

// Decide o que fazer quando o monitor de QR termina sem conectar/falhar (timeout ou errors).
// - monitor substituído/cancelado (token antigo): não grava nada;
// - banco já fora de qrcode (outra transição ganhou): não grava nada;
// - WAHA WORKING no getSession final: conecta;
// - senão: desconecta com QR vazio e uma mensagem para o log (sem segredo).
export const resolveStaleQrOutcome = (params: {
  result: WahaQrWatchResult;
  isActive: boolean;
  dbStatus?: string;
  wahaStatus?: string | null;
}): StaleQrOutcome => {
  if (!params.isActive) return { action: "skip" };
  if (params.result !== "timeout" && params.result !== "errors") return { action: "skip" };
  if (params.dbStatus !== "qrcode") return { action: "skip" };
  if (params.wahaStatus === "WORKING") return { action: "connect" };
  return {
    action: "disconnect",
    message:
      params.result === "errors"
        ? "monitor de QR parou por erros consecutivos ao consultar o WAHA; clique em Novo QR code"
        : "QR expirou sem leitura no prazo do monitor; clique em Novo QR code"
  };
};

export const isWahaNotFound = (error: any): boolean =>
  error?.response?.status === 404;

// Geração (token) e fila de escrita por conexão. Um processo só mantém um monitor vivo por
// conexão: start/reset/stop/delete trocam a geração, e o monitor antigo para em silêncio.
// Escritas com token só executam se o token ainda for o atual (no momento de executar).
// Limite: é por processo; com várias instâncias do backend cada uma tem o próprio monitor.
export class WahaQrMonitors {
  private generations = new Map<number, number>();
  private chains = new Map<number, Promise<void>>();

  begin(whatsappId: number): number {
    const token = (this.generations.get(whatsappId) ?? 0) + 1;
    this.generations.set(whatsappId, token);
    return token;
  }

  cancel(whatsappId: number): void {
    this.generations.set(whatsappId, (this.generations.get(whatsappId) ?? 0) + 1);
    this.live.delete(whatsappId);
  }

  isCurrent(whatsappId: number, token: number): boolean {
    return this.generations.get(whatsappId) === token;
  }

  // Ocupada = start/reset em andamento (transição) ou monitor vivo. Enquanto ocupada,
  // o webhook não grava os status de queda (ver shouldIgnoreWebhookStatus): quem decide é o fluxo/monitor.
  private transitions = new Map<number, number>();
  private live = new Set<number>();

  enterTransition(whatsappId: number): void {
    this.transitions.set(whatsappId, (this.transitions.get(whatsappId) ?? 0) + 1);
  }

  exitTransition(whatsappId: number): void {
    const next = (this.transitions.get(whatsappId) ?? 1) - 1;
    if (next > 0) this.transitions.set(whatsappId, next);
    else this.transitions.delete(whatsappId);
  }

  markLive(whatsappId: number): void {
    this.live.add(whatsappId);
  }

  clearLive(whatsappId: number): void {
    this.live.delete(whatsappId);
  }

  isBusy(whatsappId: number): boolean {
    return (this.transitions.get(whatsappId) ?? 0) > 0 || this.live.has(whatsappId);
  }

  guardedWrite(
    whatsappId: number,
    token: number | null,
    write: () => Promise<void>
  ): Promise<void> {
    const previous = this.chains.get(whatsappId) ?? Promise.resolve();
    const next = previous.then(async () => {
      if (token !== null && !this.isCurrent(whatsappId, token)) return;
      await write();
    });
    const settled = next.catch(() => undefined);
    this.chains.set(whatsappId, settled);
    // Sem escritas pendentes, a entrada da fila sai do Map (não cresce com o tempo).
    void settled.then(() => {
      if (this.chains.get(whatsappId) === settled) this.chains.delete(whatsappId);
    });
    return next;
  }

  // Entradas de fila ativas (para testes e diagnóstico).
  get pendingChains(): number {
    return this.chains.size;
  }

  // Delete da conexão: cancela o monitor e libera transição/monitor vivo. A geração fica
  // (um inteiro por conexão): apagá-la poderia reaproveitar um token ainda vivo.
  forget(whatsappId: number): void {
    this.cancel(whatsappId);
    this.transitions.delete(whatsappId);
    this.live.delete(whatsappId);
  }
}

// Cria a sessão se não existir; se existir com webhook do Pratichat divergente
// (segredo/URL/eventos/metadata), faz PUT com merge: o restante da config é preservado.
export const ensureWahaSession = async (
  client: WahaLifecycleClient,
  name: string,
  config: Record<string, unknown>,
  log: WahaLog
): Promise<WahaSession> => {
  let session: WahaSession;
  try {
    session = await client.getSession(name);
  } catch (error) {
    if (!isWahaNotFound(error)) throw error;
    log("info", "sessão WAHA inexistente; criando", { session: name });
    return client.createSession(name, config);
  }

  const current = {
    ...(session.config || {}),
    metadata: session.metadata ?? (session.config as any)?.metadata
  };
  const divergence = wahaConfigDivergence(current, config);
  if (divergence.critical.length === 0 && divergence.nonCritical.length === 0) return session;

  // Não crítica (retries/metadata) numa sessão CONECTADA: não reinicia agora. O PUT reinicia a sessão
  // (WAHA), e em deploy isso derrubaria todas as conexões de uma vez. Aplica-se na próxima reconexão.
  if (divergence.critical.length === 0 && session.status === "WORKING") {
    log("info", "divergência não crítica numa sessão conectada; aplicada na próxima reconexão", {
      session: name,
      fields: divergence.nonCritical
    });
    return session;
  }

  log("warn", "webhook do Pratichat divergente; atualizando preservando o restante da config", {
    session: name,
    status: session.status,
    fields: [...divergence.critical, ...divergence.nonCritical]
  });
  await client.updateSession(name, mergeWahaSessionConfig(session.config, config));
  return client.getSession(name);
};

// Inicia de forma idempotente: WORKING não reinicia; FAILED é reiniciado;
// demais estados recebem start. Se o start falhar mas o WAHA já estiver
// ativo (corrida/duplicidade), trata como sucesso.
export const startWahaSessionFlow = async (
  client: WahaLifecycleClient,
  name: string,
  config: Record<string, unknown>,
  log: WahaLog
): Promise<WahaSession> => {
  const current = await ensureWahaSession(client, name, config, log);

  if (current.status === "WORKING") {
    log("info", "sessão WAHA já conectada; nada a iniciar", { session: name });
    return current;
  }

  try {
    if (current.status === "FAILED") {
      await client.restartSession(name);
    } else {
      await client.startSession(name);
    }
  } catch (error: any) {
    const after = await client.getSession(name).catch(() => null);
    if (after && ACTIVE_STATUSES.includes(after.status)) {
      log("warn", "start WAHA falhou, mas sessão já ativa; seguindo", {
        session: name,
        status: after.status,
        httpStatus: error?.response?.status
      });
      return after;
    }
    throw error;
  }

  return client.getSession(name);
};

export interface WahaQrWatchOptions {
  getStatus: () => Promise<string | undefined>;
  getQr: () => Promise<string>;
  onStatus: (status: string) => Promise<void>;
  onQr: (qr: string) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  intervalMs: number;
  maxMs: number;
  maxConsecutiveErrors?: number;
  // false = este monitor foi substituído/cancelado: sai sem gravar nada.
  isActive?: () => boolean;
  log: WahaLog;
}

export type WahaQrWatchResult =
  | "connected"
  | "failed"
  | "stopped"
  | "timeout"
  | "errors"
  | "cancelled";

// Acompanha a sessão enquanto pareia: a cada intervalo lê o status e, em SCAN_QR_CODE,
// busca o QR (só emite quando muda). Para em WORKING/FAILED/STOPPED, no limite de tempo,
// após erros consecutivos ou quando é substituído (isActive falso).
// Complementa o webhook session.status (que não chega se o segredo/URL estiverem errados).
export const watchWahaQrCode = async (
  options: WahaQrWatchOptions
): Promise<WahaQrWatchResult> => {
  const isActive = options.isActive ?? (() => true);
  const started = options.now();
  const maxErrors = options.maxConsecutiveErrors ?? 5;
  let lastStatus: string | undefined;
  let lastQr = "";
  let errors = 0;

  while (isActive() && options.now() - started < options.maxMs) {
    try {
      const status = await options.getStatus();
      if (!isActive()) return "cancelled";
      errors = 0;

      // Sem SCAN_QR_CODE não há QR válido: zera o último para emitir o próximo.
      if (status !== "SCAN_QR_CODE") lastQr = "";

      if (status && status !== lastStatus) {
        lastStatus = status;
        await options.onStatus(status);
      }

      if (status === "SCAN_QR_CODE") {
        const qr = await options.getQr();
        if (!isActive()) return "cancelled";
        if (qr && qr !== lastQr) {
          lastQr = qr;
          await options.onQr(qr);
        }
      } else if (status === "WORKING") {
        return "connected";
      } else if (status === "FAILED") {
        return "failed";
      } else if (status === "STOPPED") {
        return "stopped";
      }
    } catch (error: any) {
      if (!isActive()) return "cancelled";
      errors += 1;
      options.log("warn", "falha ao consultar status/QR da sessão WAHA", {
        attempt: errors,
        httpStatus: error?.response?.status
      });
      if (errors >= maxErrors) return "errors";
    }

    await options.sleep(options.intervalMs);
  }

  return isActive() ? "timeout" : "cancelled";
};
