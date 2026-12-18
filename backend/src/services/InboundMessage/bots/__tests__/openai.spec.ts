import { logger } from "../../../../utils/logger";
import { Budget } from "../budget";
import { keepOnlySpeakable, OpenAiDeps, OpenAiPrompt, runOpenAi, safeNameForPrompt, selectHistory, STEP, transferToQueue, TRANSFER_ACTION } from "../openai";
import { safeOpenAiError } from "../openaiClient";
import { BotContext } from "../types";
import { memorySteps } from "./memorySteps";

jest.mock("../../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
// o módulo de transferência real puxa o Baileys (não é o alvo deste teste)
jest.mock("../../../TicketServices/UpdateTicketService", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));

const API_KEY = "sk-TEST-nao-vazar-openai-7f3c";
const prompt: OpenAiPrompt = {
  id: 3,
  prompt: "Você é a atendente da loja.",
  apiKey: API_KEY,
  maxMessages: 10,
  maxTokens: 100,
  temperature: 1,
  voice: "texto",
  voiceKey: null,
  voiceRegion: null,
  queueId: 2
};

interface Fakes {
  ctx: BotContext;
  sent: string[];
  media: any[];
  store: Map<string, string>;
  deps: Partial<OpenAiDeps> & { publicFolder: string; budget: Budget };
  chat: jest.Mock;
  transcribe: jest.Mock;
  speak: jest.Mock;
  transfer: jest.Mock;
  deleted: string[];
}

