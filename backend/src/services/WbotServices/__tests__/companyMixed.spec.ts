import AppError from "../../../errors/AppError";
import GetDefaultWhatsApp from "../../../helpers/GetDefaultWhatsApp";
import { getWbot } from "../../../libs/wbot";
import { logger } from "../../../utils/logger";
import { WhatsAppGateway, WhatsAppGatewayError } from "../../WhatsAppGateway";
import CheckContactNumber from "../CheckNumber";
import CheckIsValidContact from "../CheckIsValidContact";
import GetProfilePicUrl from "../GetProfilePicUrl";
import ResolveContactJid from "../ResolveContactJid";

// Empresa mista: a conexão padrão é uma e a conexão da rota é outra.
jest.mock("../../../helpers/GetDefaultWhatsApp");
jest.mock("../../../libs/wbot", () => ({ getWbot: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() }
}));
jest.mock("../../WahaServices/WahaSessionService", () => ({
  isWahaProvider: (whatsapp: { provider?: string }) => whatsapp.provider === "waha",
  requireWahaConnection: (whatsapp: { provider?: string } | null) => { if (!whatsapp || whatsapp.provider !== "waha") throw new Error("conexão legada: migre para WAHA"); }
}));
jest.mock("../../WhatsAppGateway", () => {
  class WhatsAppGatewayError extends Error {
    code: string;
    status?: number;
    constructor(code: string, message: string, status?: number) {
      super(message);
      this.code = code;
      this.status = status;
    }
  }
  return {
    WhatsAppGateway: { checkExists: jest.fn(), getProfilePicture: jest.fn() },
    WhatsAppGatewayError
  };
});

// Cast: os ports aceitam o model Whatsapp; o teste usa só id/companyId/provider
const wahaRoute = { id: 12, companyId: 4, provider: "waha" } as any;
const legacyDefault = { id: 7, companyId: 4, provider: "baileys" } as any;
const wahaDefault = { id: 13, companyId: 4, provider: "waha" } as any;
const legacyRoute = { id: 8, companyId: 4, provider: "baileys" } as any;

const gwCheck = WhatsAppGateway.checkExists as unknown as jest.Mock;
const gwPic = WhatsAppGateway.getProfilePicture as unknown as jest.Mock;
const mockDefault = GetDefaultWhatsApp as unknown as jest.Mock;
const mockGetWbot = getWbot as unknown as jest.Mock;
const warn = logger.warn as unknown as jest.Mock;

const legacyWbot = (exists: boolean) => {
  const onWhatsApp = jest.fn().mockResolvedValue([
    { jid: "5511999990000@s.whatsapp.net", exists }
  ]);
  mockGetWbot.mockReturnValue({
    onWhatsApp,
    profilePictureUrl: jest.fn().mockResolvedValue("https://legacy.example/p.jpg")
  });
  return onWhatsApp;
};

beforeEach(() => {
  mockDefault.mockReset();
  mockGetWbot.mockReset();
  gwCheck.mockReset();
  gwPic.mockReset();
  warn.mockClear();
});

