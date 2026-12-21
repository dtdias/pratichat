import GetDefaultWhatsApp from "../../../helpers/GetDefaultWhatsApp";
import { getWbot } from "../../../libs/wbot";
import { WhatsAppGateway } from "../../WhatsAppGateway";
import CheckContactNumber, { CheckWhatsappNumber } from "../CheckNumber";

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

const wahaConn = { id: 12, companyId: 4, provider: "waha" };
const legacyConn = { id: 7, companyId: 4, provider: "baileys" };

const gwCheck = WhatsAppGateway.checkExists as unknown as jest.Mock;
const mockDefault = GetDefaultWhatsApp as unknown as jest.Mock;
const mockGetWbot = getWbot as unknown as jest.Mock;

describe("CheckContactNumber (WAHA)", () => {
  it("número existente devolve jid do checkExists e não toca o Baileys", async () => {
    mockDefault.mockResolvedValue(wahaConn);
    gwCheck.mockResolvedValue({ exists: true, chatId: "5511999990000@c.us" });

    await expect(CheckContactNumber("5511999990000", 4)).resolves.toEqual({
      jid: "5511999990000@c.us",
      exists: true
    });
    expect(gwCheck).toHaveBeenCalledWith(wahaConn, "5511999990000", { interactive: true });
    expect(mockGetWbot).not.toHaveBeenCalled();
  });

  it("número inexistente lança ERR_CHECK_NUMBER", async () => {
    mockDefault.mockResolvedValue(wahaConn);
    gwCheck.mockResolvedValue({ exists: false, chatId: null });

    await expect(CheckContactNumber("5500000000000", 4)).rejects.toThrow("ERR_CHECK_NUMBER");
  });
});

describe("CheckContactNumber (conexão legada, etapa 4)", () => {
  it("legado: erro claro e nenhuma consulta (nem gateway nem wbot)", async () => {
    mockDefault.mockResolvedValue(legacyConn);

    await expect(CheckContactNumber("5511999990000", 4)).rejects.toThrow("conexão legada: migre para WAHA");
    expect(gwCheck).not.toHaveBeenCalled();
    expect(mockGetWbot).not.toHaveBeenCalled();
  });
});

describe("CheckWhatsappNumber (validação de listas de contato)", () => {
  it("WAHA: número válido => valid=true e número normalizado", async () => {
    mockDefault.mockResolvedValue(wahaConn);
    gwCheck.mockResolvedValue({ exists: true, chatId: "5511999990000@c.us" });

    await expect(CheckWhatsappNumber("+55 (11) 99999-0000", 4)).resolves.toEqual({
      valid: true,
      number: "5511999990000"
    });
  });

  it("WAHA: número inexistente => valid=false sem lançar (campanha não envia)", async () => {
    mockDefault.mockResolvedValue(wahaConn);
    gwCheck.mockResolvedValue({ exists: false, chatId: null });

    await expect(CheckWhatsappNumber("5500000000000", 4)).resolves.toEqual({
      valid: false,
      number: "5500000000000"
    });
  });

  it("WAHA: erro de infraestrutura é propagado (chamador mantém isWhatsappValid)", async () => {
    mockDefault.mockResolvedValue(wahaConn);
    gwCheck.mockRejectedValue(new Error("WAHA_SESSION_NOT_WORKING"));

    await expect(CheckWhatsappNumber("5511999990000", 4)).rejects.toThrow("WAHA_SESSION_NOT_WORKING");
  });

  it("legado: erro claro 'conexão legada: migre para WAHA' (sem consulta)", async () => {
    mockDefault.mockResolvedValue(legacyConn);

    await expect(CheckWhatsappNumber("5500000000000", 4)).rejects.toThrow("conexão legada: migre para WAHA");
    expect(gwCheck).not.toHaveBeenCalled();
  });
});
