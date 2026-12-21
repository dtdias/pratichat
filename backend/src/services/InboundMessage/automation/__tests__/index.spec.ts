jest.mock("../../../../utils/logger", () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() } }));
import ShowTicketService from "../../../TicketServices/ShowTicketService";
import FindOrCreateATicketTrakingService from "../../../TicketServices/FindOrCreateATicketTrakingService";
import ShowWhatsAppService from "../../../WhatsappService/ShowWhatsAppService";
import ShowQueueIntegrationService from "../../../QueueIntegrationServices/ShowQueueIntegrationService";
import { processInboundAutomation } from "../index";
import * as queues from "../queues";
import { handleRatingReply, isRatingPending } from "../rating";
import { runIntegrationBot } from "../../bots/dispatch";
import { LRM } from "../menus";

jest.mock("../../../../models/Queue", () => ({ __esModule: true, default: { findByPk: jest.fn(async () => null) } }));
jest.mock("../../bots/billing/router", () => ({ isBillingQueue: () => false, isTrustQueue: () => false, runBilling: jest.fn(async () => "skipped"), runTrustUnlock: jest.fn(async () => "skipped") }));
jest.mock("../../../TicketServices/ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../TicketServices/FindOrCreateATicketTrakingService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../WhatsappService/ShowWhatsAppService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../QueueIntegrationServices/ShowQueueIntegrationService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../queues", () => ({
  botContextOf: (c: any, t: any) => ({ ticket: t, msg: c.msg }),
  claimWindow: jest.fn(),
  companyOutOfHoursMessage: jest.fn(),
  queueOutOfHoursFor: jest.fn(),
  handleChatbot: jest.fn(),
  sendConnectionGreeting: jest.fn(),
  sendToTicket: jest.fn(),
  verifyQueue: jest.fn()
}));
jest.mock("../rating", () => ({ handleRatingReply: jest.fn(), isRatingPending: jest.fn() }));
jest.mock("../integrations", () => ({ runIntegration: jest.fn() }));
// bots (OpenAI/Typebot) substituídos: este teste cobre o orquestrador, não os bots
jest.mock("../../bots/dispatch", () => ({
  buildBotContext: (p: any) => ({ ...p, sender: {} }),
  runIntegrationBot: jest.fn(),
  runPromptBot: jest.fn(),
  promptInProgress: async (steps: any) => {
    const raw = await steps.done("openai_reply");
    return raw === null ? null : JSON.parse(raw).promptId ?? null;
  }
}));
// cache em memória para os marcadores de etapa (sem jest.fn: resetAllMocks não derruba)
const mockStore = new Map<string, string>();
jest.mock("../../../../libs/cache", () => ({
  cacheLayer: {
    get: async (k: string) => (mockStore.has(k) ? mockStore.get(k) : null),
    set: async (k: string, v: string) => void mockStore.set(k, v),
    del: async (k: string) => void mockStore.delete(k),
    setIfAbsent: async () => true
  }
}));

const q = queues as unknown as Record<string, jest.Mock>;
const mTicket = ShowTicketService as unknown as jest.Mock;
const mTracking = FindOrCreateATicketTrakingService as unknown as jest.Mock;
const mWA = ShowWhatsAppService as unknown as jest.Mock;
const mIntegration = ShowQueueIntegrationService as unknown as jest.Mock;

let ticket: any;
let tracking: any;

const waWith = (over: Record<string, unknown> = {}) => ({
  id: 12,
  companyId: 4,
  greetingMessage: "Bem-vindo",
  queues: [{ id: 1 }],
  integrationId: null,
  ...over
});

let msgSeq = 0;
// id único por chamada (os marcadores são por mensagem)
const run = (body: string, msg: Record<string, unknown> = {}) =>
  processInboundAutomation({
    companyId: 4,
    whatsappId: 12,
    ticketId: 7,
    msg: { id: `M${++msgSeq}`, body, fromMe: false, isGroup: false, chatId: "5511999990000@c.us", ...msg } as any
  });

