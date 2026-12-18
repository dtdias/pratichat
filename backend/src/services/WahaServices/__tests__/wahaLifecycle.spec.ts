import {
  ensureWahaSession,
  startWahaSessionFlow,
  watchWahaQrCode,
  WahaLifecycleClient
} from "../WahaLifecycle";
import {
  buildWahaSessionConfig,
  extractWahaQrValue,
  isWahaConfigInSync,
  WAHA_SECRET_HEADER
} from "../WahaUtils";

const whatsapp = { id: 7, companyId: 3 };
const notFound = () => Object.assign(new Error("404"), { response: { status: 404 } });
const log = jest.fn();

const configWithSecret = (secret: string) =>
  buildWahaSessionConfig(whatsapp, {
    WAHA_WEBHOOK_URL: "http://backend:8081/webhooks/waha",
    WAHA_WEBHOOK_SECRET: secret
  } as NodeJS.ProcessEnv);

const fakeClient = (overrides: Partial<WahaLifecycleClient> = {}): jest.Mocked<WahaLifecycleClient> => ({
  getSession: jest.fn(),
  createSession: jest.fn(),
  updateSession: jest.fn(),
  startSession: jest.fn(),
  restartSession: jest.fn(),
  logoutSession: jest.fn(),
  getQrCode: jest.fn(),
  ...overrides
} as any);

describe("config do webhook WAHA", () => {
  it("inclui o segredo no header customizado do webhook", () => {
    const config: any = configWithSecret("segredo-B");
    expect(config.webhooks[0].customHeaders).toEqual([
      { name: WAHA_SECRET_HEADER, value: "segredo-B" }
    ]);
    expect(config.webhooks[0].events).toContain("session.status");
  });

  it("sem segredo no ambiente não envia header", () => {
    const config: any = buildWahaSessionConfig(whatsapp, {} as NodeJS.ProcessEnv);
    expect(config.webhooks[0].customHeaders).toBeUndefined();
  });

  it("detecta sessão com segredo antigo (rotação do .env) como fora de sincronia", () => {
    const existing = configWithSecret("segredo-A");
    expect(isWahaConfigInSync(existing, configWithSecret("segredo-B"))).toBe(false);
  });

  it("aceita sessão já sincronizada", () => {
    expect(isWahaConfigInSync(configWithSecret("segredo-B"), configWithSecret("segredo-B"))).toBe(true);
  });

  it("detecta URL de webhook diferente e segredo removido", () => {
    const existing: any = configWithSecret("segredo-B");
    const otherUrl: any = buildWahaSessionConfig(whatsapp, {
      WAHA_WEBHOOK_URL: "http://localhost:8081/webhooks/waha",
      WAHA_WEBHOOK_SECRET: "segredo-B"
    } as NodeJS.ProcessEnv);
    expect(isWahaConfigInSync(existing, otherUrl)).toBe(false);

    const noSecret: any = buildWahaSessionConfig(whatsapp, {} as NodeJS.ProcessEnv);
    expect(isWahaConfigInSync(existing, noSecret)).toBe(false);
  });

  it("sessão sem webhook configurado está fora de sincronia", () => {
    expect(isWahaConfigInSync({}, configWithSecret("segredo-B"))).toBe(false);
  });
});

describe("extractWahaQrValue", () => {
  it.each([
    ["formato raw { value }", { value: "2@abc,def" }, "2@abc,def"],
    ["string pura", "2@xyz", "2@xyz"],
    ["string JSON", '{"value":"2@json"}', "2@json"],
    ["campo qr", { qr: "2@qr" }, "2@qr"],
    ["campo data textual", { data: "2@data" }, "2@data"],
    ["imagem base64 não é valor de QR", { mimetype: "image/png", data: "iVBOR..." }, ""],
    ["resposta vazia", {}, ""],
    ["nulo", null, ""]
  ])("%s", (_label, input, expected) => {
    expect(extractWahaQrValue(input)).toBe(expected);
  });
});

