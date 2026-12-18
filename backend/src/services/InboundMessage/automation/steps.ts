import { cacheLayer } from "../../../libs/cache";

/**
 * Marcadores POR ETAPA da automação de uma mensagem (Redis). Um retry relê os marcadores e pula o que
 * já foi concluído, preservando a decisão tomada (ex.: a escolha de fila consumiu a mensagem; o chatbot
 * não a reinterpreta). Chave: inbound:done:<whatsappId>:<msgId>:<etapa>, TTL igual ao dos efeitos.
 *
 * Etapas: reset, rating, ooh, integration_conn, integration_ticket, queue_choice, queue_greeting_single
 * (fila única), queue_greeting (fila escolhida), queue_ooh, queue_integration, menu, chatbot_choice,
 * chatbot_menu, greeting.
 */

export interface StepStore {
  /** valor gravado pela etapa, ou null se ainda não foi concluída */
  done(step: string): Promise<string | null>;
  mark(step: string, value?: string): Promise<void>;
  /** apaga o marcador (ex.: arquivo temporário que não existe mais) */
  clear(step: string): Promise<void>;
}

const DONE_TTL_SECONDS = Number(process.env.WAHA_INBOUND_DONE_TTL_S) || 7 * 24 * 3600;
/**
 * TTL dos marcadores que guardam CONTEÚDO (resposta da IA, transcrição, resposta do Typebot, plano de 2ª via):
 * podem ter dado pessoal, então expiram antes. Só precisam durar o suficiente para o retry (padrão 1 h).
 */
const CONTENT_TTL_SECONDS = Number(process.env.WAHA_BOT_CONTENT_TTL_S) || 3600;
export const CONTENT_STEPS: ReadonlySet<string> = new Set([
  "openai_reply",
  "openai_transcript",
  "typebot_reply",
  "billing_plan"
]);

export const stepKey = (whatsappId: number, messageId: string, step: string): string =>
  `inbound:done:${whatsappId}:${messageId}:${step}`;

export const createStepStore = (whatsappId: number, messageId: string): StepStore => ({
  done: async step => {
    const value = await cacheLayer.get(stepKey(whatsappId, messageId, step));
    return value === null || value === undefined ? null : String(value);
  },
  mark: async (step, value = "1") => {
    const ttl = CONTENT_STEPS.has(step) ? CONTENT_TTL_SECONDS : DONE_TTL_SECONDS;
    await cacheLayer.set(stepKey(whatsappId, messageId, step), value, "EX", ttl);
  },
  clear: async step => {
    await cacheLayer.del(stepKey(whatsappId, messageId, step));
  }
});

/**
 * Executa a etapa uma vez: se já tem marcador, devolve o valor gravado sem executar; senão executa,
 * grava o marcador (com o valor da decisão) e devolve. Marca DEPOIS do efeito: uma falha no meio
 * refaz só esta etapa no retry.
 */
export const runStep = async (
  steps: StepStore,
  step: string,
  work: () => Promise<string | void>
): Promise<string> => {
  const prior = await steps.done(step);
  if (prior !== null) return prior;
  const result = await work();
  const value = typeof result === "string" ? result : "1";
  await steps.mark(step, value);
  return value;
};
