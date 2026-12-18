import Message from "../../../models/Message";
import Setting from "../../../models/Setting";
import Ticket from "../../../models/Ticket";
import Contact from "../../../models/Contact";
import { cacheLayer } from "../../../libs/cache";
import CreateOrUpdateContactService from "../../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../../TicketServices/FindOrCreateTicketService";
import CreateMessageService from "../../MessageServices/CreateMessageService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import { processInboundAutomation } from "../automation";
import { WhatsAppGateway } from "../../WhatsAppGateway";
import { closeTicketOnCampaignMarker, confirmCampaignReply } from "../../CampaignService/campaignReply";
import { handleInboundCall, processInboundMessage } from "../InboundMessageService";
import { InboundMessage } from "../types";

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../libs/socket", () => ({
  getIO: () => ({ to: () => ({ emit: jest.fn(), to: () => ({ emit: jest.fn() }) }) })
}));
jest.mock("../../../libs/cache", () => ({
  cacheLayer: { get: jest.fn(), set: jest.fn() }
}));
jest.mock("../../../helpers/Mustache", () => ({ __esModule: true, default: (body: string) => body }));
jest.mock("../../../models/Message", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findOne: jest.fn(), findByPk: jest.fn() } }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/FindOrCreateTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../MessageServices/CreateMessageService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../automation", () => ({ processInboundAutomation: jest.fn() }));
jest.mock("../../WhatsAppGateway", () => {
  class WhatsAppGatewayError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    WhatsAppGateway: { getGroup: jest.fn(), rejectCall: jest.fn(), sendText: jest.fn() },
    WhatsAppGatewayError
  };
});
jest.mock("../../CampaignService/campaignReply", () => ({
  confirmCampaignReply: jest.fn(),
  closeTicketOnCampaignMarker: jest.fn()
}));

const m = (fn: unknown) => fn as jest.Mock;
const whatsapp = { id: 12, companyId: 4, complationMessage: "" } as any;
const contact = { id: 5, number: "5511999990000", name: "Ana" } as any;
const inbound = (over: Partial<InboundMessage> = {}): InboundMessage => ({
  id: "MSG-IDEM",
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
  ack: 1,
  raw: { id: "MSG-IDEM" },
  ...over
});

// Store em memória: simula o Redis entre as tentativas (cache de não lidas e marcadores)
let store: Map<string, string>;
// Estado da mensagem no "banco": criada ou não
let messageCreated: boolean;

const ticket = { id: 77, status: "open", contactId: 5, update: jest.fn(async () => undefined) } as any;

beforeEach(() => {
  jest.clearAllMocks();
  store = new Map();
  messageCreated = false;
  m(cacheLayer.get).mockImplementation(async (k: string) => (store.has(k) ? store.get(k) : null));
  m(cacheLayer.set).mockImplementation(async (k: string, v: string) => {
    store.set(k, v);
  });
  m(Message.findOne).mockReset().mockImplementation(async (opts: any) => {
    if (opts?.where?.id) {
      return messageCreated ? { id: opts.where.id, ticketId: 77, contactId: 5 } : null;
    }
    return null; // último contato / citação
  });
  m(Setting.findOne).mockReset().mockResolvedValue(null);
  m(Ticket.findByPk).mockReset().mockResolvedValue(ticket);
  // retry: o ticket é carregado com contato e conexão (ShowTicketService), como no FindOrCreate
  m(ShowTicketService).mockReset().mockResolvedValue(ticket);
  m(CreateOrUpdateContactService).mockReset().mockResolvedValue(contact);
  m(FindOrCreateTicketService).mockReset().mockResolvedValue(ticket);
  m(CreateMessageService).mockReset().mockImplementation(async () => {
    messageCreated = true;
    return {};
  });
  m(confirmCampaignReply).mockReset().mockResolvedValue(undefined);
  m(processInboundAutomation).mockReset().mockResolvedValue(undefined);
  ticket.update.mockClear();
});

