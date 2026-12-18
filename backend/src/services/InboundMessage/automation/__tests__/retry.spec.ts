jest.mock("../../../../utils/logger", () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() } }));
import Queue from "../../../../models/Queue";
import QueueOption from "../../../../models/QueueOption";
import Setting from "../../../../models/Setting";
import Message from "../../../../models/Message";
import ShowTicketService from "../../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../../TicketServices/UpdateTicketService";
import FindOrCreateATicketTrakingService from "../../../TicketServices/FindOrCreateATicketTrakingService";
import SendWhatsAppMessage from "../../../WbotServices/SendWhatsAppMessage";
import VerifyCurrentSchedule from "../../../CompanyService/VerifyCurrentSchedule";
import ShowWhatsAppService from "../../../WhatsappService/ShowWhatsAppService";
import ShowQueueIntegrationService from "../../../QueueIntegrationServices/ShowQueueIntegrationService";
import { processInboundAutomation } from "../index";
import { isRatingPending } from "../rating";
import { createStepStore, runStep } from "../steps";
import { chatbotMenuText, queueMenuText } from "../menus";
import { runIntegration } from "../integrations";

/**
 * Retry da automação com efeitos reais (queues.ts, index.ts, steps.ts). Só os serviços externos são
 * fakes: ticket, opções, envio (com falha injetável) e cache em memória. Marcadores por etapa: um
 * retry com o mesmo id da mensagem pula o que já foi feito e NÃO reinterpreta a mensagem.
 */

// ---- cache em memória (sem jest.fn: resetAllMocks não derruba)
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
jest.mock("../../../../models/Message", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../TicketServices/ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../TicketServices/UpdateTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../TicketServices/FindOrCreateATicketTrakingService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../WbotServices/SendWhatsAppMessage", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../CompanyService/VerifyCurrentSchedule", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../WhatsappService/ShowWhatsAppService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../QueueIntegrationServices/ShowQueueIntegrationService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../integrations", () => ({ runIntegration: jest.fn(async () => false) }));
jest.mock("../rating", () => ({ handleRatingReply: jest.fn(async () => false), isRatingPending: jest.fn(() => false) }));

// ---- estado dos fakes
let ticket: any;
let tracking: any;
let scheduleType: string | null;
let sent: string[];
let updates: any[];
let sendFailures: number;
let chatbotFailures: number;
let queueLookupFailures: number;

// tabela de opções: fila 2 = Suporte (raiz 1 Financeiro, 2 Técnico; filhos de 1: 1 Boleto, 2 Segunda via)
const OPTIONS = [
  { id: 21, queueId: 2, parentId: null, option: "1", title: "Financeiro", message: "Financeiro: escolha" },
  { id: 22, queueId: 2, parentId: null, option: "2", title: "Técnico", message: "Técnico: descreva" },
  { id: 23, queueId: 2, parentId: 21, option: "1", title: "Boleto", message: "Boleto: enviaremos" },
  { id: 24, queueId: 2, parentId: 21, option: "2", title: "Segunda via", message: "Segunda via: CPF" }
];
const matches = (row: any, where: Record<string, unknown> = {}) =>
  Object.entries(where).every(([k, v]) => row[k] === v);

const newTicket = () => {
  const t: any = {
    id: 7,
    companyId: 4,
    whatsappId: 12,
    queueId: null,
    queueOptionId: null,
    chatbot: false,
    userId: null,
    useIntegration: false,
    integrationId: null,
    amountUsedBotQueues: 0,
    status: "open",
    isGroup: false,
    contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false }
  };
  t.update = async (d: Record<string, unknown>) => Object.assign(t, d);
  return t;
};

const WA = () => ({
  id: 12,
  companyId: 4,
  greetingMessage: "Bem-vindo",
  maxUseBotQueues: 0,
  timeUseBotQueues: "0",
  integrationId: null,
  outOfHoursMessage: null,
  queues: [
    { id: 1, name: "Vendas", greetingMessage: "Olá Vendas", options: [], integrationId: null, orderQueue: 1 },
    { id: 2, name: "Suporte", greetingMessage: "Olá Suporte", options: [{ id: 21 }], integrationId: null, orderQueue: 2 }
  ]
});

