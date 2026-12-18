import CreateMessageService from "../../../MessageServices/CreateMessageService";
import { WhatsAppGateway } from "../../../WhatsAppGateway";
import { createWahaSender } from "../wahaSender";

jest.mock("../../../../utils/logger", () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() } }));
jest.mock("../../../WhatsAppGateway", () => ({
  WhatsAppGateway: {
    sendMedia: jest.fn(),
    startTyping: jest.fn(async () => undefined),
    stopTyping: jest.fn(async () => undefined)
  }
}));
jest.mock("../../../WbotServices/SendWhatsAppMessage", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));
jest.mock("../../../MessageServices/CreateMessageService", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));

const params = {
  companyId: 4,
  whatsapp: { id: 12 } as any,
  ticket: { id: 9, companyId: 4 } as any,
  msg: { id: "M1", chatId: "5511999990000@c.us" } as any
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("wahaSender.sendMedia: sem id do gateway não cria Message artificial", () => {
  it("sem id devolvido pelo WAHA: não grava Message (o eco do WAHA cria, sem duplicar)", async () => {
    (WhatsAppGateway.sendMedia as unknown as jest.Mock).mockResolvedValueOnce({ id: null, raw: {} });
    await createWahaSender(params).sendMedia({ type: "voice", path: "/tmp/public/9_1.mp3", mimetype: "audio/mpeg" });
    expect(WhatsAppGateway.sendMedia).toHaveBeenCalledWith(params.whatsapp, "5511999990000@c.us", expect.objectContaining({ type: "voice", path: "/tmp/public/9_1.mp3" }));
    expect(CreateMessageService).not.toHaveBeenCalled();
  });

  it("com id real: grava a Message com o id do WAHA, tipo 'audio' para voz e nome do arquivo", async () => {
    (WhatsAppGateway.sendMedia as unknown as jest.Mock).mockResolvedValueOnce({ id: "true_5511999990000@c.us_REAL", raw: { id: "x" } });
    await createWahaSender(params).sendMedia({ type: "voice", path: "/tmp/public/9_1.mp3", mimetype: "audio/mpeg" });
    const call = (CreateMessageService as unknown as jest.Mock).mock.calls[0][0];
    expect(call.messageData).toMatchObject({ id: "true_5511999990000@c.us_REAL", ticketId: 9, fromMe: true, mediaType: "audio", mediaUrl: "9_1.mp3" });
    expect(call.companyId).toBe(4);
  });

  it("mídia por URL (ex.: Typebot): mediaUrl é a URL externa (documentado)", async () => {
    (WhatsAppGateway.sendMedia as unknown as jest.Mock).mockResolvedValueOnce({ id: "true_X", raw: {} });
    await createWahaSender(params).sendMedia({ type: "image", url: "https://cdn.exemplo/x.png", mimetype: "image/png" });
    const call = (CreateMessageService as unknown as jest.Mock).mock.calls[0][0];
    expect(call.messageData.mediaUrl).toBe("https://cdn.exemplo/x.png");
    expect(call.messageData.mediaType).toBe("image");
  });
});
