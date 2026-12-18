import moment from "moment";
import Queue from "../../../models/Queue";
import QueueOption from "../../../models/QueueOption";
import Setting from "../../../models/Setting";
import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import Message from "../../../models/Message";
import { cacheLayer } from "../../../libs/cache";
import formatBody from "../../../helpers/Mustache";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import FindOrCreateATicketTrakingService from "../../TicketServices/FindOrCreateATicketTrakingService";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import VerifyCurrentSchedule from "../../CompanyService/VerifyCurrentSchedule";
import ShowWhatsAppService from "../../WhatsappService/ShowWhatsAppService";
import ShowQueueIntegrationService from "../../QueueIntegrationServices/ShowQueueIntegrationService";
import { InboundMessage } from "../types";
import { chatbotMenuText, LRM, queueMenuText, queueOutOfHoursMessage } from "./menus";
import { buildBotContext, runIntegrationBot, runPromptBot } from "../bots/dispatch";
import { BotContext } from "../bots/types";
import { runStep, StepStore } from "./steps";

/** Contexto de uma mensagem recebida na automação. `steps` guarda o progresso (retry seguro). */
export interface AutomationContext {
  companyId: number;
  whatsapp: Whatsapp;
  ticketId: number;
  msg: InboundMessage;
  steps: StepStore;
}

/** Envia texto no ticket (SendWhatsAppMessage grava a Message e roteia por provider). */
export const sendToTicket = async (companyId: number, ticketId: number, body: string): Promise<void> => {
  const ticket = await ShowTicketService(ticketId, companyId);
  await SendWhatsAppMessage({ body, ticket });
};

/** Janela de debounce por chave (NX PX): true só para o primeiro que reclama a janela. */
export const claimWindow = (key: string, windowMs: number): Promise<boolean> =>
  cacheLayer.setIfAbsent(key, "1", windowMs);

const queueOptionsOrder: [string, string][] = [
  ["option", "ASC"],
  ["createdAt", "ASC"]
];

/** Integração da fila/conexão: dispara e marca o ticket (useIntegration). */
const runQueueIntegration = async (ctx: AutomationContext, ticket: Ticket, integrationId: number): Promise<void> => {
  const integration = await ShowQueueIntegrationService(integrationId, ctx.companyId);
  await runIntegrationBot(botContextOf(ctx, ticket), integration as any);
  await ticket.update({ useIntegration: true, integrationId: integration.id });
};

/**
 * Fila com prompt da OpenAI. Duas etapas: "queue_prompt_bind" (o ticket fica com o bot: promptId e
 * useIntegration, uma vez só, para uma transferência feita depois não ser desfeita por um retry) e a
 * resposta, que tem retomada própria pelos marcadores dos bots.
 */
const runQueuePrompt = async (ctx: AutomationContext, promptId: number): Promise<void> => {
  await runStep(ctx.steps, "queue_prompt_bind", async () => {
    const fresh = await ShowTicketService(ctx.ticketId, ctx.companyId);
    await fresh.update({ useIntegration: true, promptId });
  });
  const fresh = await ShowTicketService(ctx.ticketId, ctx.companyId);
  await runPromptBot(botContextOf(ctx, fresh), promptId);
};

/** Contexto dos bots (typebot/OpenAI/N8N) a partir do contexto da automação. */
export const botContextOf = (ctx: AutomationContext, ticket: Ticket): BotContext =>
  buildBotContext({
    companyId: ctx.companyId,
    whatsapp: ctx.whatsapp,
    ticket,
    msg: ctx.msg,
    contact: {
      id: ticket.contact.id,
      name: ticket.contact.name,
      number: ticket.contact.number,
      isGroup: ticket.contact.isGroup ?? ticket.isGroup
    },
    steps: ctx.steps
  });

/**
 * Menu de filas (verifyQueue do legado, só modo texto). Cada efeito é uma etapa com marcador:
 * - queue_choice: a escolha foi aplicada ("single" | "chosen:<id>"). Uma vez gravada, a mensagem
 *   está CONSUMIDA como escolha de fila (o chatbot não a relê como opção).
 * - menu: o menu de opções inválidas foi enviado.
 */