const makeFakes = (opts: { body?: string; mediaType?: string | null; response?: string; sendFail?: number; mediaFail?: number } = {}): Fakes => {
  const { store, steps } = memorySteps();
  const sent: string[] = [];
  const media: any[] = [];
  const deleted: string[] = [];
  let sendFailures = opts.sendFail ?? 0;
  let mediaFailures = opts.mediaFail ?? 0;
  const sender = {
    sendText: async (body: string) => {
      if (sendFailures > 0) {
        sendFailures -= 1;
        throw new Error("ERR_SENDING_WAPP_MSG");
      }
      sent.push(body);
    },
    sendMedia: async (m: any) => {
      if (mediaFailures > 0) {
        mediaFailures -= 1;
        throw new Error("ERR_SENDING_WAPP_MSG (mídia)");
      }
      media.push(m);
    },
    startTyping: async () => undefined,
    stopTyping: async () => undefined
  };
  const ticket: any = { id: 9, companyId: 4 };
  const ctx: BotContext = {
    companyId: 4,
    whatsapp: { id: 12 } as any,
    ticket,
    contact: { id: 5, name: "Ana Maria", number: "5511999990000", isGroup: false },
    msg: { id: "M1", chatId: "5511999990000@c.us", fromMe: false, body: opts.body ?? "qual o horário?", mediaType: opts.mediaType ?? null, hasMedia: !!opts.mediaType, quotedId: null, pushName: "Ana", participant: null, isGroup: false, timestamp: 1, ack: 0, raw: {} } as any,
    sender: sender as any,
    steps
  };
  const chat = jest.fn(async () => opts.response ?? "Resposta da IA");
  const transcribe = jest.fn(async () => "texto do áudio");
  const speak = jest.fn(async (_t: string, _p: OpenAiPrompt, base: string) => `${base}.mp3`);
  const transfer = jest.fn(async () => undefined);
  const deps = {
    history: async () => [{ id: "H1", fromMe: false, body: "oi", mediaType: null }],
    chat: chat as any,
    transcribe: transcribe as any,
    speak: speak as any,
    fileExists: () => true,
    transferQueue: transfer as any,
    deleteFile: (p: string) => void deleted.push(p),
    publicFolder: "/tmp/public",
    budget: new Budget(1_000_000)
  };
  return { ctx, sent, media, store, deps, chat, transcribe, speak, transfer, deleted };
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("puro: histórico, nome, texto de voz", () => {
  it("histórico: as N mensagens MAIS RECENTES, em ordem cronológica, sem a mensagem atual", () => {
    // entrada em ordem decrescente (a mais recente primeiro), como o banco devolve com DESC
    const rows = [{ id: "M9" }, { id: "M8" }, { id: "M7" }, { id: "M6" }, { id: "M5" }];
    expect(selectHistory(rows, 3, "M9")).toEqual([{ id: "M6" }, { id: "M7" }, { id: "M8" }]);
    expect(selectHistory(rows, 10, "M9").map(r => r.id)).toEqual(["M5", "M6", "M7", "M8"]);
  });

  it("nome do prompt só com letras e espaços; vazio vira 'Amigo(a)'", () => {
    expect(safeNameForPrompt("Ana <script>1")).toBe("Ana script");
    expect(safeNameForPrompt("  ")).toBe("Amigo(a)");
  });

  it("texto da voz sem caracteres que o TTS não lê", () => {
    expect(keepOnlySpeakable("Olá! Tudo bem? (sim) [ok] → ✓")).toBe("Olá! Tudo bem? sim ok  ");
  });
});

describe("texto e histórico", () => {
  it("conversa por texto: prompt do sistema, histórico (sem duplicar a atual) e a pergunta; responde por texto", async () => {
    const f = makeFakes({ body: "qual o horário?" });
    f.deps.history = async () => [
      { id: "H1", fromMe: false, body: "oi", mediaType: null },
      { id: "H2", fromMe: true, body: "olá, em que posso ajudar?", mediaType: "chat" },
      { id: "H3", fromMe: false, body: "[image]", mediaType: "image" }
    ];
    expect(await runOpenAi(f.ctx, prompt, null, f.deps)).toBe("replied");
    const messages = f.chat.mock.calls[0][0];
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("Ana Maria");
    expect(messages.slice(1)).toEqual([
      { role: "user", content: "oi" },
      { role: "assistant", content: "olá, em que posso ajudar?" },
      { role: "user", content: "qual o horário?" }
    ]);
    expect(f.sent).toEqual(["Resposta da IA"]);
  });

  it("sem texto e sem áudio: não chama a IA", async () => {
    const f = makeFakes({ body: "" });
    expect(await runOpenAi(f.ctx, prompt, null, f.deps)).toBe("skipped");
    expect(f.chat).not.toHaveBeenCalled();
    expect(f.sent).toEqual([]);
  });
});

describe("retry: a OpenAI não é chamada de novo e a resposta sai 1x", () => {
  it("falha no envio depois da OpenAI: o retry reaproveita a resposta, não chama a IA de novo e envia 1 vez", async () => {
    const f = makeFakes({ sendFail: 1, response: "Atendemos das 8h às 18h." });
    await expect(runOpenAi(f.ctx, prompt, null, f.deps)).rejects.toThrow("ERR_SENDING_WAPP_MSG");
    expect(f.chat).toHaveBeenCalledTimes(1);
    expect(f.sent).toEqual([]);

    expect(await runOpenAi(f.ctx, prompt, null, f.deps)).toBe("replied");
    expect(f.chat).toHaveBeenCalledTimes(1);
    expect(f.sent).toEqual(["Atendemos das 8h às 18h."]);
    expect(f.store.get(STEP.send)).toBe("text");
  });

  it("transferência + falha no envio: o retry NÃO reaplica a transferência e ENVIA a resposta", async () => {
    const f = makeFakes({ sendFail: 1, response: `${TRANSFER_ACTION}\nVou te transferir agora.` });
    await expect(runOpenAi(f.ctx, prompt, null, f.deps)).rejects.toThrow();
    expect(f.transfer).toHaveBeenCalledTimes(1);

    expect(await runOpenAi(f.ctx, prompt, null, f.deps)).toBe("replied");
    expect(f.transfer).toHaveBeenCalledTimes(1);
    expect(f.chat).toHaveBeenCalledTimes(1);
    expect(f.sent).toEqual(["Vou te transferir agora."]);
  });

  it("transferência: sai a ação do texto e transfere para a fila do prompt", async () => {
    const f = makeFakes({ response: `${TRANSFER_ACTION}\nAguarde.` });
    await runOpenAi(f.ctx, prompt, null, f.deps);
    expect(f.transfer).toHaveBeenCalledWith(2, f.ctx.ticket);
    expect(f.sent).toEqual(["Aguarde."]);
  });

  it("sem fila no prompt: não transfere, mas tira a ação da resposta", async () => {
    const f = makeFakes({ response: `${TRANSFER_ACTION}` });
    await runOpenAi(f.ctx, { ...prompt, queueId: null }, null, f.deps);
    expect(f.transfer).not.toHaveBeenCalled();
    expect(f.sent).toEqual([]);
  });

  it("(5) resposta que era só a ação de transferência: não envia texto vazio", async () => {
    const f = makeFakes({ response: `  ${TRANSFER_ACTION}  ` });
    expect(await runOpenAi(f.ctx, prompt, null, f.deps)).toBe("replied");
    expect(f.sent).toEqual([]);
    expect(f.store.get(STEP.send)).toBe("empty");
  });

  it("áudio: a transcrição fica guardada; falha depois da transcrição não transcreve de novo", async () => {
    const f = makeFakes({ body: "", mediaType: "audio" });
    f.chat.mockImplementationOnce(async () => { throw new Error("OpenAI indisponível"); });
    await expect(runOpenAi(f.ctx, prompt, "/tmp/public/waha-12-M1.ogg", f.deps)).rejects.toThrow("OpenAI indisponível");
    expect(f.transcribe).toHaveBeenCalledTimes(1);
    expect(await runOpenAi(f.ctx, prompt, "/tmp/public/waha-12-M1.ogg", f.deps)).toBe("replied");
    expect(f.transcribe).toHaveBeenCalledTimes(1);
    expect(f.sent).toEqual(["Resposta da IA"]);
  });
});

describe("resposta em voz: TTS por etapa e temporários sempre apagados", () => {
  const voicePrompt = { ...prompt, voice: "pt-BR-FranciscaNeural", voiceKey: "k", voiceRegion: "brazilsouth" };

  it("sucesso: sintetiza, envia como voz e apaga o mp3 e o wav", async () => {
    const f = makeFakes();
    await runOpenAi(f.ctx, voicePrompt, null, f.deps);
    expect(f.media).toHaveLength(1);
    expect(f.media[0]).toMatchObject({ type: "voice", mimetype: "audio/mpeg" });
    expect(f.deleted.some(p => p.endsWith(".mp3"))).toBe(true);
    expect(f.deleted.some(p => p.endsWith(".wav"))).toBe(true);
    expect(f.store.get(STEP.send)).toBe("voice");
  });

  it("TTS falho: temporários apagados (wav e mp3), erro propagado, marcador do áudio não fica", async () => {
    const f = makeFakes();
    f.speak.mockImplementationOnce(async () => { throw new Error("TTS falhou ao sintetizar"); });
    await expect(runOpenAi(f.ctx, voicePrompt, null, f.deps)).rejects.toThrow("TTS falhou");
    expect(f.deleted.some(p => p.endsWith(".wav"))).toBe(true);
    expect(f.deleted.some(p => p.endsWith(".mp3"))).toBe(true);
    expect(f.store.has(STEP.tts)).toBe(false);
  });

  it("envio do áudio falho: temporários apagados; o retry gera o áudio de novo (não reaproveita arquivo apagado)", async () => {
    const f = makeFakes({ mediaFail: 1 });
    await expect(runOpenAi(f.ctx, voicePrompt, null, f.deps)).rejects.toThrow();
    expect(f.deleted.some(p => p.endsWith(".wav"))).toBe(true);
    expect(f.deleted.some(p => p.endsWith(".mp3"))).toBe(true);
    expect(await runOpenAi(f.ctx, voicePrompt, null, f.deps)).toBe("replied");
    expect(f.speak).toHaveBeenCalledTimes(2);
    expect(f.media).toHaveLength(1);
  });

  it("crash depois da síntese (marcador do áudio e arquivo ainda existem): o retry reaproveita o áudio, sem nova síntese", async () => {
    const f = makeFakes();
    // simula o estado de um processo que caiu depois de gerar o áudio e antes de enviar
    f.store.set(STEP.reply, JSON.stringify({ promptId: 3, response: "Áudio pronto" }));
    f.store.set(STEP.tts, JSON.stringify({ base: "/tmp/public/9_1", mp3: "/tmp/public/9_1.mp3" }));
    f.deps.fileExists = () => true;
    expect(await runOpenAi(f.ctx, voicePrompt, null, f.deps)).toBe("replied");
    expect(f.speak).not.toHaveBeenCalled();
    expect(f.chat).not.toHaveBeenCalled();
    expect(f.media[0].path).toBe("/tmp/public/9_1.mp3");
  });
});

describe("transferência: a flag do bot é aplicada direto no ticket", () => {
  it("transferToQueue: UpdateTicketService com a fila e ticket.update com useIntegration false e promptId null", async () => {
    const UpdateTicketService = (require("../../../TicketServices/UpdateTicketService") as any).default as jest.Mock;
    const ticket: any = { id: 9, companyId: 4, update: jest.fn(async () => ({})) };
    await transferToQueue(2, ticket);
    expect(UpdateTicketService).toHaveBeenCalledWith({ ticketData: { queueId: 2 }, ticketId: 9, companyId: 4 });
    expect(ticket.update).toHaveBeenCalledWith({ useIntegration: false, promptId: null });
  });
});

describe("timeout e sanitização", () => {
  it("timeout da OpenAI: falha com código ETIMEDOUT (transitório para o retry) e nada enviado", async () => {
    const f = makeFakes();
    f.chat.mockImplementationOnce(async () => {
      throw Object.assign(new Error("timeout of 30000ms exceeded"), { code: "ECONNABORTED" });
    });
    await expect(runOpenAi(f.ctx, prompt, null, f.deps)).rejects.toThrow("timeout");
    expect(f.sent).toEqual([]);
  });

  it("orçamento esgotado antes da chamada: falha transitória (ETIMEDOUT) e a IA não é chamada", async () => {
    let now = 0;
    const f = makeFakes();
    f.deps.budget = new Budget(10, () => now);
    now = 20;
    const err = await runOpenAi(f.ctx, prompt, null, f.deps).catch(e => e);
    expect(err.code).toBe("ETIMEDOUT");
    expect(f.chat).not.toHaveBeenCalled();
  });

  it("erro da OpenAI: relança e loga sem a chave, sem config nem headers", async () => {
    const f = makeFakes();
    const leaked = Object.assign(new Error("Request failed with status code 429"), {
      response: { status: 429 },
      config: { headers: { Authorization: `Bearer ${API_KEY}` }, url: "https://api.openai.com/v1/chat/completions" }
    });
    f.chat.mockImplementationOnce(async () => { throw safeOpenAiError(leaked); });
    await expect(runOpenAi(f.ctx, prompt, null, f.deps)).rejects.toThrow("status code 429");
    const logged = JSON.stringify((logger.warn as unknown as jest.Mock).mock.calls);
    expect(logged).toContain("openai_failed");
    expect(logged).not.toContain(API_KEY);
    expect(logged).not.toContain("Authorization");
    expect(logged).not.toContain("headers");
  });

  it("safeOpenAiError: mantém código e status, descarta a configuração", () => {
    const raw = Object.assign(new Error("boom"), { code: "ECONNRESET", config: { headers: { Authorization: API_KEY } }, response: { status: 503, data: {} } });
    const out: any = safeOpenAiError(raw);
    expect(out.code).toBe("ECONNRESET");
    expect(out.response).toEqual({ status: 503 });
    expect(JSON.stringify(out)).not.toContain(API_KEY);
    expect(out.config).toBeUndefined();
  });
});
