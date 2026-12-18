import {
  ensureWahaSession,
  watchWahaQrCode,
  WahaLifecycleClient,
  WahaQrMonitors
} from "../WahaLifecycle";
import {
  buildWahaSessionConfig,
  getWahaFailureReason,
  isWahaConfigInSync,
  mergeWahaSessionConfig,
  WAHA_SECRET_HEADER
} from "../WahaUtils";

const whatsapp = { id: 7, companyId: 3 };
const URL_PRATICHAT = "http://backend:8081/webhooks/waha";
const log = jest.fn();

const desired = (secret: string): any =>
  buildWahaSessionConfig(whatsapp, {
    WAHA_WEBHOOK_URL: URL_PRATICHAT,
    WAHA_WEBHOOK_SECRET: secret
  } as NodeJS.ProcessEnv);

// Config típica de uma sessão já existente no WAHA: proxy, outro webhook, engine, ignore, debug.
const existingRich = (ourSecret: string, ourFirst = false): any => {
  const ours = desired(ourSecret).webhooks[0];
  const other = { url: "https://integracao.exemplo/hook", events: ["message"], customHeaders: null, hmac: null };
  return {
    debug: true,
    proxy: { server: "proxy.exemplo:3128", username: "u", password: "p" },
    engine: { engine: "GOWS" },
    ignore: { status: true, groups: true, broadcast: true, channels: false },
    client: { deviceName: "Pratichat", browserName: "Chrome" },
    metadata: { "pratichat.companyId": "3", "pratichat.whatsappId": "7", "cliente.tag": "vip" },
    webhooks: ourFirst ? [ours, other] : [other, ours]
  };
};

const fakeClient = (overrides: Partial<WahaLifecycleClient> = {}): jest.Mocked<WahaLifecycleClient> =>
  ({
    getSession: jest.fn(),
    createSession: jest.fn(),
    updateSession: jest.fn(),
    startSession: jest.fn(),
    restartSession: jest.fn(),
    logoutSession: jest.fn(),
    getQrCode: jest.fn(),
    ...overrides
  } as any);

describe("merge da config (PUT preserva o restante)", () => {
  it("preserva proxy, outro webhook, ignore, engine e metadata de terceiros", () => {
    const merged: any = mergeWahaSessionConfig(existingRich("A"), desired("B"));
    expect(merged.proxy).toEqual({ server: "proxy.exemplo:3128", username: "u", password: "p" });
    expect(merged.engine).toEqual({ engine: "GOWS" });
    expect(merged.debug).toBe(true);
    expect(merged.ignore).toEqual({ status: true, groups: true, broadcast: true, channels: false });
    expect(merged.metadata["cliente.tag"]).toBe("vip");
    expect(merged.webhooks).toHaveLength(2);
    expect(merged.webhooks[0].url).toBe("https://integracao.exemplo/hook");
    expect(merged.webhooks[0].hmac).toBeNull();
  });

  it("webhook do Pratichat em outra posição (índice 0) é substituído no lugar, sem duplicar", () => {
    const merged: any = mergeWahaSessionConfig(existingRich("A", true), desired("B"));
    expect(merged.webhooks).toHaveLength(2);
    expect(merged.webhooks[0].url).toBe(URL_PRATICHAT);
    expect(merged.webhooks[0].customHeaders).toEqual([{ name: WAHA_SECRET_HEADER, value: "B" }]);
    expect(merged.webhooks[1].url).toBe("https://integracao.exemplo/hook");
  });

  it("acrescenta o webhook do Pratichat quando não existe", () => {
    const existing: any = { ...existingRich("A"), webhooks: [{ url: "https://outro/x", events: ["message"] }] };
    const merged: any = mergeWahaSessionConfig(existing, desired("B"));
    expect(merged.webhooks.map((w: any) => w.url)).toEqual(["https://outro/x", URL_PRATICHAT]);
  });

  it("sessão sem config (null) recebe a config desejada", () => {
    const merged: any = mergeWahaSessionConfig(null, desired("B"));
    expect(merged.webhooks).toHaveLength(1);
    expect(merged.client).toEqual({ deviceName: "Pratichat", browserName: "Chrome" });
  });
});

describe("isWahaConfigInSync compara pelo webhook da mesma URL", () => {
  it("encontra o webhook do Pratichat mesmo na posição 1", () => {
    expect(isWahaConfigInSync(existingRich("B"), desired("B"))).toBe(true);
  });

  it("segredo antigo na posição 1 = fora de sincronia", () => {
    expect(isWahaConfigInSync(existingRich("A"), desired("B"))).toBe(false);
  });

  it("metadata do Pratichat diferente = fora de sincronia", () => {
    const existing: any = existingRich("B");
    existing.metadata["pratichat.companyId"] = "99";
    expect(isWahaConfigInSync(existing, desired("B"))).toBe(false);
  });

  it("metadata de terceiros não causa dessincronia", () => {
    const existing: any = existingRich("B");
    existing.metadata["cliente.tag"] = "outra";
    expect(isWahaConfigInSync(existing, desired("B"))).toBe(true);
  });
});

