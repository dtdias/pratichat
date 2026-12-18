import path from "path";
import pino from "pino";
import * as Sentry from "@sentry/node";
import SendWhatsAppMedia from "../SendWhatsAppMedia";
import { logger } from "../../../utils/logger";

const API_KEY_TEST = "TEST-KEY-nao-vazar-mid-7741";
const mockSendImage = jest.fn();

jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../helpers/GetTicketWbot", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/Mustache", () => ({ __esModule: true, default: (body: string) => body }));
jest.mock("../SendWhatsAppMessage", () => ({ resolveWahaContactNumber: async () => "5511999990000" }));
jest.mock("../../WahaServices/WahaSessionService", () => ({
  getWahaChatId: (n: string) => `${n}@c.us`,
  getWahaClient: () => ({ sendImage: (...args: unknown[]) => mockSendImage(...args) }),
  getWahaSessionName: () => "sess",
  isWahaProvider: () => true
}));

const wahaFailure = () =>
  Object.assign(new Error("Request failed with status code 503"), {
    code: "ERR_BAD_RESPONSE",
    response: { status: 503, data: {} },
    config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://waha/api/sendImage" }
  });

const ticket = {
  id: 1,
  isGroup: false,
  contact: { number: "5511999990000" },
  whatsapp: { id: 12, provider: "waha" },
  update: jest.fn(async () => undefined)
} as any;

// Arquivo real (este próprio spec) para o readFileSync do envio de mídia.
const media = {
  path: path.resolve(__filename),
  mimetype: "image/png",
  originalname: "foto.png"
} as any;

describe("SendWhatsAppMedia (WAHA): erro de mídia não vaza a API key", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSendImage.mockReset().mockRejectedValue(wahaFailure());
  });

  it("AppError lançado é transitório pela causa e não expõe config/headers", async () => {
    let thrown: any;
    try {
      await SendWhatsAppMedia({ media, ticket, body: "legenda" });
    } catch (err) {
      thrown = err;
    }
    expect(thrown?.message).toBe("ERR_SENDING_WAPP_MSG");
    expect(thrown.cause?.response?.status).toBe(503);
    expect(Object.keys(thrown)).not.toContain("cause");
    const json = JSON.stringify(thrown);
    expect(json).not.toContain(API_KEY_TEST);
    expect(json).not.toContain("headers");
    expect(json).not.toContain("config");

    const chunks: string[] = [];
    const log = pino({}, { write: (s: string) => void chunks.push(s) } as any);
    log.error(thrown);
    expect(chunks.join("")).not.toContain(API_KEY_TEST);
  });

  it("Sentry e logger recebem só o resumo (sem a chave)", async () => {
    // AppError não estende Error: o matcher de exceção do Jest (toThrow) não o reconhece; usa-se toMatchObject
    await expect(SendWhatsAppMedia({ media, ticket, body: "legenda" })).rejects.toMatchObject({
      message: "ERR_SENDING_WAPP_MSG"
    });

    const sentry = JSON.stringify((Sentry.captureException as unknown as jest.Mock).mock.calls);
    expect(sentry).not.toContain(API_KEY_TEST);
    expect(sentry).not.toContain("headers");
    expect(sentry).toContain("ERR_BAD_RESPONSE");

    const logged = JSON.stringify((logger.error as unknown as jest.Mock).mock.calls);
    expect(logged).not.toContain(API_KEY_TEST);
    expect(logged).not.toContain("headers");
    expect(logged).toContain("ERR_BAD_RESPONSE");
  });

  it("controle: o erro bruto no logger vazaria a chave (prova que o teste detecta)", () => {
    const chunks: string[] = [];
    const log = pino({}, { write: (s: string) => void chunks.push(s) } as any);
    log.error(wahaFailure());
    expect(chunks.join("")).toContain(API_KEY_TEST);
  });
});