describe("empresa mista: conexão da rota tem prioridade", () => {
  it("padrão Baileys + rota WAHA: CheckContactNumber usa o gateway e não consulta a padrão", async () => {
    mockDefault.mockResolvedValue(legacyDefault);
    gwCheck.mockResolvedValue({ exists: true, chatId: "5511999990000@c.us" });

    await expect(CheckContactNumber("5511999990000", 4, wahaRoute)).resolves.toEqual({
      jid: "5511999990000@c.us",
      exists: true
    });
    expect(gwCheck).toHaveBeenCalledWith(wahaRoute, "5511999990000", { interactive: true });
    expect(mockGetWbot).not.toHaveBeenCalled();
    expect(mockDefault).not.toHaveBeenCalled();
  });

  it("padrão WAHA + rota legada: CheckContactNumber recusa (conexão legada) e não chama o gateway", async () => {
    mockDefault.mockResolvedValue(wahaDefault);

    await expect(CheckContactNumber("5511999990000", 4, legacyRoute)).rejects.toThrow("conexão legada: migre para WAHA");
    expect(gwCheck).not.toHaveBeenCalled();
    expect(mockGetWbot).not.toHaveBeenCalled();
  });

  it("padrão Baileys + rota WAHA: CheckIsValidContact e GetProfilePicUrl usam a rota", async () => {
    mockDefault.mockResolvedValue(legacyDefault);
    gwCheck.mockResolvedValue({ exists: true, chatId: "5511999990000@c.us" });
    gwPic.mockResolvedValue("https://pic.example/1.jpg");

    await CheckIsValidContact("5511999990000", 4, wahaRoute);
    await expect(GetProfilePicUrl("5511999990000", 4, wahaRoute)).resolves.toBe(
      "https://pic.example/1.jpg"
    );

    expect(gwCheck).toHaveBeenCalledWith(wahaRoute, "5511999990000", { interactive: true });
    expect(gwPic).toHaveBeenCalledWith(wahaRoute, "5511999990000", { interactive: true });
    expect(mockGetWbot).not.toHaveBeenCalled();
  });

  it("padrão WAHA + rota legada: ResolveContactJid recusa (conexão legada)", async () => {
    mockDefault.mockResolvedValue(wahaDefault);

    await expect(ResolveContactJid("5511999990000", 4, legacyRoute)).rejects.toThrow("conexão legada: migre para WAHA");
    expect(gwCheck).not.toHaveBeenCalled();
  });
});

describe("ResolveContactJid (criar/editar contato): uma consulta WAHA", () => {
  it("faz um único checkExists e devolve o chatId", async () => {
    mockDefault.mockResolvedValue(wahaDefault);
    gwCheck.mockResolvedValue({ exists: true, chatId: "5511999990000@c.us" });

    await expect(ResolveContactJid("5511999990000", 4)).resolves.toBe("5511999990000@c.us");
    expect(gwCheck).toHaveBeenCalledTimes(1);
  });

  it("número inexistente => AppError ERR_WAPP_INVALID_CONTACT 400 (como antes)", async () => {
    mockDefault.mockResolvedValue(wahaDefault);
    gwCheck.mockResolvedValue({ exists: false, chatId: null });

    const promise = ResolveContactJid("5500000000000", 4);
    await expect(promise).rejects.toBeInstanceOf(AppError);
    await promise.catch((err: AppError) => {
      expect(err.message).toBe("ERR_WAPP_INVALID_CONTACT");
      expect(err.statusCode).toBe(400);
    });
  });
});

describe("sessão caída / WAHA indisponível em request do usuário", () => {
  it("sessão não WORKING => AppError 503 ERR_WAHA_SESSION_NOT_WORKING, com code no log", async () => {
    mockDefault.mockResolvedValue(wahaDefault);
    gwCheck.mockRejectedValue(
      new WhatsAppGatewayError("WAHA_SESSION_NOT_WORKING", "Sessão caiu")
    );

    const promise = CheckContactNumber("5511999990000", 4);
    await promise.catch((err: AppError) => {
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(503);
      expect(err.message).toBe("ERR_WAHA_SESSION_NOT_WORKING");
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("WAHA_SESSION_NOT_WORKING"));
  });

  it("CheckIsValidContact: timeout registra WAHA_TIMEOUT e vira 503 ERR_WAHA_UNAVAILABLE", async () => {
    mockDefault.mockResolvedValue(wahaDefault);
    gwCheck.mockRejectedValue(new WhatsAppGatewayError("WAHA_TIMEOUT", "lento"));

    const promise = CheckIsValidContact("5511999990000", 4);
    await promise.catch((err: AppError) => {
      expect(err.statusCode).toBe(503);
      expect(err.message).toBe("ERR_WAHA_UNAVAILABLE");
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("WAHA_TIMEOUT"));
  });

  it("conexão padrão legada: erro claro 'conexão legada: migre para WAHA' (sem ERR_CHECK_NUMBER)", async () => {
    mockDefault.mockResolvedValue(legacyDefault);

    await expect(CheckContactNumber("5500000000000", 4)).rejects.toThrow("conexão legada: migre para WAHA");
    expect(gwCheck).not.toHaveBeenCalled();
  });
});
