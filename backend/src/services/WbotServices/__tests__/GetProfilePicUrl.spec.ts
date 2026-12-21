import GetDefaultWhatsApp from "../../../helpers/GetDefaultWhatsApp";
import { getWbot } from "../../../libs/wbot";
import { WhatsAppGateway } from "../../WhatsAppGateway";
import GetProfilePicUrl from "../GetProfilePicUrl";

jest.mock("../../../helpers/GetDefaultWhatsApp");
jest.mock("../../../libs/wbot", () => ({ getWbot: jest.fn() }));
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));
jest.mock("../../WahaServices/WahaSessionService", () => ({
  isWahaProvider: (whatsapp: { provider?: string }) => whatsapp.provider === "waha",
  requireWahaConnection: (whatsapp: { provider?: string } | null) => { if (!whatsapp || whatsapp.provider !== "waha") throw new Error("conexão legada: migre para WAHA"); }
}));
jest.mock("../../WhatsAppGateway", () => {
  class WhatsAppGatewayError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return { WhatsAppGateway: { getProfilePicture: jest.fn() }, WhatsAppGatewayError };
});

const wahaConn = { id: 12, companyId: 4, provider: "waha" };
const legacyConn = { id: 7, companyId: 4, provider: "baileys" };

const gwPic = WhatsAppGateway.getProfilePicture as unknown as jest.Mock;
const mockDefault = GetDefaultWhatsApp as unknown as jest.Mock;
const mockGetWbot = getWbot as unknown as jest.Mock;

describe("GetProfilePicUrl (WAHA)", () => {
  it("devolve a URL do gateway", async () => {
    mockDefault.mockResolvedValue(wahaConn);
    gwPic.mockResolvedValue("https://pic.example/1.jpg");

    await expect(GetProfilePicUrl("5511999990000", 4)).resolves.toBe("https://pic.example/1.jpg");
    expect(gwPic).toHaveBeenCalledWith(wahaConn, "5511999990000", { interactive: true });
  });

  it("foto ausente devolve string vazia, como antes", async () => {
    mockDefault.mockResolvedValue(wahaConn);
    gwPic.mockResolvedValue(null);

    await expect(GetProfilePicUrl("5511999990000", 4)).resolves.toBe("");
  });

  it("erro no gateway não quebra o fluxo (devolve vazio)", async () => {
    mockDefault.mockResolvedValue(wahaConn);
    gwPic.mockRejectedValue(Object.assign(new Error("x"), { code: "WAHA_TIMEOUT" }));

    await expect(GetProfilePicUrl("5511999990000", 4)).resolves.toBe("");
  });
});

describe("GetProfilePicUrl (conexão legada, etapa 4)", () => {
  it("legado: erro claro; nem o gateway nem o wbot são chamados", async () => {
    mockDefault.mockResolvedValue(legacyConn);

    await expect(GetProfilePicUrl("5511999990000", 4)).rejects.toThrow("conexão legada: migre para WAHA");
    expect(gwPic).not.toHaveBeenCalled();
    expect(mockGetWbot).not.toHaveBeenCalled();
  });
});
