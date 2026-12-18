jest.mock("../../../../utils/logger", () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() } }));
import Prompt from "../../../../models/Prompt";
import Message from "../../../../models/Message";
import { runIntegration } from "../../automation/integrations";
import { runIntegrationBot, runPromptBot } from "../dispatch";
import { runOpenAi } from "../openai";
import { runTypebot } from "../typebot";

jest.mock("../../../../models/Prompt", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../../models/Message", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../automation/integrations", () => ({ runIntegration: jest.fn(async () => true) }));
jest.mock("../typebot", () => ({ runTypebot: jest.fn(async () => "handled") }));
jest.mock("../openai", () => ({ runOpenAi: jest.fn(async () => "replied"), STEP: { reply: "openai_reply" } }));
jest.mock("../wahaSender", () => ({ createWahaSender: () => ({}) }));

const ctx: any = {
  companyId: 4,
  whatsapp: { id: 12 },
  ticket: { id: 9, status: "pending", queueId: 2, userId: null },
  contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false },
  msg: { id: "M1", mediaType: null, body: "oi" }
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("runIntegrationBot: roteamento por tipo", () => {
  it("typebot vai para o Typebot (não para o POST genérico)", async () => {
    await runIntegrationBot(ctx, { type: "typebot", urlN8N: "https://tb" } as any);
    expect(runTypebot).toHaveBeenCalledWith(ctx, expect.objectContaining({ type: "typebot" }));
    expect(runIntegration).not.toHaveBeenCalled();
  });

  it("n8n e webhook seguem o POST com o DTO (como antes)", async () => {
    await runIntegrationBot(ctx, { type: "n8n", urlN8N: "https://n8n" } as any);
    expect(runIntegration).toHaveBeenCalledWith({ type: "n8n", urlN8N: "https://n8n" }, ctx.msg, expect.any(Object), ctx.contact, 12);
    expect(runTypebot).not.toHaveBeenCalled();
  });
});

describe("runPromptBot: OpenAI com o prompt do cadastro", () => {
  it("prompt inexistente: não responde", async () => {
    (Prompt.findByPk as unknown as jest.Mock).mockResolvedValueOnce(null);
    expect(await runPromptBot(ctx, 77)).toBe("skipped");
    expect(runOpenAi).not.toHaveBeenCalled();
  });

  it("texto: responde sem arquivo de áudio", async () => {
    (Prompt.findByPk as unknown as jest.Mock).mockResolvedValueOnce({ id: 3, prompt: "p" });
    expect(await runPromptBot(ctx, 3)).toBe("replied");
    expect(runOpenAi).toHaveBeenCalledWith(ctx, expect.objectContaining({ id: 3 }), null, expect.objectContaining({ publicFolder: expect.any(String) }));
  });

  it("áudio: usa o arquivo salvo pelo pipeline (basename do mediaUrl, dentro da pasta pública)", async () => {
    (Prompt.findByPk as unknown as jest.Mock).mockResolvedValueOnce({ id: 3, prompt: "p" });
    (Message.findOne as unknown as jest.Mock).mockResolvedValueOnce({ mediaUrl: "waha-12-M1.ogg" });
    const audioCtx = { ...ctx, msg: { ...ctx.msg, mediaType: "audio", body: "" } };
    await runPromptBot(audioCtx, 3);
    const audioPath = (runOpenAi as unknown as jest.Mock).mock.calls[0][2];
    expect(audioPath).toMatch(/waha-12-M1\.ogg$/);
    expect(audioPath).not.toContain("..");
  });

  it("nome de mídia com caminho (path traversal): só o basename vale", async () => {
    (Prompt.findByPk as unknown as jest.Mock).mockResolvedValueOnce({ id: 3, prompt: "p" });
    (Message.findOne as unknown as jest.Mock).mockResolvedValueOnce({ mediaUrl: "../../etc/passwd" });
    await runPromptBot({ ...ctx, msg: { ...ctx.msg, mediaType: "audio", body: "" } }, 3);
    const audioPath = (runOpenAi as unknown as jest.Mock).mock.calls[0][2];
    expect(audioPath).toMatch(/passwd$/);
    expect(audioPath).not.toContain("..");
  });
});