export const verifyQueue = async (ctx: AutomationContext): Promise<void> => {
  const { companyId, msg, steps } = ctx;
  const wa = await ShowWhatsAppService(ctx.whatsapp.id, companyId);
  const queues = (wa.queues ?? []) as any[];
  const greeting = wa.greetingMessage ?? "";
  const canAct = !msg.fromMe && !msg.isGroup;
  const ticket = await ShowTicketService(ctx.ticketId, companyId);

  if (queues.length === 1) {
    const first = queues[0];
    const chatbot = (first.options?.length ?? 0) > 0;
    await runStep(steps, "queue_choice", async () => {
      await UpdateTicketService({
        ticketData: { queueId: first.id, chatbot, status: "pending" },
        ticketId: ticket.id,
        companyId
      });
      return "single";
    });
    await runStep(steps, "queue_greeting_single", async () => {
      const sendOne = await Setting.findOne({ where: { key: "sendGreetingMessageOneQueues", companyId } });
      if (greeting.length > 1 && sendOne?.value === "enabled") {
        await sendToTicket(companyId, ticket.id, greeting);
      }
    });
    if (canAct && first.integrationId != null) {
      await runStep(steps, "queue_integration", async () => {
        await runQueueIntegration(ctx, await ShowTicketService(ctx.ticketId, companyId), first.integrationId);
      });
    }
    if (canAct && first.promptId != null) {
      await runStep(steps, "queue_prompt", async () => {
        await runQueuePrompt(ctx, first.promptId);
      });
    }
    return;
  }

  const prior = await steps.done("queue_choice");
  let chosen: any;
  if (prior !== null && prior.startsWith("chosen:")) {
    chosen = queues.find(q => q.id === Number(prior.split(":")[1]));
  } else {
    const index = Number(msg.body.trim()) - 1;
    chosen = Number.isInteger(index) && index >= 0 ? queues[index] : undefined;
  }

  if (chosen) {
    const hasOptions = (chosen.options?.length ?? 0) > 0;
    await runStep(steps, "queue_choice", async () => {
      await UpdateTicketService({
        ticketData: { queueId: chosen.id, chatbot: hasOptions },
        ticketId: ticket.id,
        companyId
      });
      return `chosen:${chosen.id}`;
    });

    if (!hasOptions) {
      if ((await steps.done("queue_ooh")) === null) {
        const queue = await Queue.findByPk(chosen.id);
        const oOH = queueOutOfHoursMessage(queue, moment());
        if (oOH) {
          await runStep(steps, "queue_ooh", async () => {
            await sendToTicket(companyId, ticket.id, `${LRM} ${oOH}\n\n*[ # ]* - Voltar ao Menu Principal`);
            await UpdateTicketService({ ticketData: { queueId: null, chatbot: false }, ticketId: ticket.id, companyId });
            return "1";
          });
          return;
        }
      } else {
        return; // fora do expediente já tratado nesta mensagem
      }
      if (canAct && chosen.integrationId != null) {
        await runStep(steps, "queue_integration", async () => {
          await runQueueIntegration(ctx, await ShowTicketService(ctx.ticketId, companyId), chosen.integrationId);
        });
      }
      if (canAct && chosen.promptId != null) {
        await runStep(steps, "queue_prompt", async () => {
          await runQueuePrompt(ctx, chosen.promptId);
        });
      }
      if (chosen.greetingMessage) {
        await runStep(steps, "queue_greeting", async () => {
          await sendToTicket(companyId, ticket.id, `${LRM}${chosen.greetingMessage}`);
        });
      }
    }
    return;
  }

  // escolha inválida: menu de filas, respeitando o limite de uso do bot (legado)
  if ((await steps.done("menu")) !== null) return;

  if (wa.maxUseBotQueues && wa.maxUseBotQueues !== 0 && (ticket.amountUsedBotQueues ?? 0) >= wa.maxUseBotQueues) {
    return;
  }

  const tracking = await FindOrCreateATicketTrakingService({
    ticketId: ticket.id,
    companyId,
    whatsappId: ctx.whatsapp.id
  });
  if (tracking.chatbotAt !== null && tracking.chatbotAt !== undefined) {
    // janela de desativação do bot por N minutos após o primeiro envio
    // (legado: setMinutes(getMinutes() + N) — conta errada; aqui chatbotAt + N minutos)
    const limit = moment(tracking.chatbotAt).add(Number(wa.timeUseBotQueues) || 0, "minutes");
    const disabled =
      moment().isBefore(limit) && String(wa.timeUseBotQueues) !== "0" && ticket.amountUsedBotQueues !== 0;
    if (disabled) return;
  }
  await tracking.update({ chatbotAt: null });

  // TODO(3): nenhum menu alternativo; botões/listas do legado são código morto (só texto)
  await runStep(steps, "menu", async () => {
    await sendToTicket(companyId, ticket.id, queueMenuText(greeting, queues.map(q => q.name)));
  });
};

/**
 * Chatbot de opções em modo texto (handleChartbot do legado). Duas etapas com marcador:
 * - chatbot_choice: a opção foi aplicada (ou não havia opção a aplicar). Não repete no retry.
 * - chatbot_menu: o menu do nível atual foi enviado. Não repete no retry.
 * dontReadFirst: a mensagem que escolheu a fila NÃO é lida como opção da raiz.
 */