describe("ensureWahaSession com merge", () => {
  it("sessão com proxy e outro webhook: o PUT carrega tudo, só o webhook do Pratichat muda", async () => {
    const stale = { name: "s", status: "STOPPED", config: existingRich("A"), metadata: { "pratichat.companyId": "3", "pratichat.whatsappId": "7" } };
    const client = fakeClient({
      getSession: jest.fn().mockResolvedValueOnce(stale).mockResolvedValueOnce({ ...stale, config: existingRich("B") }),
      updateSession: jest.fn().mockResolvedValue({})
    });

    await ensureWahaSession(client, "s", desired("B"), log);

    expect(client.updateSession).toHaveBeenCalledTimes(1);
    const [, body]: any = client.updateSession.mock.calls[0];
    expect(body.proxy).toEqual({ server: "proxy.exemplo:3128", username: "u", password: "p" });
    expect(body.webhooks[0].url).toBe("https://integracao.exemplo/hook");
    expect(body.webhooks[1].customHeaders).toEqual([{ name: WAHA_SECRET_HEADER, value: "B" }]);
    expect(body.metadata["cliente.tag"]).toBe("vip");
  });

  it("sessão WORKING com segredo antigo: o sync também roda (WAHA reinicia com a nova config, sem start do app)", async () => {
    const working = { name: "s", status: "WORKING", config: existingRich("A"), metadata: {} };
    const client = fakeClient({
      getSession: jest.fn().mockResolvedValueOnce(working).mockResolvedValueOnce({ ...working, config: existingRich("B") }),
      updateSession: jest.fn().mockResolvedValue({})
    });
    await ensureWahaSession(client, "s", desired("B"), log);
    expect(client.updateSession).toHaveBeenCalledTimes(1);
  });
});

describe("monitor: geração, cancelamento e fila de escrita", () => {
  it("reset com monitor ativo: o monitor antigo sai em silêncio e não grava", async () => {
    const monitors = new WahaQrMonitors();
    const t1 = monitors.begin(1);
    const onStatus = jest.fn(async (_s: string) => undefined);
    const onQr = jest.fn(async (_q: string) => undefined);
    let calls = 0;
    const result = await watchWahaQrCode({
      isActive: () => monitors.isCurrent(1, t1),
      getStatus: async () => { calls += 1; return calls === 1 ? "SCAN_QR_CODE" : "STOPPED"; },
      getQr: async () => "2@qr-antigo",
      onStatus,
      onQr,
      // Simula o reset chegando enquanto o monitor dorme.
      sleep: async () => { monitors.begin(1); },
      now: () => 0,
      intervalMs: 1,
      maxMs: 60000,
      log
    });
    expect(result).toBe("cancelled");
    expect(onQr).toHaveBeenCalledTimes(1);
    expect(onStatus.mock.calls.map(c => c[0])).toEqual(["SCAN_QR_CODE"]);
    expect(calls).toBe(1);
  });

  it("dois starts simultâneos: só o último monitor continua vivo", async () => {
    const monitors = new WahaQrMonitors();
    const first = monitors.begin(1);
    const second = monitors.begin(1);
    expect(monitors.isCurrent(1, first)).toBe(false);
    expect(monitors.isCurrent(1, second)).toBe(true);

    const onStatus = jest.fn(async () => undefined);
    const result = await watchWahaQrCode({
      isActive: () => monitors.isCurrent(1, first),
      getStatus: async () => "SCAN_QR_CODE",
      getQr: async () => "2@x",
      onStatus,
      onQr: async () => undefined,
      sleep: async () => undefined,
      now: () => 0,
      intervalMs: 1,
      maxMs: 60000,
      log
    });
    expect(result).toBe("cancelled");
    expect(onStatus).not.toHaveBeenCalled();
  });

  it("delete e stop cancelam: escritas do monitor com token antigo são descartadas", async () => {
    const monitors = new WahaQrMonitors();
    const token = monitors.begin(1);
    monitors.cancel(1); // stop/delete
    expect(monitors.isCurrent(1, token)).toBe(false);

    const write = jest.fn(async () => undefined);
    await monitors.guardedWrite(1, token, write);
    expect(write).not.toHaveBeenCalled();
  });

  it("fila por conexão: escrita antiga já enfileirada é descartada; escritas sem token rodam em ordem", async () => {
    const monitors = new WahaQrMonitors();
    const old = monitors.begin(1);
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));

    let started!: () => void;
    const hasStarted = new Promise<void>(r => (started = r));
    // A primeira escrita antiga já está em execução (não é interrompida); a segunda ainda está na fila.
    const first = monitors.guardedWrite(1, old, async () => { started(); await gate; order.push("old-1"); });
    const second = monitors.guardedWrite(1, old, async () => { order.push("old-2"); });
    await hasStarted;
    monitors.cancel(1); // reset chega antes da segunda escrita antiga executar
    const reset = monitors.guardedWrite(1, null, async () => { order.push("reset"); });

    release();
    await Promise.all([first, second, reset]);
    expect(order).toEqual(["old-1", "reset"]);
  });

  it("zera o último QR quando sai de SCAN_QR_CODE: QR igual depois de nova fase é emitido de novo", async () => {
    const statuses = ["SCAN_QR_CODE", "STARTING", "SCAN_QR_CODE", "WORKING"];
    let i = 0;
    const onQr = jest.fn(async (_q: string) => undefined);
    await watchWahaQrCode({
      getStatus: async () => statuses[i++],
      getQr: async () => "2@mesmo",
      onStatus: async () => undefined,
      onQr,
      sleep: async () => undefined,
      now: () => 0,
      intervalMs: 1,
      maxMs: 60000,
      log
    });
    expect(onQr).toHaveBeenCalledTimes(2);
  });
});

describe("motivo de FAILED", () => {
  it("lê data.reason quando existe e ignora quando não", () => {
    expect(getWahaFailureReason({ data: { reason: "client-outdated" } })).toBe("client-outdated");
    expect(getWahaFailureReason({ data: null })).toBeNull();
    expect(getWahaFailureReason(undefined)).toBeNull();
  });
});
