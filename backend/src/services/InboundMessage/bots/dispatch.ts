import path from "path";
import Message from "../../../models/Message";
import Prompt from "../../../models/Prompt";
import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import { InboundMessage } from "../types";
import { runIntegration } from "../automation/integrations";
import type { StepStore } from "../automation/steps";
import { createWahaSender } from "./wahaSender";
import { BotContext } from "./types";
import { runTypebot, TypebotIntegration } from "./typebot";
import { OpenAiPrompt, runOpenAi, STEP as OPENAI_STEP } from "./openai";
import { createBudget } from "./budget";
import { asBotStage } from "./botStage";

/** Pasta de mídia pública (mesma do pipeline de entrada). */
export const publicFolder = path.resolve(__dirname, "..", "..", "..", "..", "public");

export interface ContactRow {
  id: number;
  name: string | null;
  number: string;
  isGroup: boolean;
}

/** Monta o contexto dos bots com o sender do WAHA e os marcadores da mensagem. */
export const buildBotContext = (p: {
  companyId: number;
  whatsapp: Whatsapp;
  ticket: Ticket;
  msg: InboundMessage;
  contact: ContactRow;
  steps: StepStore;
}): BotContext => ({
  companyId: p.companyId,
  whatsapp: p.whatsapp,
  ticket: p.ticket,
  contact: p.contact,
  msg: p.msg,
  sender: createWahaSender({ companyId: p.companyId, whatsapp: p.whatsapp, ticket: p.ticket, msg: p.msg }),
  steps: p.steps
});

/**
 * Integração de fila/conexão: typebot vai para o Typebot (sessão no ticket); n8n/webhook para o POST
 * (DTO novo). Demais tipos: registrados como pendentes.
 */
export const runIntegrationBot = (ctx: BotContext, integration: TypebotIntegration & { type: string; urlN8N?: string | null }) =>
  asBotStage(async () => {
    if (integration.type === "typebot") {
      return runTypebot(ctx, integration);
    }
    return runIntegration(
      integration as any,
      ctx.msg,
      { id: ctx.ticket.id, status: ctx.ticket.status, queueId: ctx.ticket.queueId, userId: ctx.ticket.userId },
      ctx.contact,
      ctx.whatsapp.id
    );
  });

/** Caminho local do áudio recebido (o pipeline já salvou a mídia e gravou o nome em Message.mediaUrl). */
const audioPathOf = async (ctx: BotContext): Promise<string | null> => {
  if (ctx.msg.mediaType !== "audio") return null;
  const row = await Message.findOne({ where: { id: ctx.msg.id, companyId: ctx.companyId } });
  if (!row?.mediaUrl) return null;
  return path.join(publicFolder, path.basename(row.mediaUrl));
};

/**
 * Prompt já usado nesta mensagem (marcador da resposta). Quando existe, o retry continua a resposta
 * SEM depender das condições de conexão, fila ou ticket (que a transferência pode ter mudado).
 */
export const promptInProgress = async (steps: StepStore): Promise<number | null> => {
  const raw = await steps.done(OPENAI_STEP.reply);
  if (raw === null) return null;
  const parsed = JSON.parse(raw) as { promptId?: number };
  return parsed.promptId ?? null;
};

/** Responde com o prompt da OpenAI (conexão ou fila), por etapas. */
export const runPromptBot = (ctx: BotContext, promptId: number): Promise<"replied" | "skipped"> =>
  asBotStage(async () => {
    const prompt = await Prompt.findByPk(promptId);
    if (!prompt) return "skipped";
    const audioPath = await audioPathOf(ctx);
    return runOpenAi(ctx, prompt as unknown as OpenAiPrompt, audioPath, { publicFolder, budget: createBudget() });
  });
