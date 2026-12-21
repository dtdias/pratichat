import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import { getIO } from "../../libs/socket";
import WahaClient, { WahaSession } from "./WahaClient";
import {
  ensureWahaSession,
  isWahaNotFound,
  startWahaSessionFlow,
  resolveStaleQrOutcome,
  watchWahaQrCode,
  withTimeout,
  WahaLog,
  WahaQrMonitors
} from "./WahaLifecycle";
import { toSentryError } from "./safeError";
import { toPublicWhatsapp } from "../../helpers/publicSecrets";
import {
  buildWahaSessionConfig,
  getWahaChatId,
  getWahaFailureReason,
  getWahaSessionName,
  mapWahaStatus
} from "./WahaUtils";

export const isWahaProvider = (whatsapp: Pick<Whatsapp, "provider">): boolean =>
  whatsapp.provider === "waha";

/**
 * Etapa 4: o envio, leitura, exclusão e consulta só existem pelo WAHA. Conexão que não é WAHA (legada,
 * Baileys) falha com erro claro. Sem fallback: a migração das conexões legadas é da etapa 5 (migration).
 */
export const LEGACY_CONNECTION_MESSAGE = "conexão legada: migre para WAHA";
export const requireWahaConnection = (whatsapp: Pick<Whatsapp, "provider"> | null | undefined): void => {
  if (!whatsapp || !isWahaProvider(whatsapp)) throw new AppError(LEGACY_CONNECTION_MESSAGE, 400);
};

export { getWahaChatId, getWahaSessionName, mapWahaStatus };

const QR_WATCH_INTERVAL_MS = Number(process.env.WAHA_QR_REFRESH_MS || 15000);
const QR_WATCH_MAX_MS = Number(process.env.WAHA_QR_WATCH_MAX_MS || 5 * 60 * 1000);
// Tempo máximo do getSession final ao sair do monitor (WAHA lento/inacessível não trava a fila).
const STALE_CHECK_TIMEOUT_MS = 5000;

const wahaLog: WahaLog = (level, message, context = {}) => {
  logger[level](context, `[WAHA] ${message}`);
};

const emitSession = async (whatsapp: Whatsapp): Promise<void> => {
  const io = getIO();
  io.to(`company-${whatsapp.companyId}-mainchannel`).emit(
    `company-${whatsapp.companyId}-whatsappSession`,
    { action: "update", session: toPublicWhatsapp(whatsapp) }
  );
};

export const updateWahaSession = async (
  whatsapp: Whatsapp,
  session: Partial<WahaSession>
): Promise<Whatsapp> => {
  const status = mapWahaStatus(session.status);
  const update: Record<string, unknown> = { status };

  if (status === "CONNECTED") {
    update.qrcode = "";
    update.retries = 0;
  }

  if (status !== "qrcode") {
    update.qrcode = "";
  }

  await whatsapp.update(update);
  await emitSession(whatsapp);
  return whatsapp;
};

const qrMonitors = new WahaQrMonitors();

// Escritas de start/reset/stop/webhook de uma conexão, serializadas com o monitor.
export const runWahaWrite = (
  whatsappId: number,
  write: () => Promise<void>
): Promise<void> => qrMonitors.guardedWrite(whatsappId, null, write);

// Grava o QR só se a conexão ainda estiver em qrcode, o QR não for vazio e não for igual ao atual.
// Assim um QR vazio ou um QR antigo nunca sobrescreve o que já está no banco.
export const applyWahaQrCode = async (whatsappId: number, qrcode: string): Promise<boolean> => {
  if (!qrcode) return false;
  const current = await Whatsapp.findByPk(whatsappId);
  if (!current || current.status !== "qrcode" || current.qrcode === qrcode) return false;
  await current.update({ qrcode });
  await emitSession(current);
  return true;
};

