jest.mock("../../../../utils/logger", () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() } }));
import ShowTicketService from "../../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../../TicketServices/UpdateTicketService";
import FindOrCreateATicketTrakingService from "../../../TicketServices/FindOrCreateATicketTrakingService";
import SendWhatsAppMessage from "../../../WbotServices/SendWhatsAppMessage";
import VerifyCurrentSchedule from "../../../CompanyService/VerifyCurrentSchedule";
import ShowWhatsAppService from "../../../WhatsappService/ShowWhatsAppService";
import ShowQueueIntegrationService from "../../../QueueIntegrationServices/ShowQueueIntegrationService";
import Queue from "../../../../models/Queue";
import QueueOption from "../../../../models/QueueOption";
import Setting from "../../../../models/Setting";
import Message from "../../../../models/Message";
import { runIntegrationBot, runPromptBot } from "../../bots/dispatch";
import { processInboundAutomation } from "../index";
import { isRatingPending } from "../rating";

/**
 * Cabeamento dos bots no pipeline (3a): OpenAI da conexão (5b), OpenAI em ticket com prompt (6b), prompt
 * da fila escolhida (queue_prompt). Os bots reais são substituídos por fakes; o resto é o fluxo real.
 */

const mockStore = new Map<string, string>();
jest.mock("../../../../libs/cache", () => ({
  cacheLayer: {
    get: async (k: string) => (mockStore.has(k) ? mockStore.get(k) : null),
    set: async (k: string, v: string) => void mockStore.set(k, v),
    del: async (k: string) => void mockStore.delete(k),
    setIfAbsent: async (k: string, v: string) => {
      if (mockStore.has(k)) return false;
      mockStore.set(k, v);
      return true;
    }
  }
}));
jest.mock("../../../../models/Queue", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../../models/QueueOption", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(), findAll: jest.fn(), findOne: jest.fn(), count: jest.fn() }
}));
jest.mock("../../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../../models/Message", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../TicketServices/ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../TicketServices/UpdateTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../TicketServices/FindOrCreateATicketTrakingService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../WbotServices/SendWhatsAppMessage", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../CompanyService/VerifyCurrentSchedule", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../WhatsappService/ShowWhatsAppService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../QueueIntegrationServices/ShowQueueIntegrationService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../bots/billing/router", () => ({ isBillingQueue: () => false, isTrustQueue: () => false, runBilling: jest.fn(async () => "skipped"), runTrustUnlock: jest.fn(async () => "skipped") }));
jest.mock("../../bots/dispatch", () => ({
  buildBotContext: (p: any) => ({ ...p, sender: {} }),
  runIntegrationBot: jest.fn(),
  runPromptBot: jest.fn(),
  // função comum (não jest.fn): o resetAllMocks não apaga
  promptInProgress: async (steps: any) => {
    const raw = await steps.done("openai_reply");
    return raw === null ? null : JSON.parse(raw).promptId ?? null;
  }
}));
jest.mock("../rating", () => ({ handleRatingReply: jest.fn(), isRatingPending: jest.fn(() => false) }));

let ticket: any;
let tracking: any;
let sent: string[];
let updates: any[];
let sendFailures: number;
let promptFailures: number;
let waPromptId: number | null;

const queues = () => [
  { id: 1, name: "Vendas", greetingMessage: "", options: [], integrationId: null, promptId: 5, orderQueue: 1 },
  { id: 2, name: "Suporte", greetingMessage: "", options: [{ id: 21 }], integrationId: null, promptId: null, orderQueue: 2 }
];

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
    promptId: null,
    amountUsedBotQueues: 0,
    status: "open",
    isGroup: false,
    contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false },
    update: async (d: Record<string, unknown>) => Object.assign(ticket, d)
  };
  tracking = { chatbotAt: null, update: async (d: Record<string, unknown>) => Object.assign(tracking, d) };
  sent = [];
  updates = [];
  sendFailures = 0;
  promptFailures = 0;
  waPromptId = null;

  (ShowTicketService as unknown as jest.Mock).mockImplementation(async () => ticket);
  (UpdateTicketService as unknown as jest.Mock).mockImplementation(async ({ ticketData }: any) => {
    updates.push(ticketData);
    if ("queueId" in ticketData) ticket.queueId = ticketData.queueId;
    if ("chatbot" in ticketData) ticket.chatbot = ticketData.chatbot;
    if ("promptId" in ticketData) ticket.promptId = ticketData.promptId;
    if ("useIntegration" in ticketData) ticket.useIntegration = ticketData.useIntegration;
    return {};
  });
  (FindOrCreateATicketTrakingService as unknown as jest.Mock).mockImplementation(async () => tracking);
  (SendWhatsAppMessage as unknown as jest.Mock).mockImplementation(async ({ body }: any) => {
    if (sendFailures > 0) {
      sendFailures -= 1;
      throw new Error("ERR_SENDING_WAPP_MSG");
    }
    sent.push(String(body));
    return {};
  });
  (ShowWhatsAppService as unknown as jest.Mock).mockImplementation(async () => ({
    id: 12,
    companyId: 4,
    greetingMessage: "Bem-vindo",
    maxUseBotQueues: 0,
    timeUseBotQueues: "0",
    integrationId: null,
    promptId: waPromptId,
    outOfHoursMessage: null,
    queues: queues()
  }));
  (VerifyCurrentSchedule as unknown as jest.Mock).mockImplementation(async () => null);
  (Setting.findOne as unknown as jest.Mock).mockImplementation(async () => null);
  (Message.findOne as unknown as jest.Mock).mockImplementation(async () => null);
  (Queue.findByPk as unknown as jest.Mock).mockImplementation(async (id: number) =>
    id === 1 || id === 2 ? { id, outOfHoursMessage: null, schedules: [] } : null
  );
  (QueueOption.findAll as unknown as jest.Mock).mockImplementation(async () => []);
  (QueueOption.count as unknown as jest.Mock).mockImplementation(async () => 0);
  (QueueOption.findOne as unknown as jest.Mock).mockImplementation(async () => null);
  (QueueOption.findByPk as unknown as jest.Mock).mockImplementation(async () => null);
  (isRatingPending as unknown as jest.Mock).mockReturnValue(false);
  (runPromptBot as unknown as jest.Mock).mockImplementation(async () => {
    if (promptFailures > 0) {
      promptFailures -= 1;
      throw new Error("OpenAI indisponível");
    }
    sent.push("[resposta OpenAI]");
    return "replied";
  });
  (runIntegrationBot as unknown as jest.Mock).mockResolvedValue(true);
});

