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
import { WhatsAppGateway, WhatsAppGatewayError } from "../../WhatsAppGateway";
import { closeTicketOnCampaignMarker, confirmCampaignReply } from "../../CampaignService/campaignReply";
import { applyInboundEdit, handleInboundCall, processInboundMessage } from "../InboundMessageService";
import { InboundMessage } from "../types";

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
const emit = jest.fn();
jest.mock("../../../libs/socket", () => ({
  getIO: () => ({ to: () => ({ emit, to: () => ({ emit }) }) })
}));
jest.mock("../../../libs/cache", () => ({
  cacheLayer: { get: jest.fn(), set: jest.fn() }
}));
jest.mock("../../../helpers/Mustache", () => ({ __esModule: true, default: (body: string) => body }));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findByPk: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/FindOrCreateTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../MessageServices/CreateMessageService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../automation", () => ({
  processInboundAutomation: jest.fn()
}));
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

const m = <T = any>(fn: unknown) => fn as jest.Mock;
const whatsapp = { id: 12, companyId: 4, complationMessage: "" } as any;
const contact = { id: 5, number: "5511999990000", name: "Ana" } as any;
const ticket = { id: 77, status: "open", update: jest.fn() } as any;

const inbound = (over: Partial<InboundMessage> = {}): InboundMessage => ({
  id: "MSG1",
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
  raw: { id: "MSG1" },
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  m(Message.findOne).mockReset().mockResolvedValue(null);
  m(Setting.findOne).mockReset().mockResolvedValue(null);
  m(Ticket.findOne).mockReset().mockResolvedValue(null);
  m(Contact.findOne).mockReset().mockResolvedValue(null);
  m(CreateOrUpdateContactService).mockReset().mockResolvedValue(contact);
  m(FindOrCreateTicketService).mockReset().mockResolvedValue(ticket);
  m(CreateMessageService).mockReset().mockResolvedValue({});
  m(cacheLayer.get).mockReset().mockResolvedValue(null);
  m(cacheLayer.set).mockReset().mockResolvedValue(undefined);
  m(WhatsAppGateway.getGroup).mockReset();
  m(WhatsAppGateway.rejectCall).mockReset().mockResolvedValue(undefined);
  m(WhatsAppGateway.sendText).mockReset().mockResolvedValue({ id: "S1", raw: {} });
  ticket.update.mockReset().mockResolvedValue(undefined);
});

describe("processInboundMessage: entrada e dedup", () => {
  it("duplicado (mensagem já gravada e efeitos já concluídos) não repete efeitos nem cria ticket", async () => {
    // todos os marcadores inbound:done:* existem => nada a fazer
    m(cacheLayer.get).mockImplementation(async (key: string) => (key.startsWith("inbound:done:") ? "1" : null));
    m(Message.findOne).mockResolvedValueOnce({ id: "MSG1", ticketId: 77, contactId: 5 });
    m(ShowTicketService).mockResolvedValue(ticket);
    const r = await processInboundMessage(whatsapp, inbound());
    expect(r).toEqual({ status: "skipped", reason: "duplicate", messageId: "MSG1", ticketId: 77 });
    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
    expect(confirmCampaignReply).not.toHaveBeenCalled();
    expect(processInboundAutomation).not.toHaveBeenCalled();
  });

  it("status@broadcast é ignorado", async () => {
    const r = await processInboundMessage(whatsapp, inbound({ chatId: "status@broadcast" }));
    expect(r.reason).toBe("status");
  });

  it("mensagem recebida: contato, ticket, mensagem e campanha de resposta", async () => {
    const r = await processInboundMessage(whatsapp, inbound());
    expect(r.status).toBe("processed");
    expect(CreateOrUpdateContactService).toHaveBeenCalledWith(
      expect.objectContaining({ number: "5511999990000", name: "Ana", isGroup: false })
    );
    expect(FindOrCreateTicketService).toHaveBeenCalledWith(contact, 12, 1, 4, undefined, true);
    expect(CreateMessageService).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 4,
        messageData: expect.objectContaining({ id: "MSG1", ticketId: 77, contactId: 5, fromMe: false, read: false })
      })
    );
    expect(confirmCampaignReply).toHaveBeenCalledWith("5511999990000", 4);
    expect(closeTicketOnCampaignMarker).not.toHaveBeenCalled();
  });
});

