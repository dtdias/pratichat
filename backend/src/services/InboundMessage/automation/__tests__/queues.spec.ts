import moment from "moment";
jest.mock("../../../../utils/logger", () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() } }));
import Message from "../../../../models/Message";
import Queue from "../../../../models/Queue";
import QueueOption from "../../../../models/QueueOption";
import Setting from "../../../../models/Setting";
import SendWhatsAppMessage from "../../../WbotServices/SendWhatsAppMessage";
import ShowTicketService from "../../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../../TicketServices/UpdateTicketService";
import FindOrCreateATicketTrakingService from "../../../TicketServices/FindOrCreateATicketTrakingService";
import ShowWhatsAppService from "../../../WhatsappService/ShowWhatsAppService";
import { chatbotMenuText, LRM, queueMenuText } from "../menus";
import { handleChatbot, sendConnectionGreeting, verifyQueue } from "../queues";
import { createStepStore } from "../steps";

jest.mock("../../../../models/Message", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../../models/Queue", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../../models/QueueOption", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(), findAll: jest.fn(), findOne: jest.fn(), count: jest.fn() }
}));
jest.mock("../../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../TicketServices/ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../TicketServices/UpdateTicketService", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));
jest.mock("../../../TicketServices/FindOrCreateATicketTrakingService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../WbotServices/SendWhatsAppMessage", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));
jest.mock("../../../CompanyService/VerifyCurrentSchedule", () => ({ __esModule: true, default: jest.fn(async () => null) }));
jest.mock("../../../WhatsappService/ShowWhatsAppService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../QueueIntegrationServices/ShowQueueIntegrationService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../integrations", () => ({ runIntegration: jest.fn(async () => false) }));
// cache em memória (sem jest.fn: resetAllMocks não derruba estas implementações)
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

const mWA = ShowWhatsAppService as unknown as jest.Mock;
const mTicket = ShowTicketService as unknown as jest.Mock;
const mUpdate = UpdateTicketService as unknown as jest.Mock;
const mTracking = FindOrCreateATicketTrakingService as unknown as jest.Mock;
const send = SendWhatsAppMessage as unknown as jest.Mock;
const qFind = Queue.findByPk as unknown as jest.Mock;
const oFindByPk = QueueOption.findByPk as unknown as jest.Mock;
const oFindAll = QueueOption.findAll as unknown as jest.Mock;
const oFindOne = QueueOption.findOne as unknown as jest.Mock;
const oCount = QueueOption.count as unknown as jest.Mock;
const settingFind = Setting.findOne as unknown as jest.Mock;
const msgFind = Message.findOne as unknown as jest.Mock;

const q1 = { id: 1, name: "Vendas", greetingMessage: "Olá Vendas", options: [], integrationId: null };
const q2 = { id: 2, name: "Suporte", greetingMessage: "Olá Suporte", options: [{ id: 9 }], integrationId: null };

let ticket: any;
const makeTicket = (over: Record<string, unknown> = {}) => {
  const t: any = {
    id: 7,
    companyId: 4,
    whatsappId: 12,
    queueId: null,
    queueOptionId: null,
    chatbot: false,
    userId: null,
    amountUsedBotQueues: 0,
    status: "open",
    contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false },
    ...over
  };
  t.update = jest.fn(async (data: Record<string, unknown>) => Object.assign(t, data));
  return t;
};

const ctx = (body: string, extra: Record<string, unknown> = {}) => ({
  companyId: 4,
  whatsapp: { id: 12, companyId: 4 } as any,
  ticketId: 7,
  msg: { id: "M1", body, fromMe: false, isGroup: false, chatId: "5511999990000@c.us", ...extra } as any,
  steps: createStepStore(12, "M1")
});

const waWith = (queues: any[], over: Record<string, unknown> = {}) => ({
  id: 12,
  greetingMessage: "Bem-vindo",
  queues,
  maxUseBotQueues: 0,
  timeUseBotQueues: "0",
  ...over
});

beforeEach(() => {
  // resetAllMocks (não clearAllMocks): zera também os mockResolvedValueOnce pendentes entre testes
  jest.resetAllMocks();
  ticket = makeTicket();
  mTicket.mockImplementation(async () => ticket);
  mUpdate.mockResolvedValue({});
  send.mockResolvedValue({});
  settingFind.mockResolvedValue(null);
  mTracking.mockResolvedValue({ ticketId: 7, companyId: 4, chatbotAt: null, update: jest.fn(async () => ({})) });
  mockStore.clear();
});

const sentBodies = () => send.mock.calls.map(c => c[0].body as string);

