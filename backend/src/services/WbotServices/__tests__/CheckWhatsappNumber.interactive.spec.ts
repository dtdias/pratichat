import GetDefaultWhatsApp from "../../../helpers/GetDefaultWhatsApp";
import { WhatsAppGateway } from "../../WhatsAppGateway";
import { CheckWhatsappNumber } from "../CheckNumber";

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../helpers/GetDefaultWhatsApp");
jest.mock("../../../libs/wbot", () => ({ getWbot: jest.fn() }));
jest.mock("../../WahaServices/WahaSessionService", () => ({
  isWahaProvider: (whatsapp: { provider?: string }) => whatsapp.provider === "waha",
  requireWahaConnection: (whatsapp: { provider?: string } | null) => { if (!whatsapp || whatsapp.provider !== "waha") throw new Error("conexão legada: migre para WAHA"); }
}));
jest.mock("../../WhatsAppGateway", () => ({
  WhatsAppGateway: { checkExists: jest.fn() }
}));

const wahaConn = { id: 12, companyId: 4, provider: "waha" } as any;
const gwCheck = WhatsAppGateway.checkExists as unknown as jest.Mock;
const mockDefault = GetDefaultWhatsApp as unknown as jest.Mock;

beforeEach(() => {
  gwCheck.mockReset();
  mockDefault.mockReset().mockResolvedValue(wahaConn);
  gwCheck.mockResolvedValue({ exists: true, chatId: "5511999990000@c.us" });
});

describe("CheckWhatsappNumber: modo interativo", () => {
  it("interactive: true é repassado ao gateway (request do usuário: preflight + timeout de 8 s)", async () => {
    await CheckWhatsappNumber("5511999990000", 4, undefined, { interactive: true });
    expect(gwCheck).toHaveBeenCalledWith(wahaConn, "5511999990000", { interactive: true });
  });

  it("sem opts (importação em lote): interactive false", async () => {
    await CheckWhatsappNumber("5511999990000", 4);
    expect(gwCheck).toHaveBeenCalledWith(wahaConn, "5511999990000", { interactive: false });
  });
});