describe("grupos", () => {
  const groupMsg = inbound({
    chatId: "120363000000000000@g.us",
    isGroup: true,
    participant: "5511999990000@c.us",
    body: "pessoal"
  });

  it("cria contato do grupo com o nome do grupo e ticket de grupo (isGroup=true)", async () => {
    m(WhatsAppGateway.getGroup).mockResolvedValue({ id: "120363000000000000@g.us", subject: "Equipe Vendas" });
    const groupContact = { id: 9, number: "120363000000000000", name: "Equipe Vendas" } as any;
    m(CreateOrUpdateContactService).mockResolvedValueOnce(groupContact).mockResolvedValueOnce(contact);

    await processInboundMessage(whatsapp, groupMsg);

    expect(CreateOrUpdateContactService).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Equipe Vendas", number: "120363000000000000", isGroup: true })
    );
    expect(FindOrCreateTicketService).toHaveBeenCalledWith(contact, 12, 1, 4, groupContact, true);
  });

  it("falha ao buscar o nome do grupo: usa o id como nome e segue", async () => {
    // grupo ainda não cacheado (o cache de 10 min é por conexão+grupo)
    const other = { ...groupMsg, chatId: "120363111111111111@g.us", id: "MSG-G2" };
    m(WhatsAppGateway.getGroup).mockRejectedValue(new WhatsAppGatewayError("WAHA_TIMEOUT", "lento"));
    m(CreateOrUpdateContactService).mockResolvedValue(contact);
    await processInboundMessage(whatsapp, other);
    expect(CreateOrUpdateContactService).toHaveBeenCalledWith(
      expect.objectContaining({ name: "120363111111111111", isGroup: true })
    );
  });

  it("nome do grupo é cacheado: segunda mensagem do mesmo grupo não consulta o WAHA", async () => {
    const cached = { ...groupMsg, chatId: "120363222222222222@g.us", id: "MSG-G3" };
    m(WhatsAppGateway.getGroup).mockResolvedValue({ id: cached.chatId, subject: "Cache" });
    await processInboundMessage(whatsapp, cached);
    await processInboundMessage(whatsapp, { ...cached, id: "MSG-G4" });
    expect(WhatsAppGateway.getGroup).toHaveBeenCalledTimes(1);
  });

  it("bloqueio de grupo (CheckMsgIsGroup enabled) descarta a mensagem", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "enabled" });
    const r = await processInboundMessage(whatsapp, groupMsg);
    expect(r).toEqual({ status: "skipped", reason: "group_blocked" });
    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
  });

  it("bloqueio desligado: mensagem de grupo passa", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "disabled" });
    m(WhatsAppGateway.getGroup).mockResolvedValue({ id: "x", subject: "G" });
    const r = await processInboundMessage(whatsapp, groupMsg);
    expect(r.status).toBe("processed");
  });
});

describe("fromMe e fechamento", () => {
  it("mensagem minha: ticket.fromMe=true, não lidas zeradas, sem confirmação de campanha", async () => {
    const r = await processInboundMessage(whatsapp, inbound({ fromMe: true, body: "ok" }));
    expect(r.status).toBe("processed");
    expect(ticket.update).toHaveBeenCalledWith({ fromMe: true });
    expect(cacheLayer.set).toHaveBeenCalledWith("contacts:5:unreads", "0");
    expect(confirmCampaignReply).not.toHaveBeenCalled();
    expect((processInboundAutomation as unknown as jest.Mock).mock.calls.filter(c => !c[0].msg.fromMe)).toHaveLength(0);
  });

  it("mensagem minha com marcador de campanha (\\u200c) fecha o ticket", async () => {
    await processInboundMessage(whatsapp, inbound({ fromMe: true, body: "‌ola" }));
    expect(closeTicketOnCampaignMarker).toHaveBeenCalledWith("MSG1", "‌ola", 4);
  });

  it("recebida: ticket.fromMe=false (fecha por inatividade só quando eu fui o último)", async () => {
    await processInboundMessage(whatsapp, inbound());
    expect(ticket.update).toHaveBeenCalledWith({ fromMe: false });
  });
});

describe("não lidas", () => {
  it("acumula a partir do valor do cache", async () => {
    m(cacheLayer.get).mockResolvedValue("2");
    const r = await processInboundMessage(whatsapp, inbound());
    expect(cacheLayer.set).toHaveBeenCalledWith("contacts:5:unreads", "3");
    expect(FindOrCreateTicketService).toHaveBeenCalledWith(contact, 12, 3, 4, undefined, true);
    expect(r.status).toBe("processed");
  });

  it("primeira mensagem sem cache conta 1", async () => {
    await processInboundMessage(whatsapp, inbound());
    expect(cacheLayer.set).toHaveBeenCalledWith("contacts:5:unreads", "1");
  });
});

