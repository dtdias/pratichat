import WahaClient from "../../WahaServices/WahaClient";
import { logger } from "../../../utils/logger";
import { WhatsAppGateway, WhatsAppGatewayError } from "../index";

jest.mock("../../WahaServices/WahaSessionService", () => ({
  isWahaProvider: (whatsapp: { provider?: string }) => whatsapp.provider === "waha"
}));
jest.mock("../../WahaServices/WahaClient");
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() }
}));

const waha = { id: 12, companyId: 4, provider: "waha" };
const SESSION = "pratichat-4-12";

const method = (name: string): jest.Mock =>
  (WahaClient.prototype as unknown as Record<string, jest.Mock>)[name];

const contact = (id: string) => ({ id, name: null });

const originalEnv = { ...process.env };

beforeEach(() => {
  Object.getOwnPropertyNames(WahaClient.prototype).forEach((name) => {
    const fn = (WahaClient.prototype as unknown as Record<string, any>)[name];
    if (typeof fn?.mockReset === "function") fn.mockReset();
  });
  (logger.warn as unknown as jest.Mock).mockClear();
  process.env = { ...originalEnv };
  delete process.env.WAHA_QUERY_TIMEOUT_MS;
  delete process.env.WAHA_INTERACTIVE_TIMEOUT_MS;
  delete process.env.WAHA_CONTACTS_IMPORT_MAX;
});

afterAll(() => {
  process.env = originalEnv;
});

describe("getAllContacts: proteções de paginação", () => {
  it("mock que IGNORA offset (repete a mesma página) termina sem duplicar", async () => {
    method("getContactsPage").mockResolvedValue([contact("1@c.us"), contact("2@c.us")]);

    const all = await WhatsAppGateway.getAllContacts(waha, { pageSize: 2 });

    expect(all.map((c) => c.id)).toEqual(["1@c.us", "2@c.us"]);
    // 1ª página acrescenta 2; 2ª página não traz id novo => para
    expect(method("getContactsPage")).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("sem id novo"));
  });

  it("deduplica ids repetidos entre páginas", async () => {
    method("getContactsPage")
      .mockResolvedValueOnce([contact("1@c.us"), contact("2@c.us")])
      .mockResolvedValueOnce([contact("2@c.us"), contact("3@c.us")])
      .mockResolvedValueOnce([]);

    const all = await WhatsAppGateway.getAllContacts(waha, { pageSize: 2 });

    expect(all.map((c) => c.id)).toEqual(["1@c.us", "2@c.us", "3@c.us"]);
  });

  it("limite total (maxContacts) corta e avisa no log", async () => {
    method("getContactsPage")
      .mockResolvedValueOnce([contact("1@c.us"), contact("2@c.us")])
      .mockResolvedValueOnce([contact("3@c.us"), contact("4@c.us")]);

    const all = await WhatsAppGateway.getAllContacts(waha, { pageSize: 2, maxContacts: 3 });

    expect(all.map((c) => c.id)).toEqual(["1@c.us", "2@c.us", "3@c.us"]);
    expect(method("getContactsPage")).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("limite de 3"));
  });

  it("WAHA_CONTACTS_IMPORT_MAX configura o limite padrão", async () => {
    process.env.WAHA_CONTACTS_IMPORT_MAX = "2";
    method("getContactsPage").mockResolvedValueOnce([contact("1@c.us"), contact("2@c.us")]);

    const all = await WhatsAppGateway.getAllContacts(waha, { pageSize: 2 });

    expect(all).toHaveLength(2);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("WAHA_CONTACTS_IMPORT_MAX"));
  });

  it("não avisa quando termina naturalmente abaixo do limite", async () => {
    method("getContactsPage").mockResolvedValueOnce([contact("1@c.us")]);

    await WhatsAppGateway.getAllContacts(waha, { pageSize: 2 });

    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe("timeouts e checagem prévia (interactive)", () => {
  it("timeout padrão de consulta é 20000 ms (WAHA_QUERY_TIMEOUT_MS)", async () => {
    method("checkExists").mockResolvedValue({ numberExists: false });

    await WhatsAppGateway.checkExists(waha, "5511999990000");

    expect(method("checkExists")).toHaveBeenCalledWith(SESSION, "5511999990000", 20000);
  });

  it("interactive usa WAHA_INTERACTIVE_TIMEOUT_MS e checa a sessão antes", async () => {
    process.env.WAHA_INTERACTIVE_TIMEOUT_MS = "1234";
    method("getSessionStatus").mockResolvedValue({ name: SESSION, status: "WORKING" });
    method("checkExists").mockResolvedValue({ numberExists: true, chatId: "5511999990000@c.us" });

    const result = await WhatsAppGateway.checkExists(waha, "5511999990000", { interactive: true });

    expect(method("getSessionStatus")).toHaveBeenCalledWith(SESSION, 1234);
    expect(method("checkExists")).toHaveBeenCalledWith(SESSION, "5511999990000", 1234);
    expect(result.exists).toBe(true);
  });

  it("interactive com sessão não WORKING responde sem chamar check-exists", async () => {
    method("getSessionStatus").mockResolvedValue({ name: SESSION, status: "FAILED" });

    const promise = WhatsAppGateway.checkExists(waha, "5511999990000", { interactive: true });
    await expect(promise).rejects.toBeInstanceOf(WhatsAppGatewayError);
    await promise.catch((err: WhatsAppGatewayError) => {
      expect(err.code).toBe("WAHA_SESSION_NOT_WORKING");
      expect(err.message).toContain("FAILED");
    });
    expect(method("checkExists")).not.toHaveBeenCalled();
  });

  it("interactive com sessão inexistente (404 no status) vira WAHA_SESSION_NOT_FOUND", async () => {
    method("getSessionStatus").mockRejectedValue(
      Object.assign(new Error("404"), { response: { status: 404, data: {} } })
    );

    const promise = WhatsAppGateway.getProfilePicture(waha, "5511999990000", { interactive: true });
    await promise.catch((err: WhatsAppGatewayError) => expect(err.code).toBe("WAHA_SESSION_NOT_FOUND"));
    expect(method("getProfilePicture")).not.toHaveBeenCalled();
  });

  it("interactive em foto: sessão caída lança (não devolve null)", async () => {
    method("getSessionStatus").mockResolvedValue({ name: SESSION, status: "STOPPED" });

    await expect(
      WhatsAppGateway.getProfilePicture(waha, "5511999990000", { interactive: true })
    ).rejects.toBeInstanceOf(WhatsAppGatewayError);
    expect(method("getProfilePicture")).not.toHaveBeenCalled();
  });

  it("timeoutMs explícito sobrescreve o padrão", async () => {
    method("getContactsPage").mockResolvedValue([]);

    await WhatsAppGateway.getContacts(waha, { limit: 5, offset: 0, timeoutMs: 777 });

    expect(method("getContactsPage")).toHaveBeenCalledWith(SESSION, 5, 0, 777);
  });
});