beforeEach(() => {
  jest.resetAllMocks();
  mockStore.clear();
  ticket = {
    id: 7,
    companyId: 4,
    whatsappId: 12,
    queueId: null,
    queueOptionId: null,
    chatbot: false,
    userId: null,
    useIntegration: false,
    integrationId: null,
    status: "open",
    contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false },
    update: jest.fn(async (d: Record<string, unknown>) => Object.assign(ticket, d))
  };
  tracking = { chatbotAt: null, update: jest.fn(async () => ({})) };
  mTicket.mockImplementation(async () => ticket);
  mTracking.mockImplementation(async () => tracking);
  mWA.mockResolvedValue(waWith());
  (isRatingPending as unknown as jest.Mock).mockReturnValue(false);
  (handleRatingReply as unknown as jest.Mock).mockResolvedValue(false);
  q.companyOutOfHoursMessage.mockResolvedValue(null);
  q.queueOutOfHoursFor.mockResolvedValue(null);
  q.claimWindow.mockResolvedValue(true);
  q.sendConnectionGreeting.mockResolvedValue(true);
  q.verifyQueue.mockResolvedValue(undefined);
  q.handleChatbot.mockResolvedValue(undefined);
  q.sendToTicket.mockResolvedValue(undefined);
  (runIntegrationBot as unknown as jest.Mock).mockResolvedValue(false);
  mIntegration.mockResolvedValue({ id: 5, type: "n8n", urlN8N: "http://x" });
});

