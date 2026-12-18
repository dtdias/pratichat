import ShowTicketService from "../../TicketServices/ShowTicketService";
import FindOrCreateATicketTrakingService from "../../TicketServices/FindOrCreateATicketTrakingService";
import ShowWhatsAppService from "../../WhatsappService/ShowWhatsAppService";
import ShowQueueIntegrationService from "../../QueueIntegrationServices/ShowQueueIntegrationService";
import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import { cacheLayer } from "../../../libs/cache";
import { InboundMessage } from "../types";
import { handleRatingReply, isRatingPending } from "./rating";
import { runIntegration } from "./integrations";
import {
  AutomationContext,
  claimWindow,
  companyOutOfHoursMessage,
  handleChatbot,
  queueOutOfHoursFor,
  sendConnectionGreeting,
  sendToTicket,
  verifyQueue
} from "./queues";
import { createStepStore, runStep, StepStore } from "./steps";
import { LRM } from "./menus";

/**
 * Automação de entrada (2b). Ordem do listener do Baileys, com um marcador POR ETAPA (steps.ts):
 * um retry relê os marcadores e pula o que já foi concluído, sem reinterpretar a mensagem.
 *
 * Mensagem do atendente (fromMe): só "#" reseta fila/chatbot (como o legado). Nada mais.
 * Mensagem do cliente (fromMe=false):
 *  1. "#": reseta a fila e reenvia o menu de filas;
 *  2. avaliação pendente com resposta numérica (1..5) fecha o atendimento;
 *  3. expediente da empresa (aviso 1x por janela de 3 s por ticket);
 *  4. expediente da fila já atribuída;
 *  5. integração da conexão (ticket sem fila, chatbot ativo);
 *  6. integração ativa no ticket (com fila);
 *  7. menu de filas (ticket sem fila, conexão com filas) e chatbotAt;
 *  8. expediente da fila atribuída agora;
 *  9. saudação da conexão (só conexão SEM filas);
 * 10. chatbot de opções (texto). A escolha de fila (queue_choice) faz a mensagem ser dontReadFirst.
 *
 * Limitação: o retry de uma etapa cujo efeito foi feito mas cujo marcador não foi gravado (crash no
 * meio) repete esse efeito (ex.: rating/integração POST). Documentado.
 */

export const OUT_OF_HOURS_WINDOW_MS = Number(process.env.WAHA_OUT_OF_HOURS_WINDOW_MS) || 3000;

export type AutomationStatus =
  | "reset"
  | "reset_to_menu"
  | "rating"
  | "out_of_hours"
  | "out_of_hours_debounced"
  | "integration"
  | "greeting"
  | "chatbot"
  | "none";

export interface AutomationResult {
  status: AutomationStatus;
}

const resetTicket = async (ticket: Ticket): Promise<void> => {
  await ticket.update({ queueOptionId: null, chatbot: false, queueId: null });
};

