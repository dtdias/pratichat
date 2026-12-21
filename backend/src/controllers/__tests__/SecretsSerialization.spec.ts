import { sign } from "jsonwebtoken";
import authConfig from "../../config/auth";
import * as PromptController from "../PromptController";
import * as QueueIntegrationController from "../QueueIntegrationController";
import * as WhatsAppController from "../WhatsAppController";
import * as CompanyController from "../CompanyController";
import ListPromptsService from "../../services/PromptServices/ListPromptsService";
import ShowPromptService from "../../services/PromptServices/ShowPromptService";
import CreatePromptService from "../../services/PromptServices/CreatePromptService";
import UpdatePromptService from "../../services/PromptServices/UpdatePromptService";
import ListQueueIntegrationService from "../../services/QueueIntegrationServices/ListQueueIntegrationService";
import ShowQueueIntegrationService from "../../services/QueueIntegrationServices/ShowQueueIntegrationService";
import UpdateQueueIntegrationService from "../../services/QueueIntegrationServices/UpdateQueueIntegrationService";
import ListWhatsAppsService from "../../services/WhatsappService/ListWhatsAppsService";
import ShowWhatsAppService from "../../services/WhatsappService/ShowWhatsAppService";
import FindAllCompaniesService from "../../services/CompanyService/FindAllCompaniesService";
import { getIO } from "../../libs/socket";

const KEY = "TEST-OPENAI-nao-vazar-a1";
const VOICE = "TEST-VOICE-nao-vazar-b2";
const TOKEN = "TEST-WPP-TOKEN-nao-vazar-c3";
const SECRET_MK = "TEST-MK-SECRET-nao-vazar-9d2";
const N8N_TOKEN = "TEST-N8N-nao-vazar-d4";

jest.mock("../../libs/socket", () => ({ getIO: jest.fn() }));
// dependências pesadas do WhatsAppController (baileys/WAHA): não são usadas aqui
jest.mock("../../libs/wbot", () => ({ removeWbot: jest.fn() }));
jest.mock("../../services/WbotServices/StartWhatsAppSession", () => ({ StartWhatsAppSession: jest.fn() }));
jest.mock("../../services/WahaServices/WahaSessionService", () => ({ deleteWahaSession: jest.fn(), isWahaProvider: jest.fn() }));
jest.mock("../../services/PromptServices/ListPromptsService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/PromptServices/ShowPromptService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/PromptServices/CreatePromptService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/PromptServices/UpdatePromptService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/QueueIntegrationServices/ListQueueIntegrationService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/QueueIntegrationServices/ShowQueueIntegrationService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/QueueIntegrationServices/UpdateQueueIntegrationService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/WhatsappService/ListWhatsAppsService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/WhatsappService/ShowWhatsAppService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/CompanyService/FindAllCompaniesService", () => ({ __esModule: true, default: jest.fn() }));

// instância "fake" com toJSON NÃO enumerável (como o prototype do Sequelize)
const model = (data: Record<string, any>) => {
  const instance: Record<string, any> = { ...data };
  Object.defineProperty(instance, "toJSON", { value: () => ({ ...data }), enumerable: false });
  return instance;
};

const auth = () => ({ authorization: `Bearer ${sign({ id: 1, companyId: 1, profile: "user" }, authConfig.secret)}` });
const reqWith = (extra: Record<string, any> = {}) => ({ headers: auth(), params: {}, query: {}, body: {}, user: { id: 1, companyId: 1, profile: "user" }, ...extra }) as any;
const resMock = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.send = jest.fn(() => res);
  return res;
};
const emit = jest.fn();
const to = jest.fn(() => ({ emit }));

const promptRow = () => model({ id: 3, name: "bot", apiKey: KEY, voiceKey: VOICE, voiceRegion: "brazilsouth", companyId: 1 });
const queueRow = () => model({ id: 4, type: "n8n", name: "fila", urlN8N: `https://n8n.exemplo.test/hook?token=${N8N_TOKEN}`, companyId: 1 });

beforeEach(() => {
  jest.clearAllMocks();
  (getIO as jest.Mock).mockReturnValue({ to });
});

const assertNoSecret = (body: unknown, ...secrets: string[]) => {
  const text = JSON.stringify(body);
  for (const s of secrets) expect(text).not.toContain(s);
};