describe("verifyQueue (menu de filas, modo texto)", () => {
  it("uma fila: saudação da conexão só com o setting ligado, depois entra na fila", async () => {
    mWA.mockResolvedValue(waWith([q1]));
    settingFind.mockResolvedValue({ value: "enabled" });
    await verifyQueue(ctx("oi"));
    expect(sentBodies()).toEqual(["Bem-vindo"]);
    expect(mUpdate).toHaveBeenCalledWith(expect.objectContaining({ ticketData: { queueId: 1, chatbot: false, status: "pending" } }));
  });

  it("uma fila sem o setting: não envia saudação, só entra na fila", async () => {
    mWA.mockResolvedValue(waWith([q1]));
    await verifyQueue(ctx("oi"));
    expect(send).not.toHaveBeenCalled();
    expect(mUpdate).toHaveBeenCalledTimes(1);
  });

  it("escolha válida ('1'): entra na fila e envia a saudação da fila", async () => {
    mWA.mockResolvedValue(waWith([q1, q2]));
    qFind.mockResolvedValue({ outOfHoursMessage: null, schedules: [] });
    await verifyQueue(ctx("1"));
    expect(mUpdate).toHaveBeenCalledWith(expect.objectContaining({ ticketData: { queueId: 1, chatbot: false } }));
    expect(sentBodies()).toEqual([`${LRM}Olá Vendas`]);
  });

  it("escolha de fila com opções: entra com chatbot ativo e não envia saudação (o chatbot manda o menu)", async () => {
    mWA.mockResolvedValue(waWith([q1, q2]));
    await verifyQueue(ctx("2"));
    expect(mUpdate).toHaveBeenCalledWith(expect.objectContaining({ ticketData: { queueId: 2, chatbot: true } }));
    expect(send).not.toHaveBeenCalled();
  });

  it("opção inválida: reenvia o menu de filas (sem '#')", async () => {
    mWA.mockResolvedValue(waWith([q1, q2]));
    await verifyQueue(ctx("xyz"));
    expect(sentBodies()).toEqual([queueMenuText("Bem-vindo", ["Vendas", "Suporte"])]);
  });

  it("opção '0' (fora da faixa): trata como inválida e reenvia o menu", async () => {
    mWA.mockResolvedValue(waWith([q1, q2]));
    await verifyQueue(ctx("0"));
    expect(sentBodies()[0]).toBe(queueMenuText("Bem-vindo", ["Vendas", "Suporte"]));
  });

  it("limite de uso do bot atingido: não reenvia o menu", async () => {
    mWA.mockResolvedValue(waWith([q1, q2], { maxUseBotQueues: 3 }));
    ticket = makeTicket({ amountUsedBotQueues: 3 });
    await verifyQueue(ctx("xyz"));
    expect(send).not.toHaveBeenCalled();
  });

  it("janela de desativação do bot (chatbotAt + N minutos) ainda vale: não reenvia", async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 18, 12, 0, 0));
    try {
      mWA.mockResolvedValue(waWith([q1, q2], { timeUseBotQueues: "30" }));
      ticket = makeTicket({ amountUsedBotQueues: 2 });
      mTracking.mockResolvedValue({ chatbotAt: new Date(2026, 11, 18, 11, 50), update: jest.fn() });
      await verifyQueue(ctx("xyz"));
      expect(send).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("janela vencida: volta a reenviar o menu", async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 18, 12, 0, 0));
    try {
      mWA.mockResolvedValue(waWith([q1, q2], { timeUseBotQueues: "30" }));
      ticket = makeTicket({ amountUsedBotQueues: 2 });
      mTracking.mockResolvedValue({ chatbotAt: new Date(2026, 11, 18, 9, 0), update: jest.fn(async () => ({})) });
      await verifyQueue(ctx("xyz"));
      expect(sentBodies()).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("fila escolhida fora do expediente: envia a mensagem de fora do horário e não entra na fila", async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 18, 12, 0, 0));
    try {
      const weekday = moment().format("dddd").toLowerCase();
      mWA.mockResolvedValue(waWith([q1, q2]));
      qFind.mockResolvedValue({
        outOfHoursMessage: "Fechado agora",
        schedules: [{ weekdayEn: weekday, startTime: "08:00", endTime: "11:00" }]
      });
      await verifyQueue(ctx("1"));
      expect(sentBodies()[0]).toContain("Fechado agora");
      expect(sentBodies()[0]).toContain("Voltar ao Menu Principal");
      expect(mUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ ticketData: { queueId: null, chatbot: false } }));
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("handleChatbot (chatbot de opções, modo texto)", () => {
  const rootQueue = {
    id: 2,
    greetingMessage: "Como ajudar",
    options: [{ id: 21, option: "1", title: "Financeiro" }]
  };
  const child = { id: 21, message: "Financeiro: escolha", parentId: null };

  it("raiz: escolher '1' abre o nível filho com o rodapé de navegação", async () => {
    ticket = makeTicket({ queueId: 2 });
    qFind.mockResolvedValue(rootQueue);
    oFindByPk.mockResolvedValueOnce(child); // opção atual ao montar o menu
    oFindAll.mockResolvedValueOnce([{ option: "1", title: "Boleto" }]);
    await handleChatbot(ctx("1"), false);
    expect(ticket.queueOptionId).toBe(21);
    const body = sentBodies()[0];
    expect(body).toContain("Financeiro: escolha");
    expect(body).toContain("*[ 1 ]* - Boleto");
    expect(body).toContain("*[ 0 ]* - Menu anterior");
    expect(body).toContain("*[ # ]* - Menu inicial");
  });

  it("'0' volta ao nível raiz (opção sem pai)", async () => {
    ticket = makeTicket({ queueId: 2, queueOptionId: 21 });
    qFind.mockResolvedValue(rootQueue);
    oFindByPk.mockResolvedValueOnce({ id: 21, parentId: null }).mockResolvedValueOnce(null);
    oFindAll.mockResolvedValueOnce([{ option: "1", title: "Financeiro" }]);
    await handleChatbot(ctx("0"), false);
    expect(ticket.queueOptionId).toBeNull();
    const body = sentBodies()[0];
    expect(body).toContain("Como ajudar");
    expect(body).not.toContain("Menu anterior");
  });

  it("opção inválida no nível filho: não muda e reenvia o menu atual", async () => {
    ticket = makeTicket({ queueId: 2, queueOptionId: 21 });
    qFind.mockResolvedValue(rootQueue);
    oCount.mockResolvedValue(2);
    oFindOne.mockResolvedValue(null);
    oFindByPk.mockResolvedValueOnce(child);
    oFindAll.mockResolvedValueOnce([{ option: "1", title: "Boleto" }]);
    await handleChatbot(ctx("9"), false);
    expect(ticket.update).not.toHaveBeenCalledWith(expect.objectContaining({ queueOptionId: expect.anything() }));
    expect(sentBodies()[0]).toContain("Financeiro: escolha");
  });

  it("dontReadFirst: a mensagem que escolheu a fila não vira opção; envia o menu raiz", async () => {
    ticket = makeTicket({ queueId: 2 });
    qFind.mockResolvedValue(rootQueue);
    oFindAll.mockResolvedValueOnce([{ option: "1", title: "Financeiro" }]);
    await handleChatbot(ctx("1"), true);
    expect(ticket.update).not.toHaveBeenCalled();
    expect(sentBodies()[0]).toBe(chatbotMenuText("Como ajudar", [{ option: "1", title: "Financeiro" }], { isRoot: true }));
  });

  it("sem fila no ticket: não faz nada", async () => {
    ticket = makeTicket({ queueId: null });
    await handleChatbot(ctx("1"), false);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("saudação da conexão (só sem filas)", () => {
  it("não repete se a última mensagem enviada já tem a saudação", async () => {
    msgFind.mockResolvedValue({ body: "Bem-vindo ao atendimento" });
    expect(await sendConnectionGreeting({ ...ctx("oi"), whatsapp: { id: 12, companyId: 4, greetingMessage: "Bem-vindo" } as any })).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("envia a saudação quando não há a última mensagem com ela", async () => {
    msgFind.mockResolvedValue(null);
    expect(await sendConnectionGreeting({ ...ctx("oi"), whatsapp: { id: 12, companyId: 4, greetingMessage: "Bem-vindo" } as any })).toBe(true);
    expect(sentBodies()).toEqual(["Bem-vindo"]);
  });

  it("compara com o texto FORMATADO: 'Olá {{name}}' não repete se a última enviada é 'Olá Ana'", async () => {
    msgFind.mockResolvedValue({ body: "Olá Ana" });
    expect(await sendConnectionGreeting({ ...ctx("oi"), whatsapp: { id: 12, companyId: 4, greetingMessage: "Olá {{name}}" } as any })).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("primeira saudação: envia o texto do cadastro (o envio formata) e grava o marcador", async () => {
    msgFind.mockResolvedValue(null);
    const c = { ...ctx("oi"), whatsapp: { id: 12, companyId: 4, greetingMessage: "Olá {{name}}" } as any };
    expect(await sendConnectionGreeting(c)).toBe(true);
    expect(sentBodies()).toEqual(["Olá {{name}}"]);
    expect(await sendConnectionGreeting(c)).toBe(true); // mesma etapa: marcador, não reenvia
    expect(sentBodies()).toHaveLength(1);
  });

  it("sem saudação configurada: não envia", async () => {
    expect(await sendConnectionGreeting({ ...ctx("oi"), whatsapp: { id: 12, companyId: 4, greetingMessage: "" } as any })).toBe(false);
  });
});
