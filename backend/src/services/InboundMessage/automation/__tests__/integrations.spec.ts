import axios from "axios";
import { logger } from "../../../../utils/logger";
import { postIntegration, runIntegration } from "../integrations";

const API_KEY_TEST = "TEST-KEY-nao-vazar-9f3c";
const post = axios.post as unknown as jest.Mock;

jest.mock("axios", () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock("../../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));

const msg = {
  id: "M1",
  chatId: "5511999990000@c.us",
  fromMe: false,
  body: "oi",
  mediaType: null,
  hasMedia: false,
  quotedId: null,
  pushName: "Ana",
  participant: null,
  isGroup: false,
  timestamp: 1700000000,
  ack: 0,
  raw: { id: "M1" }
} as any;
const ticket = { id: 7, status: "pending", queueId: 2, userId: null };
const contact = { id: 5, name: "Ana", number: "5511999990000", isGroup: false };

beforeEach(() => {
  jest.clearAllMocks();
  post.mockReset();
});

describe("runIntegration: n8n/webhook com o DTO novo", () => {
  it("POST na URL com o DTO, timeout e cabeçalho JSON", async () => {
    post.mockResolvedValue({ status: 200 });
    const ok = await runIntegration({ type: "n8n", urlN8N: "http://n8n/hook" }, msg, ticket, contact, 12);
    expect(ok).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body, options] = post.mock.calls[0];
    expect(url).toBe("http://n8n/hook");
    expect(body).toMatchObject({ id: "M1", chatId: "5511999990000@c.us", whatsappId: 12, raw: { id: "M1" } });
    expect(options).toEqual({ timeout: 4000, headers: { "Content-Type": "application/json" } });
  });

  it("webhook usa o mesmo caminho do n8n", async () => {
    post.mockResolvedValue({ status: 201 });
    await runIntegration({ type: "webhook", urlN8N: "http://x/h" }, msg, ticket, contact, 12);
    expect(post).toHaveBeenCalledWith("http://x/h", expect.any(Object), expect.any(Object));
  });

  it("sem URL: não faz POST", async () => {
    expect(await runIntegration({ type: "n8n", urlN8N: null }, msg, ticket, contact, 12)).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it("typebot e openai: não postam (etapa 3) e registram", async () => {
    expect(await runIntegration({ type: "typebot" }, msg, ticket, contact, 12)).toBe(false);
    expect(post).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: "waha_integration_pending", type: "typebot" }),
      expect.any(String)
    );
  });
});

describe("postIntegration: falha não derruba o pipeline e não vaza segredo", () => {
  it("timeout: resolve false, log com resumo sanitizado (sem config/headers)", async () => {
    post.mockRejectedValue(
      Object.assign(new Error("timeout of 10000ms exceeded"), {
        code: "ECONNABORTED",
        config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://n8n/hook" }
      })
    );
    await expect(postIntegration("http://n8n/hook", buildPayload())).resolves.toBe(false);
    const logged = JSON.stringify((logger.warn as unknown as jest.Mock).mock.calls);
    expect(logged).toContain("waha_integration_failed");
    expect(logged).toContain("ECONNABORTED");
    expect(logged).not.toContain(API_KEY_TEST);
    expect(logged).not.toContain("headers");
    expect(logged).not.toContain("config");
  });

  it("destino responde 5xx (axios rejeita): resolve false sem lançar", async () => {
    post.mockRejectedValue(Object.assign(new Error("Request failed with status code 500"), { response: { status: 500 } }));
    await expect(postIntegration("http://n8n/hook", buildPayload())).resolves.toBe(false);
  });

  it("2xx fora do 200 conta como sucesso", async () => {
    post.mockResolvedValue({ status: 204 });
    await expect(postIntegration("http://n8n/hook", buildPayload())).resolves.toBe(true);
  });
});

function buildPayload() {
  return {
    id: "M1",
    chatId: "c",
    fromMe: false,
    body: "",
    type: "chat",
    media: null,
    quotedId: null,
    contact: { id: 5, name: null, number: "1", isGroup: false },
    ticket: { id: 7, status: null, queueId: null, userId: null },
    whatsappId: 12,
    timestamp: 1,
    raw: {}
  };
}
