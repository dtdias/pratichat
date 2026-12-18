import {
  resolveTimeoutStatus,
  shouldIgnoreWebhookStatus,
  WahaQrMonitors
} from "../WahaLifecycle";

describe("reset: webhook de queda durante start/reset não fecha o modal", () => {
  it("com a conexão ocupada, STOPPED (logout do reset) é ignorado", () => {
    expect(shouldIgnoreWebhookStatus("STOPPED", true)).toBe(true);
  });

  it("STARTING, FAILED e PASSKEY também são ignorados quando ocupada", () => {
    for (const status of ["STARTING", "FAILED", "PASSKEY_REQUIRED", "PASSKEY_CONFIRMATION_REQUIRED"]) {
      expect(shouldIgnoreWebhookStatus(status, true)).toBe(true);
    }
  });

  it("WORKING e SCAN_QR_CODE são gravados mesmo ocupada", () => {
    expect(shouldIgnoreWebhookStatus("WORKING", true)).toBe(false);
    expect(shouldIgnoreWebhookStatus("SCAN_QR_CODE", true)).toBe(false);
  });

  it("sem ocupação, STOPPED é gravado normalmente (queda real fora do reset)", () => {
    expect(shouldIgnoreWebhookStatus("STOPPED", false)).toBe(false);
    expect(shouldIgnoreWebhookStatus(undefined, true)).toBe(false);
  });

  it("transição: ocupada durante o start/reset e liberada ao fim (contador aninhado)", () => {
    const m = new WahaQrMonitors();
    expect(m.isBusy(1)).toBe(false);
    m.enterTransition(1);
    m.enterTransition(1);
    expect(m.isBusy(1)).toBe(true);
    m.exitTransition(1);
    expect(m.isBusy(1)).toBe(true);
    m.exitTransition(1);
    expect(m.isBusy(1)).toBe(false);
  });

  it("monitor vivo mantém ocupada; cancel (stop/delete/novo start) libera o vivo", () => {
    const m = new WahaQrMonitors();
    m.begin(1);
    m.markLive(1);
    expect(m.isBusy(1)).toBe(true);
    m.cancel(1);
    expect(m.isBusy(1)).toBe(false);
  });

  it("ocupação é por conexão: outra conexão não é afetada", () => {
    const m = new WahaQrMonitors();
    m.enterTransition(1);
    expect(m.isBusy(2)).toBe(false);
  });
});

describe("timeout: estado final confere o WAHA antes de desconectar", () => {
  it("WORKING no WAHA vira CONNECTED", () => {
    expect(resolveTimeoutStatus("WORKING")).toBe("CONNECTED");
  });

  it("SCAN_QR_CODE, STOPPED, FAILED ou indisponível viram DISCONNECTED", () => {
    expect(resolveTimeoutStatus("SCAN_QR_CODE")).toBe("DISCONNECTED");
    expect(resolveTimeoutStatus("STOPPED")).toBe("DISCONNECTED");
    expect(resolveTimeoutStatus("FAILED")).toBe("DISCONNECTED");
    expect(resolveTimeoutStatus(undefined)).toBe("DISCONNECTED");
  });
});