describe("prompt: leitura e escrita não devolvem apiKey/voiceKey", () => {
  it("index", async () => {
    (ListPromptsService as unknown as jest.Mock).mockResolvedValue({ prompts: [promptRow()], count: 1, hasMore: false });
    const res = resMock();
    await PromptController.index(reqWith({ query: {} }), res);
    const body = res.json.mock.calls[0][0];
    expect(body.prompts[0]).toMatchObject({ apiKey: "", apiKeyConfigured: true, voiceKey: "", voiceKeyConfigured: true });
    assertNoSecret(body, KEY, VOICE);
  });

  it("show", async () => {
    (ShowPromptService as unknown as jest.Mock).mockResolvedValue(promptRow());
    const res = resMock();
    await PromptController.show(reqWith({ params: { promptId: "3" } }), res);
    assertNoSecret(res.json.mock.calls[0][0], KEY, VOICE);
  });

  it("store: resposta e socket sem chave", async () => {
    (CreatePromptService as unknown as jest.Mock).mockResolvedValue(promptRow());
    const res = resMock();
    await PromptController.store(reqWith({ body: { name: "bot", apiKey: KEY, voiceKey: VOICE } }), res);
    assertNoSecret(res.json.mock.calls[0][0], KEY, VOICE);
    assertNoSecret(emit.mock.calls[0][1], KEY, VOICE);
  });

  it("update: resposta e socket sem chave", async () => {
    (UpdatePromptService as unknown as jest.Mock).mockResolvedValue(promptRow());
    const res = resMock();
    await PromptController.update(reqWith({ params: { promptId: "3" }, body: { name: "bot", apiKey: "" } }), res);
    assertNoSecret(res.json.mock.calls[0][0], KEY, VOICE);
    assertNoSecret(emit.mock.calls[0][1], KEY, VOICE);
    expect(res.json.mock.calls[0][0]).toMatchObject({ apiKeyConfigured: true });
  });
});

describe("integração de fila: URL com token não sai na leitura", () => {
  it("index, show, update (resposta e socket)", async () => {
    (ListQueueIntegrationService as unknown as jest.Mock).mockResolvedValue({ queueIntegrations: [queueRow()], count: 1, hasMore: false });
    (ShowQueueIntegrationService as unknown as jest.Mock).mockResolvedValue(queueRow());
    (UpdateQueueIntegrationService as unknown as jest.Mock).mockResolvedValue(queueRow());

    const r1 = resMock();
    await QueueIntegrationController.index(reqWith({ query: {} }), r1);
    assertNoSecret(r1.json.mock.calls[0][0], N8N_TOKEN);

    const r2 = resMock();
    await QueueIntegrationController.show(reqWith({ params: { integrationId: "4" } }), r2);
    assertNoSecret(r2.json.mock.calls[0][0], N8N_TOKEN);

    const r3 = resMock();
    await QueueIntegrationController.update(reqWith({ params: { integrationId: "4" }, body: { urlN8N: "x" } }), r3);
    assertNoSecret(r3.json.mock.calls[0][0], N8N_TOKEN);
    assertNoSecret(emit.mock.calls[0][1], N8N_TOKEN);
  });
});

describe("conexão WhatsApp: token e prompt aninhado mascarados", () => {
  it("index e show", async () => {
    (ListWhatsAppsService as unknown as jest.Mock).mockResolvedValue([model({ id: 5, token: TOKEN, companyId: 1 })]);
    (ShowWhatsAppService as unknown as jest.Mock).mockResolvedValue(model({ id: 5, token: TOKEN, prompt: promptRow(), companyId: 1 }));
    const r1 = resMock();
    await WhatsAppController.index(reqWith({ query: {} }), r1);
    assertNoSecret(r1.json.mock.calls[0][0], TOKEN);
    const r2 = resMock();
    await WhatsAppController.show(reqWith({ params: { whatsappId: "5" }, query: {} }), r2);
    assertNoSecret(r2.json.mock.calls[0][0], TOKEN, KEY, VOICE);
  });
});

describe("GET /companies/list (super): settings sem valor", () => {
  it("credenciais saem com configured, o resto segue", async () => {
    const settingRow = (key: string, value: string) => model({ id: 1, key, value, companyId: 1 });
    (FindAllCompaniesService as unknown as jest.Mock).mockResolvedValue([
      model({ id: 1, name: "Empresa", settings: [settingRow("clientsecretmkauth", SECRET_MK), settingRow("scheduleType", "company")] })
    ]);
    const res = resMock();
    await CompanyController.list(reqWith(), res);
    const body = res.json.mock.calls[0][0];
    expect(body[0].name).toBe("Empresa");
    expect(body[0].settings[0]).toMatchObject({ key: "clientsecretmkauth", value: "", configured: true });
    expect(body[0].settings[1]).toMatchObject({ key: "scheduleType", value: "company" });
    assertNoSecret(body, SECRET_MK);
  });
});
