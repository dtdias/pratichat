import UpdatePromptService from "../PromptServices/UpdatePromptService";
import ShowPromptService from "../PromptServices/ShowPromptService";
import UpdateQueueIntegrationService from "../QueueIntegrationServices/UpdateQueueIntegrationService";
import ShowQueueIntegrationService from "../QueueIntegrationServices/ShowQueueIntegrationService";
import UpdateWhatsAppService from "../WhatsappService/UpdateWhatsAppService";
import ShowWhatsAppService from "../WhatsappService/ShowWhatsAppService";
import { redactUrlSecrets } from "../../helpers/publicSecrets";

const KEY = "TEST-OPENAI-nao-vazar-a1";
const VOICE = "TEST-VOICE-nao-vazar-b2";
const TOKEN = "TEST-WPP-TOKEN-nao-vazar-c3";
const N8N = "https://n8n.exemplo.test/webhook/abc?token=TEST-N8N-nao-vazar-d4&x=1";

jest.mock("../PromptServices/ShowPromptService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../QueueIntegrationServices/ShowQueueIntegrationService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../WhatsappService/ShowWhatsAppService", () => ({ __esModule: true, default: jest.fn() }));

const stored = (data: Record<string, any>) => ({
  ...data,
  update: jest.fn(async function (this: any, patch: Record<string, any>) { Object.assign(this, patch); }),
  reload: jest.fn(async () => undefined),
  setQueues: jest.fn(async () => undefined),
  $set: jest.fn(async () => undefined)
});

beforeEach(() => jest.clearAllMocks());

describe("prompt: apiKey/voiceKey vazios mantêm o valor guardado", () => {
  const base = { name: "bot de vendas", prompt: "Descreva o treinamento para a IA com texto bem longo para o teste", queueId: 2, maxMessages: 10 };

  it("apiKey vazia no edit: banco continua com a chave (sem erro de validação)", async () => {
    const row = stored({ id: 3, apiKey: KEY, voiceKey: VOICE, companyId: 1 });
    (ShowPromptService as unknown as jest.Mock).mockResolvedValue(row);
    await UpdatePromptService({ promptId: 3, companyId: 1, promptData: { ...base, apiKey: "", voiceKey: "" } as any });
    expect(row.update).toHaveBeenCalledWith(expect.objectContaining({ apiKey: KEY, voiceKey: VOICE, name: "bot de vendas" }));
  });

  it("chave nova substitui; voiceKey ausente mantém", async () => {
    const row = stored({ id: 3, apiKey: KEY, voiceKey: VOICE, companyId: 1 });
    (ShowPromptService as unknown as jest.Mock).mockResolvedValue(row);
    await UpdatePromptService({ promptId: 3, companyId: 1, promptData: { ...base, apiKey: "TEST-NOVA-chave" } as any });
    expect(row.update).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "TEST-NOVA-chave", voiceKey: VOICE }));
  });

  it("sem chave guardada e sem chave enviada: erro de validação", async () => {
    const row = stored({ id: 3, apiKey: "", voiceKey: null, companyId: 1 });
    (ShowPromptService as unknown as jest.Mock).mockResolvedValue(row);
    // AppError não passa em instanceof Error neste target: checa só que rejeitou
    await expect(UpdatePromptService({ promptId: 3, companyId: 1, promptData: { ...base, apiKey: "" } as any })).rejects.toBeTruthy();
    expect(row.update).not.toHaveBeenCalled();
  });
});

describe("integração de fila: URL mascarada na edição não apaga o token", () => {
  it("mesmo endereço, outro parâmetro comum: token guardado é preservado", async () => {
    const row = stored({ id: 4, urlN8N: N8N, companyId: 1, type: "n8n", name: "fila" });
    (ShowQueueIntegrationService as unknown as jest.Mock).mockResolvedValue(row);
    const masked = redactUrlSecrets(N8N) as string;
    await UpdateQueueIntegrationService({
      integrationId: "4",
      companyId: 1,
      integrationData: { urlN8N: masked.replace("x=1", "x=2"), type: "n8n", name: "fila" }
    });
    const patch = row.update.mock.calls[0][0];
    expect(patch.urlN8N).toContain("x=2");
    expect(patch.urlN8N).toContain("token=TEST-N8N-nao-vazar-d4");
  });

  it("caminho trocado com a máscara: 400, nada gravado (token não vai para outro endereço)", async () => {
    const row = stored({ id: 4, urlN8N: N8N, companyId: 1, type: "n8n", name: "fila" });
    (ShowQueueIntegrationService as unknown as jest.Mock).mockResolvedValue(row);
    const masked = redactUrlSecrets(N8N) as string;
    await expect(UpdateQueueIntegrationService({
      integrationId: "4",
      companyId: 1,
      integrationData: { urlN8N: masked.replace("/webhook/abc", "/webhook/novo"), type: "n8n", name: "fila" }
    })).rejects.toMatchObject({ statusCode: 400, message: "ERR_QUEUE_URL_SECRET_HOST_CHANGED" });
    expect(row.update).not.toHaveBeenCalled();
  });

  it("urlN8N vazia (não admin/socket): mantém a URL guardada", async () => {
    const row = stored({ id: 4, urlN8N: N8N, companyId: 1, type: "n8n", name: "fila" });
    (ShowQueueIntegrationService as unknown as jest.Mock).mockResolvedValue(row);
    await UpdateQueueIntegrationService({
      integrationId: "4",
      companyId: 1,
      integrationData: { urlN8N: "", type: "n8n", name: "fila" }
    });
    expect(row.update.mock.calls[0][0].urlN8N).toBe(N8N);
  });
});

describe("WhatsApp: token vazio mantém o atual", () => {
  it("token '' no update não é gravado", async () => {
    const row = stored({ id: 5, token: TOKEN, companyId: 1, name: "wpp" });
    (ShowWhatsAppService as unknown as jest.Mock).mockResolvedValue(row);
    await UpdateWhatsAppService({ whatsappId: "5", companyId: 1, whatsappData: { name: "wpp", token: "" } as any });
    const patch = row.update.mock.calls[0][0];
    expect(patch).not.toHaveProperty("token");
  });

  it("token novo é gravado", async () => {
    const row = stored({ id: 5, token: TOKEN, companyId: 1, name: "wpp" });
    (ShowWhatsAppService as unknown as jest.Mock).mockResolvedValue(row);
    await UpdateWhatsAppService({ whatsappId: "5", companyId: 1, whatsappData: { name: "wpp", token: "TEST-NOVO" } as any });
    expect(row.update.mock.calls[0][0]).toMatchObject({ token: "TEST-NOVO" });
  });
});
