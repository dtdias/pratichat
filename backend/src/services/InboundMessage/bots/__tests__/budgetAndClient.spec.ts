import { Budget } from "../budget";
import { openAiChatTimeoutMs, openAiClient, openAiTranscribeTimeoutMs, safeOpenAiError } from "../openaiClient";

// ---- SDK da OpenAI mockado: captura os argumentos (inclusive as opções de timeout)
const mockCalls = { chat: [] as any[], transcribe: [] as any[], fail: null as any };
jest.mock("openai", () => ({
  Configuration: class {
    constructor(public cfg: any) {}
  },
  OpenAIApi: class {
    createChatCompletion(...args: any[]) {
      mockCalls.chat.push(args);
      if (mockCalls.fail) return Promise.reject(mockCalls.fail);
      return Promise.resolve({ data: { choices: [{ message: { content: "ok" } }] } });
    }
    createTranscription(...args: any[]) {
      mockCalls.transcribe.push(args);
      if (mockCalls.fail) return Promise.reject(mockCalls.fail);
      return Promise.resolve({ data: { text: "transcrição" } });
    }
  }
}));

const KEY = "sk-TEST-nao-vazar-client-9a";

beforeEach(() => {
  mockCalls.chat = [];
  mockCalls.transcribe = [];
  mockCalls.fail = null;
});

describe("Budget: orçamento de tempo de uma tentativa", () => {
  it("cap devolve o menor entre o pedido e o que resta", () => {
    let now = 0;
    const b = new Budget(10_000, () => now);
    expect(b.cap(3_000)).toBe(3_000);
    now = 8_000;
    expect(b.cap(3_000)).toBe(2_000);
  });

  it("sem orçamento: erro transitório (ETIMEDOUT) e nenhuma chamada", () => {
    let now = 0;
    const b = new Budget(1_000, () => now);
    now = 1_000;
    expect(() => b.cap(500)).toThrow("orçamento de tempo do bot esgotado");
    try {
      b.cap(500);
    } catch (e: any) {
      expect(e.code).toBe("ETIMEDOUT");
    }
  });
});

describe("openaiClient: timeout por chamada via opções do SDK", () => {
  it("chat: envia o timeout de 30 s (padrão) nas opções", async () => {
    await openAiClient(KEY).chat([{ role: "user", content: "oi" }], { maxTokens: 10, temperature: 1 });
    const [body, options] = mockCalls.chat[0];
    expect(body.model).toBe("gpt-3.5-turbo-1106");
    expect(options).toEqual({ timeout: openAiChatTimeoutMs() });
    expect(openAiChatTimeoutMs()).toBe(30000);
  });

  it("transcrição (Whisper): timeout de 60 s nas opções (sétimo argumento)", async () => {
    await openAiClient(KEY).transcribe(__filename); // arquivo que existe (o stream abre de verdade)
    const args = mockCalls.transcribe[0];
    (args[0] as { destroy: () => void }).destroy(); // fecha o stream aberto pelo teste
    expect(args[1]).toBe("whisper-1");
    expect(args[6]).toEqual({ timeout: openAiTranscribeTimeoutMs() });
    expect(openAiTranscribeTimeoutMs()).toBe(60000);
  });

  it("erro do SDK sai sem configuração (sem a chave) e com o código do timeout", async () => {
    mockCalls.fail = Object.assign(new Error("timeout of 30000ms exceeded"), {
      code: "ECONNABORTED",
      config: { headers: { Authorization: `Bearer ${KEY}` } }
    });
    const err: any = await openAiClient(KEY).chat([{ role: "user", content: "oi" }], { maxTokens: 1, temperature: 1 }).catch(e => e);
    expect(err.code).toBe("ECONNABORTED");
    expect(JSON.stringify(err) + err.message).not.toContain(KEY);
    expect(err.config).toBeUndefined();
  });

  it("safeOpenAiError: sem o cabeçalho de autorização", () => {
    const out: any = safeOpenAiError(Object.assign(new Error("x"), { config: { headers: { Authorization: KEY } } }));
    expect(JSON.stringify(out)).not.toContain(KEY);
  });
});