export const processInboundAutomation = async (params: {
  companyId: number;
  whatsappId: number;
  ticketId: number;
  msg: InboundMessage;
}): Promise<AutomationResult> => {
  const { companyId, whatsappId, ticketId, msg } = params;
  const steps: StepStore = createStepStore(whatsappId, msg.id);
  const body = msg.body.trim();
  const ticket: Ticket = await ShowTicketService(ticketId, companyId);

  // atendente: "#" reseta a fila/chatbot (efeito do legado); o resto da automação não roda
  if (msg.fromMe) {
    if (body === "#") {
      await runStep(steps, "reset", async () => resetTicket(ticket));
      return { status: "reset" };
    }
    return { status: "none" };
  }

  const whatsapp: Whatsapp = await ShowWhatsAppService(whatsappId, companyId);
  const ctx: AutomationContext = { companyId, whatsapp, ticketId, msg, steps };
  // a mensagem chegou com ticket sem fila (ela pode ser a escolha de fila); ver chatbot abaixo
  const startedWithoutQueue = ticket.queueId == null;

  // aviso de expediente: 1 por janela (claimWindow); o marcador "ooh" impede repetir no retry
  const sendOutOfHours = async (text: string, prefix: string): Promise<AutomationResult> => {
    if ((await steps.done("ooh")) !== null) return { status: "out_of_hours" };
    const windowKey = `inbound:ooh:${ticketId}`;
    const claimed = await claimWindow(windowKey, OUT_OF_HOURS_WINDOW_MS);
    if (!claimed) {
      await steps.mark("ooh", "debounced");
      return { status: "out_of_hours_debounced" };
    }
    try {
      await sendToTicket(companyId, ticketId, `${prefix}${text}`);
    } catch (error) {
      // o aviso não saiu: libera a janela para o retry poder enviar
      await cacheLayer.del(windowKey);
      throw error;
    }
    await steps.mark("ooh", "sent");
    return { status: "out_of_hours" };
  };

  // 1. "#": reseta e volta ao menu de filas
  if (body === "#") {
    await runStep(steps, "reset", async () => resetTicket(ticket));
    await verifyQueue(ctx);
    return { status: "reset_to_menu" };
  }

  // 2. avaliação do atendimento (terminal: uma vez consumida, a mensagem não segue o fluxo)
  if ((await steps.done("rating")) !== null) return { status: "rating" };
  const tracking = await FindOrCreateATicketTrakingService({ ticketId, companyId, whatsappId });
  if (isRatingPending(tracking) && (await handleRatingReply(ticket, tracking, msg.body))) {
    await steps.mark("rating");
    return { status: "rating" };
  }

  // 3. expediente da empresa
  const companyMessage = await companyOutOfHoursMessage(companyId, whatsapp);
  if (companyMessage) return sendOutOfHours(companyMessage, `${LRM} `);

  // 4. expediente da fila já atribuída
  if (ticket.queueId != null) {
    const message = await queueOutOfHoursFor(companyId, ticket.queueId);
    if (message) return sendOutOfHours(message, "");
  }

  const contactOf = (t: Ticket) => ({
    id: t.contact.id,
    name: t.contact.name,
    number: t.contact.number,
    isGroup: t.contact.isGroup ?? t.isGroup
  });
  const ticketOf = (t: Ticket) => ({ id: t.id, status: t.status, queueId: t.queueId, userId: t.userId });

  // a escolha de fila desta mensagem já foi aplicada (agora ou num retry): ver passos 6 e 7
  const queueChoiceDone = (await steps.done("queue_choice")) !== null;

  // 5. integração da conexão (ticket sem fila e com chatbot ativo)
  if (
    !msg.isGroup &&
    ticket.queueId == null &&
    ticket.chatbot &&
    whatsapp.integrationId != null &&
    !ticket.useIntegration &&
    !ticket.userId
  ) {
    await runStep(steps, "integration_conn", async () => {
      const integration = await ShowQueueIntegrationService(whatsapp.integrationId as number, companyId);
      await runIntegration(integration, msg, ticketOf(ticket), contactOf(ticket), whatsappId);
    });
    return { status: "integration" };
  }

  // 6. integração ativa no ticket, de MENSAGENS ANTERIORES. Se a escolha de fila desta mensagem já foi
  // feita (retry), a integração desta mensagem é tratada no passo 7 (queue_integration): não repetir o POST.
  if (
    !msg.isGroup &&
    !ticket.userId &&
    ticket.useIntegration &&
    ticket.integrationId &&
    ticket.queueId &&
    !queueChoiceDone
  ) {
    await runStep(steps, "integration_ticket", async () => {
      const integration = await ShowQueueIntegrationService(ticket.integrationId as number, companyId);
      await runIntegration(integration, msg, ticketOf(ticket), contactOf(ticket), whatsappId);
    });
    return { status: "integration" };
  }

  // 7. menu de filas (ticket sem fila) OU, no retry, a escolha desta mensagem já feita: continua a
  // escolha (queue_choice já marcado pula a aplicação; saudação, integração e expediente da fila que
  // faltaram são feitos aqui). Cada etapa tem marcador próprio, então não repete o que já saiu.
  let current = ticket;
  if (
    (ticket.queueId == null || queueChoiceDone) &&
    !msg.isGroup &&
    !ticket.userId &&
    whatsapp.queues.length >= 1 &&
    (queueChoiceDone || !ticket.useIntegration)
  ) {
    await verifyQueue(ctx);
    if (tracking.chatbotAt === null) {
      await tracking.update({ chatbotAt: new Date() });
    }
    current = await ShowTicketService(ticketId, companyId);
  }

  // 8. expediente da fila atribuída agora
  if (current.queueId != null) {
    const message = await queueOutOfHoursFor(companyId, current.queueId);
    if (message) return sendOutOfHours(message, "");
  }

  // 9. saudação da conexão: só conexão sem filas
  if (whatsapp.queues.length === 0 && !current.userId && !msg.isGroup) {
    const sent = await sendConnectionGreeting(ctx);
    return { status: sent ? "greeting" : "none" };
  }

  // 10. chatbot de opções. Se a escolha de fila consumiu esta mensagem (agora ou antes, no retry),
  // ela NÃO é lida como opção da raiz.
  if (current.queueId != null && current.chatbot) {
    const choice = await steps.done("queue_choice");
    const consumedByQueueChoice = choice !== null && (choice === "single" || choice.startsWith("chosen:"));
    await handleChatbot(ctx, startedWithoutQueue || consumedByQueueChoice);
    return { status: "chatbot" };
  }

  return { status: "none" };
};