const unreadWrites = () => m(cacheLayer.set).mock.calls.filter(c => c[0] === "contacts:5:unreads");

describe("idempotência: retry com a mensagem já criada", () => {
  it("falha no efeito de campanha depois da criação: o retry não reconta as não lidas e completa os efeitos", async () => {
    m(confirmCampaignReply).mockRejectedValueOnce(new Error("Redis timeout"));

    await expect(processInboundMessage(whatsapp, inbound())).rejects.toThrow("Redis timeout");

    // 1ª tentativa: mensagem criada e não lidas = 1; campanha falhou; automação não rodou
    expect(CreateMessageService).toHaveBeenCalledTimes(1);
    expect(store.get("contacts:5:unreads")).toBe("1");
    expect(processInboundAutomation).not.toHaveBeenCalled();

    // 2ª tentativa (retry): mensagem já existe; completa campanha e automação; não cria de novo
    const r = await processInboundMessage(whatsapp, inbound());

    expect(r.status).toBe("processed");
    expect(ShowTicketService).toHaveBeenCalledWith(77, 4);
    expect(CreateMessageService).toHaveBeenCalledTimes(1);
    expect(unreadWrites()).toHaveLength(1);
    expect(store.get("contacts:5:unreads")).toBe("1");
    expect(confirmCampaignReply).toHaveBeenCalledTimes(2);
    expect(processInboundAutomation).toHaveBeenCalledTimes(1);
  });

  it("falha antes da criação: o retry conta a não lida exatamente uma vez", async () => {
    m(CreateMessageService).mockRejectedValueOnce(new Error("banco fora"));

    await expect(processInboundMessage(whatsapp, inbound())).rejects.toThrow("banco fora");
    // nada foi criado nem contado
    expect(store.get("contacts:5:unreads")).toBeUndefined();
    expect(unreadWrites()).toHaveLength(0);

    const r = await processInboundMessage(whatsapp, inbound());
    expect(r.status).toBe("processed");
    expect(unreadWrites()).toHaveLength(1);
    expect(store.get("contacts:5:unreads")).toBe("1");
  });

  it("mensagem já concluída (todos os efeitos marcados): nova entrega não repete efeito nem conta de novo", async () => {
    await processInboundMessage(whatsapp, inbound());
    const before = { campaign: m(confirmCampaignReply).mock.calls.length, automation: m(processInboundAutomation).mock.calls.length, unread: unreadWrites().length };

    const r = await processInboundMessage(whatsapp, inbound());

    expect(r).toMatchObject({ status: "skipped", reason: "duplicate" });
    expect(m(confirmCampaignReply).mock.calls.length).toBe(before.campaign);
    expect(m(processInboundAutomation).mock.calls.length).toBe(before.automation);
    expect(unreadWrites().length).toBe(before.unread);
    expect(store.get("contacts:5:unreads")).toBe("1");
  });

  it("fromMe com a mensagem já criada (retry): completa fromMe e não zera as não lidas de quem recebeu", async () => {
    m(confirmCampaignReply).mockReset();
    await processInboundMessage(whatsapp, inbound({ fromMe: true, chatId: "5511999990000@c.us", body: "ok" }));
    expect(store.get("contacts:5:unreads")).toBe("0");
    expect(ticket.update).toHaveBeenCalledWith({ fromMe: true });
    // o pipeline delega a automação também para fromMe (o orquestrador só reage a "#" do atendente)
    expect((processInboundAutomation as unknown as jest.Mock).mock.calls.filter(c => !c[0].msg.fromMe)).toHaveLength(0);
  });
});

