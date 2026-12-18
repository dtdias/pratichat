import {
  resolveStaleQrOutcome,
  watchWahaQrCode,
  withTimeout,
  WahaQrMonitors
} from "../WahaLifecycle";

const log = jest.fn();

describe("monitor que sai por errors: a conexão não fica em qrcode com QR velho", () => {
  it("errors + banco em qrcode + WAHA sem WORKING → DISCONNECTED com mensagem de erros consecutivos", () => {
    const out = resolveStaleQrOutcome({ result: "errors", isActive: true, dbStatus: "qrcode", wahaStatus: "SCAN_QR_CODE" });
    expect(out.action).toBe("disconnect");
    if (out.action === "disconnect") {
      expect(out.message).toBe(
        "monitor de QR parou por erros consecutivos ao consultar o WAHA; clique em Novo QR code"
      );
    }
  });

  it("errors + getSession final indisponível (null) → DISCONNECTED", () => {
    const out = resolveStaleQrOutcome({ result: "errors", isActive: true, dbStatus: "qrcode", wahaStatus: null });
    expect(out.action).toBe("disconnect");
  });

  it("errors com getSession final WORKING → CONNECTED", () => {
    const out = resolveStaleQrOutcome({ result: "errors", isActive: true, dbStatus: "qrcode", wahaStatus: "WORKING" });
    expect(out).toEqual({ action: "connect" });
  });

  it("errors com o banco já fora de qrcode → não grava", () => {
    for (const dbStatus of ["CONNECTED", "DISCONNECTED", "OPENING"]) {
      const out = resolveStaleQrOutcome({ result: "errors", isActive: true, dbStatus, wahaStatus: "SCAN_QR_CODE" });
      expect(out).toEqual({ action: "skip" });
    }
  });

  it("token cancelado (reset/stop/delete/novo start) → não grava, mesmo com errors", () => {
    const out = resolveStaleQrOutcome({ result: "errors", isActive: false, dbStatus: "qrcode", wahaStatus: null });
    expect(out).toEqual({ action: "skip" });
  });

  it("timeout continua tratado: DISCONNECTED com mensagem de expiração", () => {
    const out = resolveStaleQrOutcome({ result: "timeout", isActive: true, dbStatus: "qrcode", wahaStatus: "SCAN_QR_CODE" });
    expect(out.action).toBe("disconnect");
    if (out.action === "disconnect") expect(out.message).toMatch(/QR expirou/);
  });

  it("resultados que já têm tratamento próprio (connected/failed/stopped/cancelled) não passam por aqui", () => {
    for (const result of ["connected", "failed", "stopped", "cancelled"] as const) {
      expect(resolveStaleQrOutcome({ result, isActive: true, dbStatus: "qrcode", wahaStatus: null })).toEqual({ action: "skip" });
    }
  });

  it("errors de verdade: 5 falhas seguidas de getStatus geram o resultado que dispara o caminho acima", async () => {
    const monitors = new WahaQrMonitors();
    const token = monitors.begin(1);
    const result = await watchWahaQrCode({
      isActive: () => monitors.isCurrent(1, token),
      getStatus: async () => { throw Object.assign(new Error("ECONNREFUSED"), { code: "ECONNREFUSED" }); },
      getQr: async () => "",
      onStatus: async () => undefined,
      onQr: async () => undefined,
      sleep: async () => undefined,
      now: () => 0,
      intervalMs: 1,
      maxMs: 60000,
      log
    });
    expect(result).toBe("errors");
    // WAHA inacessível: o getSession final também falha (null) → desconecta.
    const last = await withTimeout<{ status?: string }>(Promise.reject(new Error("down")), 50);
    expect(resolveStaleQrOutcome({ result, isActive: monitors.isCurrent(1, token), dbStatus: "qrcode", wahaStatus: last?.status ?? null }).action).toBe("disconnect");
  });
});

describe("withTimeout: getSession final não trava a fila", () => {
  it("promessa que demora além do prazo vira null", async () => {
    const slow = new Promise<string>(resolve => setTimeout(() => resolve("late"), 200));
    await expect(withTimeout(slow, 10)).resolves.toBeNull();
  });

  it("promessa rápida devolve o valor", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 1000)).resolves.toBe("ok");
  });

  it("promessa rejeitada vira null (não lança)", async () => {
    await expect(withTimeout(Promise.reject(new Error("x")), 1000)).resolves.toBeNull();
  });
});

describe("limpeza dos Maps", () => {
  it("fila por conexão: sem escritas pendentes, a entrada sai do Map", async () => {
    const monitors = new WahaQrMonitors();
    await monitors.guardedWrite(1, null, async () => undefined);
    await monitors.guardedWrite(2, null, async () => undefined);
    await new Promise(r => setImmediate(r));
    expect(monitors.pendingChains).toBe(0);
  });

  it("fila: enquanto há escrita pendente, a entrada permanece e a ordem é mantida", async () => {
    const monitors = new WahaQrMonitors();
    const order: string[] = [];
    const a = monitors.guardedWrite(1, null, async () => { await new Promise(r => setTimeout(r, 5)); order.push("a"); });
    const b = monitors.guardedWrite(1, null, async () => { order.push("b"); });
    expect(monitors.pendingChains).toBe(1);
    await Promise.all([a, b]);
    await new Promise(r => setImmediate(r));
    expect(order).toEqual(["a", "b"]);
    expect(monitors.pendingChains).toBe(0);
  });

  it("forget (delete da conexão): cancela monitor, limpa transição e monitor vivo", () => {
    const monitors = new WahaQrMonitors();
    const token = monitors.begin(1);
    monitors.markLive(1);
    monitors.enterTransition(1);
    expect(monitors.isBusy(1)).toBe(true);
    monitors.forget(1);
    expect(monitors.isCurrent(1, token)).toBe(false);
    expect(monitors.isBusy(1)).toBe(false);
  });

  it("forget não reaproveita tokens: um monitor novo após o delete recebe token maior que o antigo", () => {
    const monitors = new WahaQrMonitors();
    const old = monitors.begin(1);
    monitors.forget(1);
    const fresh = monitors.begin(1);
    expect(fresh).toBeGreaterThan(old);
    expect(monitors.isCurrent(1, old)).toBe(false);
  });
});
