import { logger } from "../../../../utils/logger";
import UpdateTicketService from "../../../TicketServices/UpdateTicketService";
import { Budget } from "../budget";
import { richTextToText, runTypebot, TypebotDeps, TypebotIntegration } from "../typebot";
import { BotContext, BotSender } from "../types";
import { memorySteps } from "./memorySteps";

jest.mock("../../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../TicketServices/UpdateTicketService", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));

const SECRET = "TEST-KEY-typebot-nao-vazar";
const BASE = "https://typebot.exemplo.test";
const integration: TypebotIntegration = {
  id: 7,
  urlN8N: BASE,
  typebotSlug: "atendimento",
  typebotExpires: 0,
  typebotKeywordFinish: "/sair",
  typebotKeywordRestart: "/reiniciar",
  typebotUnknownMessage: "Não entendi",
  typebotDelayMessage: 0,
  typebotRestartMessage: "Reiniciado"
};

const text = (t: string) => ({ type: "text", content: { richText: [{ children: [{ text: t }] }] } });

interface Env {
  ctx: BotContext;
  sent: string[];
  media: any[];
  store: Map<string, string>;
  posts: Array<{ url: string; body: any }>;
  deps: TypebotDeps;
  ticket: any;
}

/** Ambiente: API (http) e envio (sender) controláveis. `flow` é a resposta do startChat/continueChat. */
const makeEnv = (over: {
  body?: string;
  session?: string | null;
  status?: boolean;
  updatedAt?: Date;
  flow?: any;
  apiFail?: { on: "start" | "continue"; status?: number };
  sendFailOnCall?: number;
} = {}): Env => {
  const { store, steps } = memorySteps();
  const sent: string[] = [];
  const media: any[] = [];
  const posts: Array<{ url: string; body: any }> = [];
  let sendCalls = 0;
  const sender: BotSender = {
    sendText: async body => {
      sendCalls += 1;
      if (over.sendFailOnCall && sendCalls === over.sendFailOnCall) throw new Error("ERR_SENDING_WAPP_MSG");
      sent.push(body);
    },
    sendMedia: async m => void media.push(m),
    startTyping: async () => undefined,
    stopTyping: async () => undefined
  };
  const ticket: any = {
    id: 9,
    companyId: 4,
    typebotSessionId: over.session === undefined ? null : over.session,
    typebotStatus: over.status ?? true,
    updatedAt: over.updatedAt ?? new Date(),
    update: jest.fn(async (d: Record<string, unknown>) => Object.assign(ticket, d)),
    reload: jest.fn(async () => ticket)
  };
  const flow = over.flow ?? { sessionId: "S-1", messages: [text("Olá")] };
  const http = {
    post: jest.fn(async (url: string, data: any) => {
      posts.push({ url, body: data });
      if (over.apiFail && url.includes(over.apiFail.on === "start" ? "startChat" : "continueChat")) {
        throw Object.assign(new Error(`Request failed with status code ${over.apiFail.status ?? 500}`), {
          response: { status: over.apiFail.status ?? 500 },
          config: { headers: { Authorization: `Bearer ${SECRET}` }, url }
        });
      }
      if (url.includes("continueChat")) return { data: flow.continue ?? flow };
      return { data: flow };
    })
  };
  const ctx: BotContext = {
    companyId: 4,
    whatsapp: { id: 12 } as any,
    ticket,
    contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false },
    msg: { id: "M1", chatId: "5511999990000@c.us", fromMe: false, body: over.body ?? "oi", mediaType: null, hasMedia: false, quotedId: null, pushName: "Ana", participant: null, isGroup: false, timestamp: 1, ack: 0, raw: {} } as any,
    sender,
    steps
  };
  const deps: TypebotDeps = { http, sleep: async () => undefined, budget: new Budget(1_000_000) };
  return { ctx, sent, media, store, posts, deps, ticket };
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("richTextToText: formatação para o WhatsApp", () => {
  it("negrito, itálico, sublinhado e link", () => {
    const content = {
      richText: [
        { children: [{ text: "Oi " }, { text: "forte", bold: true }, { text: " e " }, { text: "itálico", italic: true }] },
        { children: [{ text: "sub", underline: true }, { text: " " }, { text: "site", url: "https://x.test" }] }
      ]
    };
    expect(richTextToText(content)).toBe("Oi *forte* e _itálico_\n~sub~ [site](https://x.test)");
  });

  it("filhos aninhados são renderizados antes da formatação do pai", () => {
    expect(richTextToText({ richText: [{ children: [{ bold: true, children: [{ text: "a" }, { text: "b", italic: true }] }] }] })).toBe("*a_b_*");
  });

  it("sem rich text: string vazia", () => {
    expect(richTextToText(undefined)).toBe("");
  });
});