describe("citação, mídia e eco de encerramento", () => {
  it("citação só é gravada se a mensagem citada existe", async () => {
    m(Message.findOne).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await processInboundMessage(whatsapp, inbound({ quotedId: "OLD" }));
    expect(CreateMessageService).toHaveBeenLastCalledWith(
      expect.objectContaining({ messageData: expect.objectContaining({ quotedMsgId: null }) })
    );

    // ordem de Message.findOne: dedup, último contato, mensagem citada
    m(Message.findOne).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "OLD" });
    await processInboundMessage(whatsapp, inbound({ id: "MSG2", quotedId: "OLD" }));
    expect(CreateMessageService).toHaveBeenLastCalledWith(
      expect.objectContaining({ messageData: expect.objectContaining({ quotedMsgId: "OLD" }) })
    );
  });

  it("mídia: saveMedia grava o arquivo e mediaUrl/mediaType vão para a mensagem", async () => {
    const saveMedia = jest.fn().mockResolvedValue({ fileName: "waha-1-MSG1.jpg", downloaded: true });
    const media = inbound({
      hasMedia: true,
      mediaType: "image",
      media: { url: "http://x/a.jpg", mimetype: "image/jpeg" }
    });
    await processInboundMessage(whatsapp, media, { saveMedia });
    expect(saveMedia).toHaveBeenCalledWith(media);
    expect(CreateMessageService).toHaveBeenCalledWith(
      expect.objectContaining({
        messageData: expect.objectContaining({ mediaType: "image", mediaUrl: "waha-1-MSG1.jpg" })
      })
    );
  });

  it("eco da mensagem de encerramento não reabre o atendimento", async () => {
    const withComplation = { ...whatsapp, complationMessage: "Obrigado!" };
    m(Message.findOne).mockResolvedValueOnce(null).mockResolvedValueOnce({ body: "obrigado!" });
    const r = await processInboundMessage(withComplation, inbound({ fromMe: true, body: "Obrigado!" }));
    expect(r.reason).toBe("complation_echo");
    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
  });

  it("automação legada WAHA roda só para mensagem recebida (ponto de extensão 2b/3)", async () => {
    await processInboundMessage(whatsapp, inbound());
    expect(processInboundAutomation).toHaveBeenCalledWith(expect.objectContaining({ companyId: 4, whatsappId: 12, ticketId: ticket.id }));
  });
});

describe("edição (message.edited)", () => {
  it("atualiza o corpo, marca isEdited e emite update", async () => {
    const message = { id: "ORIG", ticketId: 77, body: "antigo", companyId: 4, update: jest.fn() };
    m(Message.findOne).mockResolvedValue(message);

    const r = await applyInboundEdit(whatsapp, { targetId: "ORIG", body: "novo", chatId: "x", raw: {} });

    expect(message.update).toHaveBeenCalledWith({ body: "novo", isEdited: true });
    expect(emit).toHaveBeenCalledWith("company-4-appMessage", expect.objectContaining({ action: "update" }));
    expect(r).toEqual({ status: "processed", messageId: "ORIG" });
  });

  it("edição de mensagem desconhecida é ignorada", async () => {
    const r = await applyInboundEdit(whatsapp, { targetId: "NOPE", body: "x", chatId: "x", raw: {} });
    expect(r.reason).toBe("message_not_found");
  });
});

describe("chamadas (call.received)", () => {
  const call = { id: "CALL1", from: "5511999990000@c.us", isVideo: false, isGroup: false, timestamp: 1, raw: {} };

  it("setting call habilitado: não faz nada", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "enabled" });
    const r = await handleInboundCall(whatsapp, call);
    expect(r.reason).toBe("calls_allowed");
    expect(WhatsAppGateway.rejectCall).not.toHaveBeenCalled();
  });

  it("setting desabilitado: rejeita, avisa e registra chamada perdida no ticket", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "disabled" });
    m(Contact.findOne).mockResolvedValue(contact);
    m(Ticket.findOne).mockResolvedValue({ id: 77, status: "closed", update: jest.fn() });

    const r = await handleInboundCall(whatsapp, call);

    expect(WhatsAppGateway.rejectCall).toHaveBeenCalledWith(whatsapp, "5511999990000@c.us", "CALL1");
    expect(WhatsAppGateway.sendText).toHaveBeenCalledWith(whatsapp, "5511999990000@c.us", expect.stringContaining("Mensagem Automática"));
    expect(CreateMessageService).toHaveBeenCalledWith(
      expect.objectContaining({
        messageData: expect.objectContaining({ id: "CALL1", mediaType: "call_log", fromMe: false })
      })
    );
    expect(r.status).toBe("processed");
  });

  it("rejectCall não suportado pela engine: loga e segue com o aviso e o registro", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "disabled" });
    m(Contact.findOne).mockResolvedValue(contact);
    m(Ticket.findOne).mockResolvedValue({ id: 77, status: "open", update: jest.fn() });
    m(WhatsAppGateway.rejectCall).mockRejectedValue(new WhatsAppGatewayError("WAHA_HTTP_ERROR", "501"));

    const r = await handleInboundCall(whatsapp, call);

    expect(WhatsAppGateway.sendText).toHaveBeenCalled();
    expect(CreateMessageService).toHaveBeenCalled();
    expect(r.status).toBe("processed");
  });

  it("contato ou ticket inexistente: não registra", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "disabled" });
    m(Contact.findOne).mockResolvedValue(null);
    const r = await handleInboundCall(whatsapp, call);
    expect(r.reason).toBe("no_contact");
    expect(CreateMessageService).not.toHaveBeenCalled();
  });
});