describe("processInboundAutomation: ordem e regras do legado", () => {
  it("mensagem do atendente (fromMe) que não é '#': não roda nada", async () => {
    expect(await run("oi", { fromMe: true })).toEqual({ status: "none" });
    expect(q.verifyQueue).not.toHaveBeenCalled();
    expect(q.sendToTicket).not.toHaveBeenCalled();
    expect(ticket.update).not.toHaveBeenCalled();
  });

  it("'#' do atendente (fromMe): reseta fila e chatbot como o legado, sem disparar o resto da automação", async () => {
    ticket.queueId = 2;
    ticket.chatbot = true;
    ticket.queueOptionId = 21;
    expect(await run("#", { fromMe: true, id: "FM-1" })).toEqual({ status: "reset" });
    expect(ticket.update).toHaveBeenCalledWith({ queueOptionId: null, chatbot: false, queueId: null });
    expect(ticket.queueId).toBeNull();
    expect(q.verifyQueue).not.toHaveBeenCalled();
    expect(q.handleChatbot).not.toHaveBeenCalled();
    expect(q.sendToTicket).not.toHaveBeenCalled();
    expect(q.sendConnectionGreeting).not.toHaveBeenCalled();
  });

  it("'#' do atendente repetido (retry): não reaplica o reset (marcador da etapa)", async () => {
    ticket.queueId = 2;
    await run("#", { fromMe: true, id: "FM-2" });
    ticket.queueId = 5; // o ticket mudou depois (outra mensagem)
    await run("#", { fromMe: true, id: "FM-2" });
    expect(ticket.queueId).toBe(5);
  });

  it("'#' zera o ticket e volta ao menu de filas", async () => {
    ticket.queueId = 2;
    expect(await run(" # ")).toEqual({ status: "reset_to_menu" });
    expect(ticket.update).toHaveBeenCalledWith({ queueOptionId: null, chatbot: false, queueId: null });
    expect(q.verifyQueue).toHaveBeenCalledTimes(1);
  });

  it("avaliação pendente com resposta válida: encerra e não segue o fluxo", async () => {
    (isRatingPending as unknown as jest.Mock).mockReturnValue(true);
    (handleRatingReply as unknown as jest.Mock).mockResolvedValue(true);
    expect(await run("2")).toEqual({ status: "rating" });
    expect(q.verifyQueue).not.toHaveBeenCalled();
  });

  it("avaliação pendente com resposta inválida: a mensagem segue o fluxo", async () => {
    (isRatingPending as unknown as jest.Mock).mockReturnValue(true);
    (handleRatingReply as unknown as jest.Mock).mockResolvedValue(false);
    await run("quero saber o prazo");
    expect(q.verifyQueue).toHaveBeenCalledTimes(1);
  });

  it("expediente da empresa: envia 1x dentro da janela (debounce) e não segue", async () => {
    q.companyOutOfHoursMessage.mockResolvedValue("Fechado");
    q.claimWindow.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await run("oi")).toEqual({ status: "out_of_hours" });
    expect(await run("oi de novo")).toEqual({ status: "out_of_hours_debounced" });
    expect(q.sendToTicket).toHaveBeenCalledTimes(1);
    expect(q.sendToTicket).toHaveBeenCalledWith(4, 7, `${LRM} Fechado`);
    expect(q.verifyQueue).not.toHaveBeenCalled();
  });

  it("expediente da fila já atribuída: envia a mensagem da fila e não segue", async () => {
    ticket.queueId = 2;
    q.queueOutOfHoursFor.mockResolvedValue("Fila fechada");
    expect(await run("oi")).toEqual({ status: "out_of_hours" });
    expect(q.sendToTicket).toHaveBeenCalledWith(4, 7, "Fila fechada");
    expect(q.verifyQueue).not.toHaveBeenCalled();
  });

  it("conexão sem filas: saudação 1x (quem decide é sendConnectionGreeting) e não cai no menu", async () => {
    mWA.mockResolvedValue(waWith({ queues: [] }));
    expect(await run("oi")).toEqual({ status: "greeting" });
    expect(q.sendConnectionGreeting).toHaveBeenCalledTimes(1);
    expect(q.verifyQueue).not.toHaveBeenCalled();
  });

  it("conexão COM filas: nunca envia a saudação da conexão (só o menu)", async () => {
    await run("oi");
    expect(q.sendConnectionGreeting).not.toHaveBeenCalled();
    expect(q.verifyQueue).toHaveBeenCalledTimes(1);
  });

  it("ticket sem fila: menu de filas e marca chatbotAt", async () => {
    await run("oi");
    expect(q.verifyQueue).toHaveBeenCalledTimes(1);
    expect(tracking.update).toHaveBeenCalledWith({ chatbotAt: expect.any(Date) });
  });

  it("grupo não recebe menu de filas", async () => {
    expect(await run("oi", { isGroup: true })).toEqual({ status: "none" });
    expect(q.verifyQueue).not.toHaveBeenCalled();
  });

  it("chatbot: ticket que já tinha fila ao chegar a mensagem lê a opção (dontReadFirst=false)", async () => {
    ticket.queueId = 2;
    ticket.chatbot = true;
    expect(await run("1")).toEqual({ status: "chatbot" });
    expect(q.handleChatbot).toHaveBeenCalledWith(expect.objectContaining({ ticketId: 7 }), false);
  });

  it("chatbot: a mensagem que escolheu a fila agora não vira opção (dontReadFirst=true)", async () => {
    q.verifyQueue.mockImplementation(async () => {
      ticket.queueId = 1;
      ticket.chatbot = true;
    });
    expect(await run("1")).toEqual({ status: "chatbot" });
    expect(q.handleChatbot).toHaveBeenCalledWith(expect.anything(), true);
  });

  it("integração da conexão (ticket sem fila, chatbot ativo): dispara e não segue", async () => {
    mWA.mockResolvedValue(waWith({ integrationId: 5 }));
    ticket.chatbot = true;
    expect(await run("oi")).toEqual({ status: "integration" });
    expect(runIntegrationBot).toHaveBeenCalledTimes(1);
    expect(q.verifyQueue).not.toHaveBeenCalled();
  });

  it("integração ativa no ticket: a mensagem vai para a integração, sem menu", async () => {
    ticket.queueId = 2;
    ticket.useIntegration = true;
    ticket.integrationId = 5;
    expect(await run("quero falar com alguém")).toEqual({ status: "integration" });
    expect(runIntegrationBot).toHaveBeenCalledTimes(1);
    expect(q.handleChatbot).not.toHaveBeenCalled();
  });

  it("legado WAHA removido: o módulo de automação antigo não existe mais (sem automação dupla)", () => {
    expect(() => require("../../../TicketServices/WahaInboundAutomationService")).toThrow();
  });
});