export const handleChatbot = async (ctx: AutomationContext, dontReadFirst: boolean): Promise<void> => {
  const { companyId, msg, steps } = ctx;
  const ticket = await ShowTicketService(ctx.ticketId, companyId);

  const queue =
    ticket.queueId == null
      ? null
      : await Queue.findByPk(ticket.queueId, {
          include: [
            {
              model: QueueOption,
              as: "options",
              where: { parentId: null },
              order: queueOptionsOrder
            }
          ]
        });

  await runStep(steps, "chatbot_choice", async () => {
    const body = msg.body.trim();
    if (queue && ticket.queueOptionId != null && body === "0") {
      // voltar ao menu anterior
      const option = await QueueOption.findByPk(ticket.queueOptionId);
      await ticket.update({ queueOptionId: option?.parentId ?? null });
    } else if (queue && ticket.queueOptionId != null) {
      // escolheu uma opção do nível atual (se há uma única opção filha, ela é a escolhida)
      const count = await QueueOption.count({ where: { parentId: ticket.queueOptionId } });
      const option =
        count === 1
          ? await QueueOption.findOne({ where: { parentId: ticket.queueOptionId } })
          : await QueueOption.findOne({ where: { option: body, parentId: ticket.queueOptionId } });
      if (option) await ticket.update({ queueOptionId: option.id });
    } else if (queue && ticket.queueOptionId == null && !dontReadFirst) {
      const option = (queue.options ?? []).find(o => o.option == body);
      if (option) await ticket.update({ queueOptionId: option.id });
    }
    return String((await ShowTicketService(ticket.id, companyId)).queueOptionId ?? "null");
  });

  if (!queue) return;

  await runStep(steps, "chatbot_menu", async () => {
    const fresh = await ShowTicketService(ticket.id, companyId);
    if (fresh.queueOptionId == null) {
      const rootOptions = await QueueOption.findAll({
        where: { queueId: fresh.queueId, parentId: null },
        order: queueOptionsOrder
      });
      await sendToTicket(companyId, fresh.id, chatbotMenuText(queue.greetingMessage, rootOptions, { isRoot: true }));
    } else {
      const current = await QueueOption.findByPk(fresh.queueOptionId);
      const children = await QueueOption.findAll({
        where: { parentId: fresh.queueOptionId },
        order: queueOptionsOrder
      });
      await sendToTicket(companyId, fresh.id, chatbotMenuText(current?.message ?? "", children, { isRoot: false }));
    }
  });
};

/** Expediente da EMPRESA: mensagem de fora do horário (ou null). Exige o setting scheduleType = company. */
export const companyOutOfHoursMessage = async (companyId: number, whatsapp: Whatsapp): Promise<string | null> => {
  const scheduleType = await Setting.findOne({ where: { companyId, key: "scheduleType" } });
  if (scheduleType?.value !== "company") return null;
  const current = await VerifyCurrentSchedule(companyId);
  if (current && current.inActivity === false && whatsapp.outOfHoursMessage) {
    return whatsapp.outOfHoursMessage;
  }
  return null;
};

/** Expediente da FILA (setting scheduleType = queue): mensagem de fora do horário ou null. */
export const queueOutOfHoursFor = async (companyId: number, queueId: number): Promise<string | null> => {
  const scheduleType = await Setting.findOne({ where: { companyId, key: "scheduleType" } });
  if (scheduleType?.value !== "queue") return null;
  const queue = await Queue.findByPk(queueId);
  return queueOutOfHoursMessage(queue, moment());
};

/**
 * Saudação da conexão, só quando a conexão NÃO tem filas. Compara com o texto JÁ FORMATADO
 * (formatBody com o contato), como o envio grava: "Olá {{name}}" não repete se a última mensagem
 * enviada já é "Olá Ana".
 */
export const sendConnectionGreeting = async (ctx: AutomationContext): Promise<boolean> => {
  const { companyId, whatsapp, steps } = ctx;
  const greeting = whatsapp.greetingMessage;
  if (!greeting) return false;

  const result = await runStep(steps, "greeting", async () => {
    const ticket = await ShowTicketService(ctx.ticketId, companyId);
    const expected = formatBody(greeting, ticket.contact);
    const last = await Message.findOne({
      where: { ticketId: ticket.id, fromMe: true },
      order: [["createdAt", "DESC"]]
    });
    if (last?.body?.includes(expected)) return "skipped";
    await SendWhatsAppMessage({ body: greeting, ticket });
    return "sent";
  });
  return result === "sent";
};