let n = 0;
const run = (body: string, id = `B${++n}`) =>
  processInboundAutomation({
    companyId: 4,
    whatsappId: 12,
    ticketId: 7,
    msg: { id, body, fromMe: false, isGroup: false, chatId: "5511999990000@c.us", mediaType: null } as any
  });

const promptCalls = () => (runPromptBot as unknown as jest.Mock).mock.calls.length;

describe("OpenAI da conexão (passo 5b): responde no lugar do menu", () => {
  it("conexão com prompt e ticket sem fila: responde com a OpenAI e não mostra o menu", async () => {
    waPromptId = 3;
    expect(await run("oi")).toEqual({ status: "openai" });
    expect(promptCalls()).toBe(1);
    expect((runPromptBot as unknown as jest.Mock).mock.calls[0][1]).toBe(3);
    expect(sent).toEqual(["[resposta OpenAI]"]);
  });

  it("falha da OpenAI, retry com o mesmo id: responde 1x (o marcador impede a repetição)", async () => {
    waPromptId = 3;
    promptFailures = 1;
    await expect(run("oi", "C-1")).rejects.toThrow("OpenAI indisponível");
    expect(sent).toEqual([]);
    expect(await run("oi", "C-1")).toEqual({ status: "openai" });
    expect(await run("oi", "C-1")).toEqual({ status: "openai" });
    expect(promptCalls()).toBe(2);
    expect(sent).toEqual(["[resposta OpenAI]"]);
  });
});

