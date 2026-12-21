// Etapa 4: envio, leitura e exclusão só pelo WAHA. Conexão legada (não WAHA) → erro claro, sem Baileys.
import { SendMessage } from "../../../helpers/SendMessage";
import SetTicketMessagesAsRead from "../../../helpers/SetTicketMessagesAsRead";
import DeleteWhatsAppMessage from "../DeleteWhatsAppMessage";
import SendWhatsAppMessage from "../SendWhatsAppMessage";
import { logger } from "../../../utils/logger";
import Message from "../../../models/Message";
import { requireWahaConnection } from "../../WahaServices/WahaSessionService";

const mockClient = {
  sendText: jest.fn(async () => ({ id: "true_5511999990000@c.us_SENT" })),
  sendSeen: jest.fn(async () => undefined),
  deleteMessage: jest.fn(async () => undefined),
  sendImage: jest.fn(async () => ({ id: "img" })),
  sendFile: jest.fn(async () => ({ id: "file" })),
  sendVoice: jest.fn(async () => ({ id: "voice" })),
  sendVideo: jest.fn(async () => ({ id: "video" }))
};

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../libs/socket", () => ({
  getIO: () => ({ to: () => ({ to: () => ({ to: () => ({ emit: jest.fn() }), emit: jest.fn() }), emit: jest.fn() }) })
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { update: jest.fn(async () => [1]), findOne: jest.fn(async () => null), findAll: jest.fn(async () => []), findByPk: jest.fn() }
}));
jest.mock("../../WahaServices/WahaMessageService", () => ({ processWahaMessage: jest.fn(async () => undefined) }));
jest.mock("../../../services/WahaServices/WahaSessionService", () => {
  const actual = jest.requireActual("../../WahaServices/WahaSessionService");
  return { ...actual, getWahaClient: () => mockClient };
});

const wahaWhatsapp = { id: 1, companyId: 1, provider: "waha", name: "WAHA" } as any;
const legacyWhatsapp = { id: 7, companyId: 1, provider: "stable", name: "Legado" } as any;

const ticketOf = (whatsapp: any) => ({
  id: 10,
  companyId: 1,
  isGroup: false,
  whatsapp,
  whatsappId: whatsapp.id,
  contact: { id: 5, number: "5511999990000", name: "Ana" },
  update: jest.fn(async () => undefined)
}) as any;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("requireWahaConnection", () => {
  it("WAHA passa; legado, provider vazio e ausência de conexão falham com a mensagem da etapa 4", () => {
    expect(() => requireWahaConnection(wahaWhatsapp)).not.toThrow();
    expect(() => requireWahaConnection(legacyWhatsapp)).toThrow("conexão legada: migre para WAHA");
    expect(() => requireWahaConnection({ provider: undefined } as any)).toThrow("conexão legada: migre para WAHA");
    expect(() => requireWahaConnection(null)).toThrow("conexão legada: migre para WAHA");
  });
});

describe("envio de texto (SendWhatsAppMessage e SendMessage)", () => {
  it("WAHA: envia pelo WAHA sendText e atualiza lastMessage", async () => {
    const ticket = ticketOf(wahaWhatsapp);
    await SendWhatsAppMessage({ body: "oi", ticket });
    expect(mockClient.sendText).toHaveBeenCalledWith(expect.objectContaining({ session: "pratichat-1-1", chatId: "5511999990000@c.us" }));
    expect(ticket.update).toHaveBeenCalledWith({ lastMessage: "oi" });
  });

  it("legado: erro claro e nenhum envio", async () => {
    const ticket = ticketOf(legacyWhatsapp);
    await expect(SendWhatsAppMessage({ body: "oi", ticket })).rejects.toMatchObject({ message: "conexão legada: migre para WAHA" });
    expect(mockClient.sendText).not.toHaveBeenCalled();
  });

  it("API externa/agendadas (SendMessage): WAHA envia texto; legado falha com a mesma mensagem", async () => {
    await SendMessage(wahaWhatsapp, { number: "5511999990000", body: "api" });
    expect(mockClient.sendText).toHaveBeenCalledWith(expect.objectContaining({ text: "api", chatId: "5511999990000@c.us" }));
    await expect(SendMessage(legacyWhatsapp, { number: "5511999990000", body: "api" })).rejects.toMatchObject({ message: "conexão legada: migre para WAHA" });
    expect(mockClient.sendText).toHaveBeenCalledTimes(1);
  });
});

describe("leitura (SetTicketMessagesAsRead)", () => {
  it("WAHA: sendSeen no chat e mensagens marcadas como lidas", async () => {
    await SetTicketMessagesAsRead(ticketOf(wahaWhatsapp));
    expect(mockClient.sendSeen).toHaveBeenCalledWith("pratichat-1-1", "5511999990000@c.us");
    expect(Message.update).toHaveBeenCalledWith({ read: true }, expect.anything());
  });

  it("legado: não lança; registra aviso e não marca nada como lido", async () => {
    await expect(SetTicketMessagesAsRead(ticketOf(legacyWhatsapp))).resolves.toBeUndefined();
    expect(mockClient.sendSeen).not.toHaveBeenCalled();
    expect(Message.update).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("conexão legada: migre para WAHA"));
  });
});

describe("exclusão (DeleteWhatsAppMessage)", () => {
  const messageOf = (whatsapp: any) => ({
    id: "MSG-1",
    ticket: { whatsapp, isGroup: false, contact: { number: "5511999990000" } },
    update: jest.fn(async () => undefined)
  });

  it("WAHA: deleteMessage com sessão, chat e id; marca isDeleted", async () => {
    const message = messageOf(wahaWhatsapp);
    (Message.findByPk as jest.Mock).mockResolvedValueOnce(message);
    await DeleteWhatsAppMessage("MSG-1");
    expect(mockClient.deleteMessage).toHaveBeenCalledWith("pratichat-1-1", "5511999990000@c.us", "MSG-1");
    expect(message.update).toHaveBeenCalledWith({ isDeleted: true });
  });

  it("legado: erro claro e nada é apagado", async () => {
    (Message.findByPk as jest.Mock).mockResolvedValueOnce(messageOf(legacyWhatsapp));
    await expect(DeleteWhatsAppMessage("MSG-1")).rejects.toMatchObject({ message: "conexão legada: migre para WAHA" });
    expect(mockClient.deleteMessage).not.toHaveBeenCalled();
  });
});