describe("turno do Typebot", () => {
  it("primeira mensagem: startChat com slug e número; sessão gravada; resposta e marcadores por item", async () => {
    const e = makeEnv({ session: null });
    expect(await runTypebot(e.ctx, integration, e.deps)).toBe("handled");
    expect(e.posts[0].url).toBe(`${BASE}/api/v1/typebots/atendimento/startChat`);
    expect(e.posts[0].body.prefilledVariables).toMatchObject({ number: "5511999990000" });
    expect(e.ticket.update).toHaveBeenCalledWith({ typebotSessionId: "S-1", typebotStatus: true, useIntegration: true, integrationId: 7 });
    expect(e.sent).toEqual(["Olá"]);
    expect(e.store.get("typebot_reply")).toContain("S-1");
    expect(e.store.get("typebot_sent:0")).toBe("1");
  });

  it("sessão existente: continueChat com o texto do cliente", async () => {
    const e = makeEnv({ session: "S-9", body: "quero boleto", flow: { messages: [text("Continuando")] } });
    await runTypebot(e.ctx, integration, e.deps);
    expect(e.posts[0]).toEqual({ url: `${BASE}/api/v1/sessions/S-9/continueChat`, body: { message: "quero boleto" } });
    expect(e.sent).toEqual(["Continuando"]);
  });

  it("escolha (choice input): lista com ▶️ depois do texto", async () => {
    const e = makeEnv({
      session: "S-9",
      flow: { messages: [text("Escolha:")], input: { type: "choice input", items: [{ content: "Boleto" }, { content: "Pix" }] } }
    });
    await runTypebot(e.ctx, integration, e.deps);
    expect(e.sent).toEqual(["Escolha:", "▶️ Boleto\n▶️ Pix"]);
  });

  it("sem mensagens de resposta: envia a mensagem de não entendido", async () => {
    const e = makeEnv({ session: "S-9", flow: { messages: [] } });
    await runTypebot(e.ctx, integration, e.deps);
    expect(e.sent).toEqual(["Não entendi"]);
  });

  it("imagem e áudio do fluxo viram sendMedia", async () => {
    const e = makeEnv({
      session: "S-9",
      flow: { messages: [{ type: "image", content: { url: "https://cdn/x.png" } }, { type: "audio", content: { url: "https://cdn/a.mp3" } }] }
    });
    await runTypebot(e.ctx, integration, e.deps);
    expect(e.media).toEqual([
      { type: "image", url: "https://cdn/x.png", mimetype: "image/png" },
      { type: "voice", url: "https://cdn/a.mp3", mimetype: "audio/mp4" }
    ]);
  });

  it("'#' sem JSON válido é texto comum", async () => {
    const e = makeEnv({ session: "S-9", flow: { messages: [text("#isto não é json")] } });
    await runTypebot(e.ctx, integration, e.deps);
    expect(e.sent).toEqual(["#isto não é json"]);
  });

  it("comando '#{stopBot}': desliga a integração e para o turno", async () => {
    const e = makeEnv({ session: "S-9", flow: { messages: [text('#{"stopBot":true}'), text("depois")] } });
    await runTypebot(e.ctx, integration, e.deps);
    expect(e.ticket.update).toHaveBeenCalledWith({ useIntegration: false });
    expect(e.sent).toEqual([]);
  });

  it("comando '#' de transferência: UpdateTicket com a fila, sem usuário", async () => {
    const e = makeEnv({ session: "S-9", flow: { messages: [text('#{"queueId":3}')] } });
    await runTypebot(e.ctx, integration, e.deps);
    expect(UpdateTicketService).toHaveBeenCalledWith(expect.objectContaining({
      ticketData: { queueId: 3, chatbot: false, useIntegration: false, integrationId: null }
    }));
    // o legado ignora useIntegration/integrationId no UpdateTicketService: a flag vai direto no ticket
    expect(e.ticket.update).toHaveBeenCalledWith({ useIntegration: false, integrationId: null });
  });

  it("reinício: zera a sessão, manda a mensagem de reinício e não consulta o fluxo", async () => {
    const e = makeEnv({ session: "S-9", body: "/reiniciar" });
    await runTypebot(e.ctx, integration, e.deps);
    expect(e.ticket.update).toHaveBeenCalledWith({ typebotSessionId: null });
    expect(e.sent).toEqual(["Reiniciado"]);
    expect(e.posts).toEqual([]);
  });

  it("encerramento: fecha o ticket uma vez (retry não repete) e não consulta o fluxo", async () => {
    const e = makeEnv({ session: "S-9", body: "/sair" });
    await runTypebot(e.ctx, integration, e.deps);
    await runTypebot(e.ctx, integration, e.deps);
    expect(UpdateTicketService).toHaveBeenCalledTimes(1);
    expect(UpdateTicketService).toHaveBeenCalledWith(expect.objectContaining({ ticketData: { status: "closed", useIntegration: false, integrationId: null } }));
    expect(e.posts).toEqual([]);
  });

  it("sessão inativa (typebotStatus falso): não faz nada", async () => {
    const e = makeEnv({ session: "S-9", status: false });
    expect(await runTypebot(e.ctx, integration, e.deps)).toBe("skipped");
    expect(e.posts).toEqual([]);
    expect(e.sent).toEqual([]);
  });

  it("sessão expirada: zera e inicia outra", async () => {
    const e = makeEnv({ session: "S-OLD", updatedAt: new Date(Date.now() - 60 * 60 * 1000) });
    await runTypebot(e.ctx, { ...integration, typebotExpires: 30 }, e.deps);
    expect(e.posts[0].url).toContain("/startChat");
  });
});

