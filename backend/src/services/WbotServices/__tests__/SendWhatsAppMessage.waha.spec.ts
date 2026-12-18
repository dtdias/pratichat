import pino from "pino";
import * as Sentry from "@sentry/node";
import SendWhatsAppMessage from "../SendWhatsAppMessage";

const API_KEY_TEST = "TEST-KEY-nao-vazar-9f3c";
const mockSendText = jest.fn();

jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../WahaServices/wahaInboundQueue", () => ({
  enqueueWahaInbound: jest.fn(),
  recordInboundFailure: jest.fn(),
  startWahaInboundWorkers: jest.fn()
}));
jest.mock("../../../helpers/GetTicketWbot", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/Mustache", () => ({ __esModule: true, default: (body: string) => body }));
jest.mock("../../../models/Message", () => ({ __esModule: true, default: { findOne: jest.fn(async () => null) } }));
jest.mock("../../WahaServices/WahaSessionService", () => ({
  getWahaChatId: (n: string) => `${n}@c.us`,
  getWahaClient: () => ({ sendText: (...args: unknown[]) => mockSendText(...args) }),
  getWahaSessionName: () => "sess",
  isWahaProvider: () => true
}));
jest.mock("../../WahaServices/WahaMessageService", () => ({ processWahaMessage: jest.fn() }));

const wahaFailure = () =>
  Object.assign(new Error("Request failed with status code 503"), {
    code: "ERR_BAD_RESPONSE",
    response: { status: 503, data: {} },
    config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://waha/api/sendText" }
  });

const ticket = {
  id: 1,
  isGroup: false,
  contact: { number: "5511999990000" },
  whatsapp: { id: 12, provider: "waha" },
  update: jest.fn(async () => undefined)
} as any;

describe("SendWhatsAppMessage (WAHA): erro de envio não vaza a API key", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSendText.mockReset().mockRejectedValue(wahaFailure());
  });

  it("o AppError lançado é transitório pela causa (retry) e não expõe config/headers", async () => {
    let thrown: any;
    try {
      await SendWhatsAppMessage({ body: "oi", ticket });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeDefined();
    expect(thrown.message).toBe("ERR_SENDING_WAPP_MSG");
    // causa (5xx) preservada para o retry classificar, mas fora de enumeração
    expect(thrown.cause?.response?.status).toBe(503);
    expect(Object.keys(thrown)).not.toContain("cause");

    const json = JSON.stringify(thrown);
    expect(json).not.toContain(API_KEY_TEST);
    expect(json).not.toContain("X-Api-Key");
    expect(json).not.toContain("config");
    expect(json).not.toContain("headers");

    const chunks: string[] = [];
    const log = pino({}, { write: (s: string) => void chunks.push(s) } as any);
    log.warn(thrown);
    log.error({ err: thrown });
    expect(chunks.join("")).not.toContain(API_KEY_TEST);
    expect(chunks.join("")).not.toContain("headers");
  });

  it("o Sentry recebe só o resumo (sem a chave)", async () => {
    await SendWhatsAppMessage({ body: "oi", ticket }).then(
      () => { throw new Error("não deveria resolver"); },
      err => expect(err.message).toBe("ERR_SENDING_WAPP_MSG")
    );
    const sent = JSON.stringify((Sentry.captureException as unknown as jest.Mock).mock.calls);
    expect(sent).not.toContain(API_KEY_TEST);
    expect(sent).not.toContain("headers");
    expect(sent).toContain("ERR_BAD_RESPONSE");
  });
});
