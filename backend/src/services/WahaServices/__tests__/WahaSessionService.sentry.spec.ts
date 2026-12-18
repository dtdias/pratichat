import * as Sentry from "@sentry/node";
import { logger } from "../../../utils/logger";
import { startWahaSession } from "../WahaSessionService";

const API_KEY_TEST = "TEST-KEY-nao-vazar-sess-3381";
const mockGetSession = jest.fn();

jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../libs/socket", () => ({
  getIO: () => ({ to: () => ({ emit: jest.fn() }) })
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(async () => null) }
}));
jest.mock("../WahaClient", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    getSession: (...args: unknown[]) => mockGetSession(...args)
  }))
}));

const wahaFailure = () =>
  Object.assign(new Error("Request failed with status code 500"), {
    code: "ERR_BAD_RESPONSE",
    response: { status: 500, data: {} },
    config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://waha/api/sessions/pratichat-1-2" }
  });

const whatsapp = () => {
  const row: any = {
    id: 2,
    companyId: 1,
    provider: "waha",
    status: "DISCONNECTED",
    qrcode: "",
    update: jest.fn(async (fields: any) => Object.assign(row, fields))
  };
  return row;
};

describe("WahaSessionService: erro de início não vaza a API key (Sentry e log)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSession.mockReset().mockRejectedValue(wahaFailure());
  });

  it("falha ao consultar a sessão: o start rejeita e o Sentry recebe só o resumo", async () => {
    await expect(startWahaSession(whatsapp(), 1)).rejects.toThrow("Request failed with status code 500");

    const sentry = JSON.stringify((Sentry.captureException as unknown as jest.Mock).mock.calls);
    expect(sentry).not.toContain(API_KEY_TEST);
    expect(sentry).not.toContain("headers");
    expect(sentry).toContain("ERR_BAD_RESPONSE");

    const logged = JSON.stringify((logger.error as unknown as jest.Mock).mock.calls);
    expect(logged).not.toContain(API_KEY_TEST);
    expect(logged).not.toContain("headers");
  });

  it("o erro relançado mantém a mensagem, mas o Sentry não recebe o objeto original", async () => {
    await expect(startWahaSession(whatsapp(), 1)).rejects.toHaveProperty("config");
    const captured = (Sentry.captureException as unknown as jest.Mock).mock.calls[0][0];
    expect(captured).toBeInstanceOf(Error);
    expect(captured).not.toHaveProperty("config");
    expect(captured.code).toBe("ERR_BAD_RESPONSE");
    expect(captured.status).toBe(500);
  });
});