describe("prompt da fila escolhida (queue_prompt) e OpenAI em ticket com prompt (6b)", () => {
  it("fila sem opções com prompt: a escolha é respondida pela OpenAI e o ticket fica com o bot", async () => {
    expect(await run("1", "Q-1")).toEqual({ status: "none" });
    expect(promptCalls()).toBe(1);
    expect(ticket.queueId).toBe(1);
    expect(ticket.promptId).toBe(5);
    expect(ticket.useIntegration).toBe(true);
  });

  it("próxima mensagem do cliente com o prompt ativo: segue para a OpenAI do ticket (6b)", async () => {
    await run("1", "Q-2");
    expect(await run("e o prazo de entrega?", "Q-3")).toEqual({ status: "openai" });
    expect(promptCalls()).toBe(2);
    expect((runPromptBot as unknown as jest.Mock).mock.calls[1][1]).toBe(5);
  });

  it("falha da OpenAI na escolha, retry: a escolha de fila não é repetida e a resposta sai 1x", async () => {
    promptFailures = 1;
    await expect(run("1", "Q-4")).rejects.toThrow("OpenAI indisponível");
    expect(updates.filter(u => "queueId" in u)).toHaveLength(1);
    expect(await run("1", "Q-4")).toEqual({ status: "none" });
    expect(updates.filter(u => "queueId" in u)).toHaveLength(1);
    expect(promptCalls()).toBe(2);
    expect(sent).toEqual(["[resposta OpenAI]"]);
  });

  it("regressão: fila com opções (sem prompt) continua com o menu/chatbot, sem OpenAI", async () => {
    expect(await run("2", "Q-5")).toEqual({ status: "chatbot" });
    expect(promptCalls()).toBe(0);
  });
});

describe("integração typebot passa pelo despacho (passo 5/6)", () => {
  it("ticket com integração ativa: usa o despacho de integração (não o POST direto)", async () => {
    ticket.queueId = 2;
    ticket.useIntegration = true;
    ticket.integrationId = 9;
    (ShowQueueIntegrationService as unknown as jest.Mock).mockResolvedValue({ id: 9, type: "typebot" });
    expect(await run("quero o boleto", "T-1")).toEqual({ status: "integration" });
    expect(runIntegrationBot).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: "typebot" }));
  });
});

describe("retomada pelo marcador da resposta (sem depender de 5b/6b/fila)", () => {
  const { stepKey } = require("../steps");
  const mark = (msgId: string, step: string, value: string) => mockStore.set(stepKey(12, msgId, step), value);

  it("retry com a resposta já gerada: segue pelo prompt guardado, mesmo com a transferência tendo mudado o ticket", async () => {
    // a OpenAI respondeu (openai_reply) e a transferência já tirou o prompt do ticket e a fila da conexão
    mark("RS-1", "openai_reply", JSON.stringify({ promptId: 5, response: "Vou te transferir" }));
    waPromptId = null;
    ticket.promptId = null;
    expect(await run("oi", "RS-1")).toEqual({ status: "openai" });
    expect(promptCalls()).toBe(1);
    expect((runPromptBot as unknown as jest.Mock).mock.calls[0][1]).toBe(5);
    expect(sent).toEqual(["[resposta OpenAI]"]); // só a resposta do bot; o menu não sai no retry
  });

  it("retry com escolha de fila já aplicada: a vinculação do prompt NÃO é reaplicada (não desfaz a transferência)", async () => {
    mark("RS-2", "queue_choice", "chosen:1");
    mark("RS-2", "queue_prompt_bind", "1");
    mark("RS-2", "openai_reply", JSON.stringify({ promptId: 5, response: "oi" }));
    ticket.queueId = 1;
    ticket.promptId = null; // a transferência já tirou o prompt
    ticket.useIntegration = false;
    await run("oi", "RS-2");
    expect(updates.filter(u => "promptId" in u)).toHaveLength(0);
    expect(ticket.promptId).toBeNull();
    expect(ticket.useIntegration).toBe(false);
  });
});