describe("ensureWahaSession", () => {
  it("cria a sessão quando não existe (404)", async () => {
    const client = fakeClient({
      getSession: jest.fn().mockRejectedValue(notFound()),
      createSession: jest.fn().mockResolvedValue({ name: "s", status: "STOPPED" })
    });
    await ensureWahaSession(client, "s", configWithSecret("B"), log);
    expect(client.createSession).toHaveBeenCalledWith("s", configWithSecret("B"));
    expect(client.updateSession).not.toHaveBeenCalled();
  });

  it("caso do segredo antigo: sincroniza a config existente via PUT antes de seguir", async () => {
    const stale = { name: "s", status: "STOPPED", config: configWithSecret("A") };
    const synced = { name: "s", status: "STOPPED", config: configWithSecret("B") };
    const client = fakeClient({
      getSession: jest.fn().mockResolvedValueOnce(stale).mockResolvedValueOnce(synced),
      updateSession: jest.fn().mockResolvedValue(synced)
    });

    const result = await ensureWahaSession(client, "s", configWithSecret("B"), log);

    expect(client.updateSession).toHaveBeenCalledTimes(1);
    expect(client.updateSession).toHaveBeenCalledWith("s", configWithSecret("B"));
    expect(client.createSession).not.toHaveBeenCalled();
    expect(result).toBe(synced);
  });

  it("não faz PUT quando a config já está sincronizada", async () => {
    const current = { name: "s", status: "STOPPED", config: configWithSecret("B") };
    const client = fakeClient({ getSession: jest.fn().mockResolvedValue(current) });
    await ensureWahaSession(client, "s", configWithSecret("B"), log);
    expect(client.updateSession).not.toHaveBeenCalled();
  });

  it("propaga erro que não seja 404", async () => {
    const client = fakeClient({
      getSession: jest.fn().mockRejectedValue(Object.assign(new Error("boom"), { response: { status: 500 } }))
    });
    await expect(ensureWahaSession(client, "s", configWithSecret("B"), log)).rejects.toThrow("boom");
  });
});

describe("startWahaSessionFlow (idempotente)", () => {
  const session = (status: string) => ({ name: "s", status, config: configWithSecret("B") });

  it("STOPPED: chama start", async () => {
    const client = fakeClient({
      getSession: jest.fn().mockResolvedValueOnce(session("STOPPED")).mockResolvedValueOnce(session("STARTING")),
      startSession: jest.fn().mockResolvedValue(session("STARTING"))
    });
    const result = await startWahaSessionFlow(client, "s", configWithSecret("B"), log);
    expect(client.startSession).toHaveBeenCalledWith("s");
    expect(client.restartSession).not.toHaveBeenCalled();
    expect(result.status).toBe("STARTING");
  });

  it("STARTING ou SCAN_QR_CODE: start é idempotente e não falha", async () => {
    for (const status of ["STARTING", "SCAN_QR_CODE"]) {
      const client = fakeClient({
        getSession: jest.fn().mockResolvedValueOnce(session(status)).mockResolvedValueOnce(session(status)),
        startSession: jest.fn().mockResolvedValue(session(status))
      });
      await expect(startWahaSessionFlow(client, "s", configWithSecret("B"), log)).resolves.toBeDefined();
    }
  });

  it("FAILED: reinicia com /restart", async () => {
    const client = fakeClient({
      getSession: jest.fn().mockResolvedValueOnce(session("FAILED")).mockResolvedValueOnce(session("STARTING")),
      restartSession: jest.fn().mockResolvedValue(session("STARTING"))
    });
    await startWahaSessionFlow(client, "s", configWithSecret("B"), log);
    expect(client.restartSession).toHaveBeenCalledWith("s");
    expect(client.startSession).not.toHaveBeenCalled();
  });

  it("WORKING: não reinicia a sessão conectada", async () => {
    const client = fakeClient({ getSession: jest.fn().mockResolvedValue(session("WORKING")) });
    const result = await startWahaSessionFlow(client, "s", configWithSecret("B"), log);
    expect(result.status).toBe("WORKING");
    expect(client.startSession).not.toHaveBeenCalled();
    expect(client.restartSession).not.toHaveBeenCalled();
  });

  it("start com erro, mas sessão já ativa: trata como sucesso", async () => {
    const client = fakeClient({
      getSession: jest
        .fn()
        .mockResolvedValueOnce(session("STOPPED"))
        .mockResolvedValueOnce(session("SCAN_QR_CODE")),
      startSession: jest.fn().mockRejectedValue(Object.assign(new Error("422"), { response: { status: 422 } }))
    });
    const result = await startWahaSessionFlow(client, "s", configWithSecret("B"), log);
    expect(result.status).toBe("SCAN_QR_CODE");
  });

  it("start com erro e sessão não ativa: propaga o erro", async () => {
    const client = fakeClient({
      getSession: jest.fn().mockResolvedValue(session("FAILED")),
      restartSession: jest.fn().mockRejectedValue(new Error("down"))
    });
    await expect(startWahaSessionFlow(client, "s", configWithSecret("B"), log)).rejects.toThrow("down");
  });
});