describe("idempotência: chamadas (call.received) duplicadas", () => {
  it("chamada cuja Message já existe é ignorada sem reenviar aviso nem rejeitar de novo", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "disabled" });
    m(Message.findOne).mockResolvedValueOnce({ id: "CALL-DUP" });

    const r = await handleInboundCall(whatsapp, { id: "CALL-DUP", from: "5511999990000@c.us", isVideo: false, isGroup: false, timestamp: 1, raw: {} });

    expect(r).toEqual({ status: "skipped", reason: "duplicate", messageId: "CALL-DUP" });
    expect(WhatsAppGateway.rejectCall).not.toHaveBeenCalled();
    expect(WhatsAppGateway.sendText).not.toHaveBeenCalled();
  });
});

describe("eco de mensagem enviada pelo próprio sistema (ramo existente)", () => {
  it("fromMe + marcador de campanha: fecha o ticket, zera as não lidas e não cria de novo nem saúda", async () => {
    // a mensagem já foi gravada pelo caminho de envio (processWahaMessage)
    messageCreated = true;
    const echo = inbound({ id: "MSG-ECHO", fromMe: true, body: "‌mensagem de campanha", chatId: "5511999990000@c.us" });

    const r = await processInboundMessage(whatsapp, echo);

    expect(r).toMatchObject({ status: "processed", messageId: "MSG-ECHO" });
    expect(CreateMessageService).not.toHaveBeenCalled();
    expect(closeTicketOnCampaignMarker).toHaveBeenCalledWith("MSG-ECHO", "‌mensagem de campanha", 4);
    expect(ticket.update).toHaveBeenCalledWith({ fromMe: true });
    expect(store.get("contacts:5:unreads")).toBe("0");
    expect((processInboundAutomation as unknown as jest.Mock).mock.calls.filter(c => !c[0].msg.fromMe)).toHaveLength(0);
    expect(confirmCampaignReply).not.toHaveBeenCalled();
  });

  it("a segunda entrega do mesmo eco não repete o fechamento", async () => {
    messageCreated = true;
    const echo = inbound({ id: "MSG-ECHO2", fromMe: true, body: "‌mensagem", chatId: "5511999990000@c.us" });
    await processInboundMessage(whatsapp, echo);
    const before = m(closeTicketOnCampaignMarker).mock.calls.length;

    const r = await processInboundMessage(whatsapp, echo);

    expect(r).toMatchObject({ status: "skipped", reason: "duplicate" });
    expect(m(closeTicketOnCampaignMarker).mock.calls.length).toBe(before);
  });
});

describe("mídia órfã: descarte quando a criação falha", () => {
  it("criação falhou depois do download: discardMedia recebe o nome e o erro é relançado", async () => {
    m(CreateMessageService).mockRejectedValueOnce(Object.assign(new Error("connection terminated"), { name: "SequelizeConnectionError" }));
    const discardMedia = jest.fn();
    const withMedia = inbound({ id: "MSG-MEDIA", hasMedia: true, mediaType: "image", media: { url: "http://x/a.png", mimetype: "image/png" } });

    await expect(
      processInboundMessage(whatsapp, withMedia, {
        saveMedia: async () => ({ fileName: "waha-12-MSG-MEDIA.png", downloaded: true }),
        discardMedia
      })
    ).rejects.toThrow("connection terminated");

    expect(discardMedia).toHaveBeenCalledWith("waha-12-MSG-MEDIA.png");
    expect(store.get("contacts:5:unreads")).toBeUndefined();
  });

  it("arquivo reaproveitado de tentativa anterior (downloaded=false) NÃO é descartado", async () => {
    m(CreateMessageService).mockRejectedValueOnce(Object.assign(new Error("connection terminated"), { name: "SequelizeConnectionError" }));
    const discardMedia = jest.fn();
    const withMedia = inbound({ id: "MSG-MEDIA2", hasMedia: true, mediaType: "image", media: { url: "http://x/a.png", mimetype: "image/png" } });

    await expect(
      processInboundMessage(whatsapp, withMedia, {
        saveMedia: async () => ({ fileName: "waha-12-MSG-MEDIA2.png", downloaded: false }),
        discardMedia
      })
    ).rejects.toThrow("connection terminated");

    expect(discardMedia).not.toHaveBeenCalled();
  });
});