describe("retry: o Typebot não reinicia e continua do item seguinte", () => {
  it("falha no 2º item: o retry envia do 2º em diante, sem chamar o Typebot de novo e sem zerar a sessão", async () => {
    const e = makeEnv({ session: null, flow: { sessionId: "S-1", messages: [text("Um"), text("Dois"), text("Três")] }, sendFailOnCall: 2 });
    await expect(runTypebot(e.ctx, integration, e.deps)).rejects.toThrow("ERR_SENDING_WAPP_MSG");
    expect(e.sent).toEqual(["Um"]);
    const postsAfterFirst = e.posts.length;
    expect(e.ticket.typebotSessionId).toBe("S-1");

    expect(await runTypebot(e.ctx, integration, e.deps)).toBe("handled");
    expect(e.posts.length).toBe(postsAfterFirst); // nenhuma chamada nova ao Typebot
    expect(e.sent).toEqual(["Um", "Dois", "Três"]); // "Um" não foi reenviado
    expect(e.ticket.typebotSessionId).toBe("S-1");
  });

  it("falha de envio NÃO zera a sessão (só erro da API zera)", async () => {
    const e = makeEnv({ session: "S-9", flow: { messages: [text("Um")] }, sendFailOnCall: 1 });
    await expect(runTypebot(e.ctx, integration, e.deps)).rejects.toThrow();
    expect(e.ticket.typebotSessionId).toBe("S-9");
    expect(e.ticket.update).not.toHaveBeenCalledWith({ typebotSessionId: null });
  });
});

describe("janela residual fechada: queda entre a resposta e a gravação da sessão", () => {
  it("cai depois de gravar typebot_reply e antes de persistir a sessão: o retry NÃO refaz o startChat e grava a sessão", async () => {
    const e = makeEnv({ session: null, flow: { sessionId: "S-1", messages: [text("Um")] } });
    // a primeira gravação da sessão no ticket falha (simula queda do processo nesse ponto)
    e.ticket.update.mockImplementationOnce(async () => {
      throw new Error("queda entre a resposta e a sessão");
    });
    await expect(runTypebot(e.ctx, integration, e.deps)).rejects.toThrow("queda");
    expect(e.store.get("typebot_reply")).toContain("S-1");
    const startCalls = e.posts.filter(p => p.url.includes("startChat")).length;
    expect(startCalls).toBe(1);

    expect(await runTypebot(e.ctx, integration, e.deps)).toBe("handled");
    expect(e.posts.filter(p => p.url.includes("startChat")).length).toBe(1); // sem novo startChat
    expect(e.posts.filter(p => p.url.includes("continueChat")).length).toBe(0); // nem o continue do cliente
    expect(e.ticket.typebotSessionId).toBe("S-1");
    expect(e.sent).toEqual(["Um"]);
  });
});

describe("erros da API: a sessão é zerada, e só nesse caso", () => {
  it("startChat com 500: zera a sessão, relança e loga sem config/headers", async () => {
    const e = makeEnv({ session: null, apiFail: { on: "start", status: 500 } });
    await expect(runTypebot(e.ctx, integration, e.deps)).rejects.toThrow("status code 500");
    expect(e.ticket.update).toHaveBeenCalledWith({ typebotSessionId: null });
    const logged = JSON.stringify((logger.warn as unknown as jest.Mock).mock.calls);
    expect(logged).toContain("typebot_api_failed");
    expect(logged).not.toContain(SECRET);
    expect(logged).not.toContain("Authorization");
    expect(logged).not.toContain("headers");
  });

  it("continueChat com 404: zera a sessão", async () => {
    const e = makeEnv({ session: "S-9", apiFail: { on: "continue", status: 404 } });
    await expect(runTypebot(e.ctx, integration, e.deps)).rejects.toThrow("status code 404");
    expect(e.ticket.update).toHaveBeenCalledWith({ typebotSessionId: null });
  });
});