describe("watchWahaQrCode", () => {
  const makeWatch = (statuses: Array<string | Error>, qrs: string[]) => {
    let statusIndex = 0;
    let qrIndex = 0;
    let clock = 0;
    const getStatus = jest.fn(async () => {
      const next = statuses[Math.min(statusIndex, statuses.length - 1)];
      statusIndex += 1;
      if (next instanceof Error) throw next;
      return next;
    });
    const getQr = jest.fn(async () => qrs[Math.min(qrIndex++, qrs.length - 1)]);
    const onStatus = jest.fn(async (_status: string) => undefined);
    const onQr = jest.fn(async (_qr: string) => undefined);
    const options = {
      getStatus,
      getQr,
      onStatus,
      onQr,
      sleep: jest.fn(async (ms: number) => {
        clock += ms;
      }),
      now: () => clock,
      intervalMs: 15000,
      maxMs: 5 * 60 * 1000,
      log
    };
    return { options, getStatus, getQr, onStatus, onQr };
  };

  it("emite cada QR novo uma vez e para em WORKING", async () => {
    const { options, onQr, onStatus, getStatus } = makeWatch(
      ["STARTING", "SCAN_QR_CODE", "SCAN_QR_CODE", "SCAN_QR_CODE", "WORKING", "WORKING"],
      ["2@qr1", "2@qr1", "2@qr2"]
    );
    const result = await watchWahaQrCode(options);

    expect(result).toBe("connected");
    expect(onQr.mock.calls.map(c => c[0])).toEqual(["2@qr1", "2@qr2"]);
    expect(onStatus.mock.calls.map(c => c[0])).toEqual(["STARTING", "SCAN_QR_CODE", "WORKING"]);
    expect(getStatus).toHaveBeenCalledTimes(5);
  });

  it("para em FAILED e STOPPED", async () => {
    const failed = makeWatch(["SCAN_QR_CODE", "FAILED"], ["2@a"]);
    await expect(watchWahaQrCode(failed.options)).resolves.toBe("failed");

    const stopped = makeWatch(["STOPPED"], []);
    await expect(watchWahaQrCode(stopped.options)).resolves.toBe("stopped");
  });

  it("não emite QR vazio e encerra por tempo máximo", async () => {
    const { options, onQr } = makeWatch(["SCAN_QR_CODE"], [""]);
    const result = await watchWahaQrCode({ ...options, maxMs: 60000 });
    expect(result).toBe("timeout");
    expect(onQr).not.toHaveBeenCalled();
  });

  it("tolera falhas transitórias e desiste após erros consecutivos", async () => {
    const transient = makeWatch([new Error("net"), "SCAN_QR_CODE", "WORKING"], ["2@ok"]);
    await expect(watchWahaQrCode(transient.options)).resolves.toBe("connected");

    const down = makeWatch([new Error("a"), new Error("b"), new Error("c")], []);
    await expect(
      watchWahaQrCode({ ...down.options, maxConsecutiveErrors: 3 })
    ).resolves.toBe("errors");
  });
});
