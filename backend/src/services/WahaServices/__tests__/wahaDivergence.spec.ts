import { ensureWahaSession, WahaLifecycleClient } from "../WahaLifecycle";
import { buildWahaSessionConfig, wahaConfigDivergence } from "../WahaUtils";

const wa = { id: 5, companyId: 1 };
const URL_P = "http://backend:8081/webhooks/waha";
const desired = (secret = "segredo-novo") =>
  buildWahaSessionConfig(wa, { WAHA_WEBHOOK_URL: URL_P, WAHA_WEBHOOK_SECRET: secret } as NodeJS.ProcessEnv) as any;

/** Sessão existente no WAHA a partir da desejada, com alterações pontuais. */
const existing = (mut: (cfg: any) => void = () => undefined, meta?: Record<string, unknown>) => {
  const cfg = JSON.parse(JSON.stringify(desired()));
  mut(cfg);
  return { config: cfg, metadata: meta ?? cfg.metadata };
};
const noRetries = (cfg: any) => delete cfg.webhooks[0].retries;
const oldSecret = (cfg: any) => (cfg.webhooks[0].customHeaders[0].value = "segredo-antigo");
const noEvent = (cfg: any) => (cfg.webhooks[0].events = ["message"]);
const otherMeta = (cfg: any) => (cfg.metadata["pratichat.companyId"] = "999");

const client = (session: any) => {
  const updateSession = jest.fn(async () => ({}));
  const c: jest.Mocked<WahaLifecycleClient> = {
    getSession: jest.fn(async () => session),
    createSession: jest.fn(),
    updateSession,
    startSession: jest.fn(),
    restartSession: jest.fn(),
    logoutSession: jest.fn(),
    getQrCode: jest.fn()
  } as any;
  return { c, updateSession };
};

const log = jest.fn();

describe("classificação da divergência: crítica x não crítica", () => {
  it("só retries e metadata são não críticos", () => {
    const d = wahaConfigDivergence(existing(noRetries).config, desired());
    expect(d.critical).toEqual([]);
    expect(d.nonCritical).toContain("retries");
    const m = wahaConfigDivergence(existing(otherMeta).config, desired());
    expect(m.critical).toEqual([]);
    expect(m.nonCritical).toContain("metadata");
  });

  it("segredo, eventos e webhook ausente são críticos", () => {
    expect(wahaConfigDivergence(existing(oldSecret).config, desired()).critical).toContain("segredo");
    expect(wahaConfigDivergence(existing(noEvent).config, desired()).critical).toContain("eventos");
    expect(wahaConfigDivergence({ webhooks: [] }, desired()).critical).toEqual(["webhook-ausente"]);
  });
});

describe("ensureWahaSession: quando o PUT acontece", () => {
  it("WORKING + só retries → 0 PUT (não reinicia a sessão conectada)", async () => {
    const { c, updateSession } = client({ status: "WORKING", ...existing(noRetries) });
    await ensureWahaSession(c, "s", desired(), log);
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("WORKING + só metadata → 0 PUT", async () => {
    const { c, updateSession } = client({ status: "WORKING", ...existing(otherMeta) });
    await ensureWahaSession(c, "s", desired(), log);
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("WORKING + segredo antigo → PUT (crítico: sem ele os webhooks dão 401)", async () => {
    const { c, updateSession } = client({ status: "WORKING", ...existing(oldSecret) });
    await ensureWahaSession(c, "s", desired(), log);
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it("WORKING + evento faltando → PUT (crítico)", async () => {
    const { c, updateSession } = client({ status: "WORKING", ...existing(noEvent) });
    await ensureWahaSession(c, "s", desired(), log);
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it("STOPPED + retries → PUT", async () => {
    const { c, updateSession } = client({ status: "STOPPED", ...existing(noRetries) });
    await ensureWahaSession(c, "s", desired(), log);
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it("STARTING + retries → PUT", async () => {
    const { c, updateSession } = client({ status: "STARTING", ...existing(noRetries) });
    await ensureWahaSession(c, "s", desired(), log);
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it("SCAN_QR_CODE + retries → PUT (só WORKING adia a não crítica)", async () => {
    const { c, updateSession } = client({ status: "SCAN_QR_CODE", ...existing(noRetries) });
    await ensureWahaSession(c, "s", desired(), log);
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it("reset: WORKING adia; o start seguinte (sessão já STARTING/STOPPED) aplica o retries", async () => {
    const working = client({ status: "WORKING", ...existing(noRetries) });
    await ensureWahaSession(working.c, "s", desired(), log);
    expect(working.updateSession).not.toHaveBeenCalled();

    const afterLogout = client({ status: "STARTING", ...existing(noRetries) });
    await ensureWahaSession(afterLogout.c, "s", desired(), log);
    expect(afterLogout.updateSession).toHaveBeenCalledTimes(1);
  });

  it("sessão já sincronizada → 0 PUT, qualquer status", async () => {
    const { c, updateSession } = client({ status: "STOPPED", ...existing() });
    await ensureWahaSession(c, "s", desired(), log);
    expect(updateSession).not.toHaveBeenCalled();
  });
});