const idle = <T>(v: T) => async () => v;

beforeEach(() => {
  jest.resetAllMocks();
  mockStore.clear();
  ticket = newTicket();
  tracking = {
    chatbotAt: null,
    update: async (d: Record<string, unknown>) => {
      if (d.chatbotAt instanceof Date && chatbotFailures > 0) {
        chatbotFailures -= 1;
        throw new Error("banco caiu ao marcar chatbotAt");
      }
      Object.assign(tracking, d);
    }
  };
  scheduleType = null;
  sent = [];
  updates = [];
  sendFailures = 0;
  chatbotFailures = 0;
  queueLookupFailures = 0;

  (ShowTicketService as unknown as jest.Mock).mockImplementation(async () => ticket);
  (UpdateTicketService as unknown as jest.Mock).mockImplementation(async ({ ticketData }: any) => {
    updates.push(ticketData);
    if ("queueId" in ticketData) ticket.queueId = ticketData.queueId;
    if ("chatbot" in ticketData) ticket.chatbot = ticketData.chatbot;
    if ("status" in ticketData) ticket.status = ticketData.status;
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
  (ShowWhatsAppService as unknown as jest.Mock).mockImplementation(async () => WA());
  (VerifyCurrentSchedule as unknown as jest.Mock).mockImplementation(idle(null));
  (ShowQueueIntegrationService as unknown as jest.Mock).mockImplementation(idle({ id: 1, type: "n8n" }));
  (Message.findOne as unknown as jest.Mock).mockImplementation(idle(null));
  (Setting.findOne as unknown as jest.Mock).mockImplementation(async ({ where }: any) =>
    where.key === "scheduleType" && scheduleType ? { value: scheduleType } : null
  );
  (Queue.findByPk as unknown as jest.Mock).mockImplementation(async (id: number) => {
    if (id === 1) return { id: 1, outOfHoursMessage: null, schedules: [] };
    if (id === 2) {
      if (queueLookupFailures > 0) {
        queueLookupFailures -= 1;
        throw new Error("banco caiu ao ler a fila");
      }
      return { id: 2, greetingMessage: "Como ajudar", outOfHoursMessage: null, schedules: [], options: OPTIONS.filter(o => o.queueId === 2 && o.parentId === null) };
    }
    if (id === 3) {
      // fila 3: sempre fora do expediente (03:00-03:01 em todos os dias)
      const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
      return { id: 3, outOfHoursMessage: "Fechado agora", schedules: days.map(d => ({ weekdayEn: d, startTime: "03:00", endTime: "03:01" })) };
    }
    return null;
  });
  (QueueOption.findByPk as unknown as jest.Mock).mockImplementation(async (id: number) => OPTIONS.find(o => o.id === id) ?? null);
  (QueueOption.findAll as unknown as jest.Mock).mockImplementation(async ({ where }: any) => OPTIONS.filter(o => matches(o, where)));
  (QueueOption.findOne as unknown as jest.Mock).mockImplementation(async ({ where }: any) => OPTIONS.find(o => matches(o, where)) ?? null);
  (QueueOption.count as unknown as jest.Mock).mockImplementation(async ({ where }: any) => OPTIONS.filter(o => matches(o, where)).length);
  (isRatingPending as unknown as jest.Mock).mockReturnValue(false);
});

const run = (body: string, id: string, fromMe = false) =>
  processInboundAutomation({
    companyId: 4,
    whatsappId: 12,
    ticketId: 7,
    msg: { id, body, fromMe, isGroup: false, chatId: "5511999990000@c.us" } as any
  });

describe("'#' do atendente e do cliente", () => {
  it("'#' do atendente: reseta a fila e não reaplica no retry (mesmo id)", async () => {
    ticket.queueId = 2;
    ticket.chatbot = true;
    expect(await run("#", "FM-A", true)).toEqual({ status: "reset" });
    expect(ticket.queueId).toBeNull();
    expect(ticket.chatbot).toBe(false);
    expect(sent).toEqual([]);
    ticket.queueId = 2; // mudou depois; o retry com o mesmo id não zera de novo
    await run("#", "FM-A", true);
    expect(ticket.queueId).toBe(2);
  });

  it("'#' do cliente: reseta e reenvia o menu de filas (e o retry não envia outro)", async () => {
    ticket.queueId = 2;
    ticket.chatbot = true;
    ticket.queueOptionId = 21;
    await run("#", "CL-1");
    expect(ticket.queueId).toBeNull();
    expect(sent).toEqual([queueMenuText("Bem-vindo", ["Vendas", "Suporte"])]);
    await run("#", "CL-1"); // retry
    expect(sent).toHaveLength(1);
  });
});

describe("retry depois da escolha de fila (falha no envio)", () => {
  it("falha no cardápio depois da escolha: o retry envia só o que faltou e NÃO avança o chatbot", async () => {
    // a escolha "2" grava a fila (queue_choice) e o cardápio do chatbot falha ao enviar
    sendFailures = 1;
    await expect(run("2", "E-1")).rejects.toThrow("ERR_SENDING_WAPP_MSG");

    expect(ticket.queueId).toBe(2);
    expect(ticket.chatbot).toBe(true);
    expect(ticket.queueOptionId).toBeNull();
    expect(sent).toEqual([]);

    // retry (mesmo id): a mensagem "2" NÃO pode ser lida como opção "2" (Técnico)
    const r = await run("2", "E-1");
    expect(r).toEqual({ status: "chatbot" });
    expect(ticket.queueOptionId).toBeNull();
    expect(updates).toHaveLength(1); // a escolha de fila foi aplicada uma única vez
    expect(sent).toHaveLength(1);
    expect(sent[0]).toBe(chatbotMenuText("Como ajudar", OPTIONS.filter(o => o.queueId === 2 && o.parentId === null), { isRoot: true }));
    expect(sent[0]).not.toContain("Boleto");
    expect(sent[0]).not.toContain("Técnico: descreva");
  });

  it("falha de banco ANTES da decisão do chatbot (depois da escolha de fila): o retry NÃO avança o chatbot", async () => {
    // sem marcador de chatbot_choice: quem protege a mensagem é o marcador da escolha de fila
    queueLookupFailures = 1;
    await expect(run("2", "E-5")).rejects.toThrow("banco caiu ao ler a fila");
    expect(ticket.queueId).toBe(2);
    expect(ticket.queueOptionId).toBeNull();
    expect(sent).toEqual([]);

    expect(await run("2", "E-5")).toEqual({ status: "chatbot" });
    expect(ticket.queueOptionId).toBeNull();
    expect(updates).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("*[ 2 ]* - Técnico");
    expect(sent[0]).not.toContain("Técnico: descreva");
  });

  it("sem falha, a mesma escolha ('2') vira o menu da raiz e não avança para Técnico", async () => {
    expect(await run("2", "E-2")).toEqual({ status: "chatbot" });
    expect(ticket.queueOptionId).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("*[ 2 ]* - Técnico");
  });

  it("escolha seguida de navegação em outra mensagem: a opção '1' vale só na mensagem seguinte", async () => {
    await run("2", "E-3");
    expect(await run("1", "E-4")).toEqual({ status: "chatbot" });
    expect(ticket.queueOptionId).toBe(21);
    expect(sent[sent.length - 1]).toContain("Financeiro: escolha");
  });
});

describe("retry depois do menu (falha depois do envio)", () => {
  it("menu de opções inválidas enviado, depois falha ao marcar chatbotAt: o retry NÃO reenvia o menu", async () => {
    chatbotFailures = 1;
    await expect(run("xyz", "M-1")).rejects.toThrow("banco caiu");
    expect(sent).toEqual([queueMenuText("Bem-vindo", ["Vendas", "Suporte"])]);

    expect(await run("xyz", "M-1")).toEqual({ status: "none" });
    expect(sent).toHaveLength(1);
  });
});

describe("retry do aviso de expediente", () => {
  it("falha no envio do aviso libera a janela: o retry envia (1 vez) e não repete depois", async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 18, 12, 0, 0));
    try {
      ticket.queueId = 3;
      scheduleType = "queue";
      sendFailures = 1;
      await expect(run("oi", "O-1")).rejects.toThrow("ERR_SENDING_WAPP_MSG");
      expect(sent).toEqual([]);

      expect(await run("oi", "O-1")).toEqual({ status: "out_of_hours" });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toBe("Fechado agora");

      expect(await run("oi", "O-1")).toEqual({ status: "out_of_hours"});
      expect(sent).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("retry depois da escolha de fila: saudação e integração da fila que faltaram", () => {
  // fila 1 SEM opções, com saudação e integração N8N (id 9); a fila 2 (com opções) ganha integração só para o teste de regressão
  const waFilaSemOpcoes = (integrationQ2: number | null = null) => ({
    ...WA(),
    queues: [
      { id: 1, name: "Vendas", greetingMessage: "Olá Vendas", options: [], integrationId: 9, orderQueue: 1 },
      { id: 2, name: "Suporte", greetingMessage: "Olá Suporte", options: [{ id: 21 }], integrationId: integrationQ2, orderQueue: 2 }
    ]
  });

  it("fila sem opções: falha no envio da saudação → retry envia a saudação 1x e chama a integração 1x", async () => {
    (ShowWhatsAppService as unknown as jest.Mock).mockImplementation(async () => waFilaSemOpcoes());
    sendFailures = 1; // a saudação da fila falha (transitório)
    await expect(run("1", "F-1")).rejects.toThrow("ERR_SENDING_WAPP_MSG");

    expect(ticket.queueId).toBe(1);
    expect(ticket.useIntegration).toBe(true);
    expect((runIntegration as unknown as jest.Mock).mock.calls.length).toBe(1);
    expect(sent).toEqual([]);

    // retry (mesmo id): NÃO repete a integração (POST), envia a saudação que faltou
    expect(await run("1", "F-1")).toEqual({ status: "none" });
    expect((runIntegration as unknown as jest.Mock).mock.calls.length).toBe(1);
    expect(sent).toEqual([`‎Olá Vendas`]);
    expect(ticket.queueOptionId).toBeNull();
    expect(ticket.chatbot).toBe(false);
  });

  it("regressão: fila COM opções: falha no cardápio → retry não chama integração e envia o menu 1x", async () => {
    (ShowWhatsAppService as unknown as jest.Mock).mockImplementation(async () => waFilaSemOpcoes(9));
    sendFailures = 1;
    await expect(run("2", "F-2")).rejects.toThrow("ERR_SENDING_WAPP_MSG");
    expect((runIntegration as unknown as jest.Mock).mock.calls.length).toBe(0);

    expect(await run("2", "F-2")).toEqual({ status: "chatbot" });
    expect((runIntegration as unknown as jest.Mock).mock.calls.length).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("*[ 2 ]* - Técnico");
    expect(ticket.queueOptionId).toBeNull();
  });

  it("sem falha: fila sem opções envia a saudação e chama a integração 1x (sem retry)", async () => {
    (ShowWhatsAppService as unknown as jest.Mock).mockImplementation(async () => waFilaSemOpcoes());
    expect(await run("1", "F-3")).toEqual({ status: "none" });
    expect((runIntegration as unknown as jest.Mock).mock.calls.length).toBe(1);
    expect(sent).toEqual([`‎Olá Vendas`]);
  });
});

describe("marcadores por etapa (runStep)", () => {
  it("executa a etapa uma vez e devolve o valor gravado nas seguintes", async () => {
    const steps = createStepStore(12, "R-1");
    const work = jest.fn(async () => "valor");
    expect(await runStep(steps, "etapa", work)).toBe("valor");
    expect(await runStep(steps, "etapa", work)).toBe("valor");
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("falha dentro da etapa não grava o marcador (ela refaz no retry)", async () => {
    const steps = createStepStore(12, "R-2");
    await expect(runStep(steps, "etapa", async () => { throw new Error("x"); })).rejects.toThrow("x");
    expect(await steps.done("etapa")).toBeNull();
  });
});
