import * as Sentry from "@sentry/node";
import pino from "pino";
import { StartWhatsAppSession } from "../StartWhatsAppSession";
import { logger } from "../../../utils/logger";
import { startWahaSession } from "../../WahaServices/WahaSessionService";

const API_KEY_TEST = "TEST-KEY-nao-vazar-start-5520";

jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../libs/wbot", () => ({ initWASocket: jest.fn() }));
jest.mock("../wbotMessageListener", () => ({ wbotMessageListener: jest.fn() }));
jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));
jest.mock("../wbotMonitor", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../WahaServices/WahaSessionService", () => ({
  isWahaProvider: () => true,
  startWahaSession: jest.fn()
}));

const wahaFailure = () =>
  Object.assign(new Error("Request failed with status code 500"), {
    code: "ERR_BAD_RESPONSE",
    response: { status: 500, data: {} },
    config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://waha/api/sessions/s/start" }
  });

describe("StartWhatsAppSession (WAHA): falha ao iniciar não vaza a API key", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (startWahaSession as unknown as jest.Mock).mockRejectedValue(wahaFailure());
  });

  it("Sentry e logger recebem só o resumo; a função não relança", async () => {
    await expect(
      StartWhatsAppSession({ id: 1, companyId: 1, provider: "waha" } as any, 1)
    ).resolves.toBeUndefined();

    const sentry = JSON.stringify((Sentry.captureException as unknown as jest.Mock).mock.calls);
    expect(sentry).not.toContain(API_KEY_TEST);
    expect(sentry).not.toContain("headers");
    expect(sentry).toContain("ERR_BAD_RESPONSE");

    const logged = JSON.stringify((logger.error as unknown as jest.Mock).mock.calls);
    expect(logged).not.toContain(API_KEY_TEST);
    expect(logged).not.toContain("headers");
  });

  it("controle: o erro bruto no logger vazaria a chave", () => {
    const chunks: string[] = [];
    const log = pino({}, { write: (s: string) => void chunks.push(s) } as any);
    log.error(wahaFailure());
    expect(chunks.join("")).toContain(API_KEY_TEST);
  });
});