// Monitor em background (não bloqueia a resposta HTTP). Mantém o QR atualizado no banco e no
// socket enquanto a sessão estiver em SCAN_QR_CODE. Cada chamada troca a geração: o monitor
// anterior sai em silêncio. Se o prazo estourar, a conexão vai para DISCONNECTED com QR vazio
// e o log pede "Novo QR code" (a escolha evita deixar um status qrcode sem QR válido).
const followWahaQrCode = (whatsappId: number, companyId: number): void => {
  const token = qrMonitors.begin(whatsappId);
  qrMonitors.markLive(whatsappId);
  const isActive = () => qrMonitors.isCurrent(whatsappId, token);
  const write = (fn: () => Promise<void>) => qrMonitors.guardedWrite(whatsappId, token, fn);
  const client = new WahaClient();
  const name = getWahaSessionName({ id: whatsappId, companyId });

  watchWahaQrCode({
    isActive,
    getStatus: async () => {
      const session = await client.getSession(name);
      if (session.status === "FAILED") {
        wahaLog("error", "sessão WAHA em FAILED", {
          session: name,
          reason: getWahaFailureReason(session)
        });
      }
      return session.status;
    },
    getQr: () => client.getQrCode(name),
    onStatus: status =>
      write(async () => {
        const current = await Whatsapp.findByPk(whatsappId);
        if (!current) return;
        if (mapWahaStatus(status) === "qrcode") {
          // Não toca em qrcode: o QR vem por onQr.
          await current.update({ status: "qrcode" });
          await emitSession(current);
          return;
        }
        await updateWahaSession(current, { status });
      }),
    onQr: qrcode => write(async () => {
      await applyWahaQrCode(whatsappId, qrcode);
    }),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    now: () => Date.now(),
    intervalMs: QR_WATCH_INTERVAL_MS,
    maxMs: QR_WATCH_MAX_MS,
    log: wahaLog
  })
    .then(async result => {
      wahaLog("info", "monitor de QR encerrado", { session: name, result });
      if (result !== "timeout" && result !== "errors") return;
      // Na fila, com o token atual: se o monitor foi substituído, nada é gravado.
      await write(async () => {
        const current = await Whatsapp.findByPk(whatsappId);
        if (!current || current.status !== "qrcode") return;
        // Confere o WAHA com timeout curto (WAHA inacessível não pode travar a fila).
        const last = await withTimeout(client.getSession(name), STALE_CHECK_TIMEOUT_MS);
        const outcome = resolveStaleQrOutcome({
          result,
          isActive: isActive(),
          dbStatus: current.status,
          wahaStatus: last?.status ?? null
        });
        if (outcome.action === "skip") return;
        if (outcome.action === "connect") {
          await updateWahaSession(current, { status: "WORKING" });
          wahaLog("info", "monitor encerrou, mas a sessão está WORKING; conectada", { session: name, result });
          return;
        }
        await current.update({ status: "DISCONNECTED", qrcode: "" });
        await emitSession(current);
        wahaLog("warn", outcome.message, { session: name, wahaStatus: last?.status ?? null });
      });
    })
    .catch(error => {
      wahaLog("error", "monitor de QR falhou", {
        session: name,
        error: String(error?.message || error)
      });
      Sentry.captureException(toSentryError(error));
    })
    .finally(() => {
      if (isActive()) qrMonitors.clearLive(whatsappId);
    });
};

// Start/reset: invalida o monitor anterior e marca a conexão como ocupada (transição) até o
// fim do fluxo. Durante a transição o webhook não grava quedas (STOPPED etc.).
const runWahaStart = async (whatsapp: Whatsapp, logoutFirst: boolean): Promise<void> => {
  qrMonitors.cancel(whatsapp.id);
  qrMonitors.enterTransition(whatsapp.id);
  try {
    await runWahaStartFlow(whatsapp, logoutFirst);
  } finally {
    qrMonitors.exitTransition(whatsapp.id);
  }
};

const runWahaStartFlow = async (whatsapp: Whatsapp, logoutFirst: boolean): Promise<void> => {
  const client = new WahaClient();
  const name = getWahaSessionName(whatsapp);
  const config = buildWahaSessionConfig(whatsapp);

  await runWahaWrite(whatsapp.id, async () => {
    await whatsapp.update({ status: "OPENING", qrcode: "" });
    await emitSession(whatsapp);
  });

  try {
    if (logoutFirst) {
      await ensureWahaSession(client, name, config, wahaLog);
      try {
        await client.logoutSession(name);
      } catch (error: any) {
        if (!isWahaNotFound(error)) {
          wahaLog("warn", "logout da sessão falhou; seguindo para start", {
            session: name,
            httpStatus: error?.response?.status
          });
        }
      }
    }

    const session = await startWahaSessionFlow(client, name, config, wahaLog);
    await runWahaWrite(whatsapp.id, async () => {
      await updateWahaSession(whatsapp, session);
    });
    followWahaQrCode(whatsapp.id, whatsapp.companyId);
  } catch (error: any) {
    wahaLog("error", "falha ao iniciar sessão WAHA", {
      session: name,
      httpStatus: error?.response?.status,
      detail: error?.response?.data?.message || String(error?.message || error)
    });
    await runWahaWrite(whatsapp.id, async () => {
      await whatsapp.update({ status: "DISCONNECTED" });
      await emitSession(whatsapp);
    });
    Sentry.captureException(toSentryError(error));
    throw error;
  }
};

export const startWahaSession = async (
  whatsapp: Whatsapp,
  _companyId: number
): Promise<void> => {
  await runWahaStart(whatsapp, false);
};

export const resetWahaSession = async (whatsapp: Whatsapp): Promise<void> => {
  await runWahaStart(whatsapp, true);
};

export const stopWahaSession = async (whatsapp: Whatsapp): Promise<void> => {
  qrMonitors.cancel(whatsapp.id);
  const client = new WahaClient();
  try {
    await client.stopSession(getWahaSessionName(whatsapp));
  } catch (error: any) {
    if (!isWahaNotFound(error)) throw error;
  }
  await runWahaWrite(whatsapp.id, async () => {
    await whatsapp.update({ status: "DISCONNECTED", qrcode: "" });
    await emitSession(whatsapp);
  });
};

export const deleteWahaSession = async (whatsapp: Whatsapp): Promise<void> => {
  qrMonitors.forget(whatsapp.id);
  const client = new WahaClient();
  try {
    await client.deleteSession(getWahaSessionName(whatsapp));
  } catch (error: any) {
    if (!isWahaNotFound(error)) throw error;
  }
};

export const getWahaClient = (): WahaClient => new WahaClient();

// Conexão ocupada (start/reset em andamento ou monitor vivo): o webhook usa para não gravar quedas.
export const isWahaBusy = (whatsappId: number): boolean => qrMonitors.isBusy(whatsappId);

// Exposto para testes de cancelamento sem depender de timers.
export const __qrMonitorsForTests = qrMonitors;
