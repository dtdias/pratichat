import { logger } from "../../utils/logger";
import AppError from "../../errors/AppError";
import ShowTicketService from "../TicketServices/ShowTicketService";
import { cacheLayer } from "../../libs/cache";
import { getIO } from "../../libs/socket";
import formatBody from "../../helpers/Mustache";
import Message from "../../models/Message";
import Setting from "../../models/Setting";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { processWahaInboundAutomation } from "../TicketServices/WahaInboundAutomationService";
import { WhatsAppGateway, WhatsAppGatewayError } from "../WhatsAppGateway";
import { closeTicketOnCampaignMarker, confirmCampaignReply } from "../CampaignService/campaignReply";
import { InboundCall, InboundEdit, InboundMessage } from "./types";

/**
 * Pipeline de entrada provider-agnóstico (2a), idempotente com retry.
 *
 * Ordem: (1) cria a mensagem (se ainda não existe); (2) incrementa as não lidas SOMENTE depois
 * de criar a mensagem; (3) executa os efeitos (campanha, automação legada) marcando cada um
 * como concluído em `inbound:done:<whatsappId>:<msgId>:<efeito>` (TTL). Um retry com a mensagem
 * já criada refaz só os efeitos que faltaram e não repete os concluídos.
 *
 * TODO(2b): menu de filas (verifyQueue), chatbot de texto, "#", limite do bot, expediente,
 *   saudação, avaliação, integrações N8N/webhook (novo formato DTO). Hoje a automação legada
 *   (processWahaInboundAutomation) é chamada no efeito "automation".
 * TODO(3): OpenAI, Typebot, providers.ts.
 */

export interface InboundResult {
  status: "processed" | "skipped";
  reason?: string;
  ticketId?: number;
  messageId?: string;
}

export interface InboundOptions {
  /** Baixa a mídia e devolve o nome do arquivo em public/ (ou null). Injetado pelo provider. */
  saveMedia?: (msg: InboundMessage) => Promise<{ fileName: string; downloaded: boolean } | null>;
  /** Descarta a mídia gravada quando a criação da mensagem falha (evita órfão). */
  discardMedia?: (fileName: string) => void;
}

export const EFFECTS = {
  unread: "unread",
  campaign: "campaign",
  automation: "automation"
} as const;
type Effect = (typeof EFFECTS)[keyof typeof EFFECTS];

const digitsOf = (value: string): string => String(value ?? "").replace(/\D/g, "");
const UNREADS_KEY = (contactId: number) => `contacts:${contactId}:unreads`;
const DONE_TTL_SECONDS = Number(process.env.WAHA_INBOUND_DONE_TTL_S) || 7 * 24 * 3600;

export const effectKey = (whatsappId: number, messageId: string, effect: Effect): string =>
  `inbound:done:${whatsappId}:${messageId}:${effect}`;

const isEffectDone = async (whatsappId: number, messageId: string, effect: Effect): Promise<boolean> =>
  (await cacheLayer.get(effectKey(whatsappId, messageId, effect))) === "1";

const markEffectDone = async (whatsappId: number, messageId: string, effect: Effect): Promise<void> => {
  await cacheLayer.set(effectKey(whatsappId, messageId, effect), "1", "EX", DONE_TTL_SECONDS);
};

// Nome do grupo: cache em memória por conexão+grupo (10 min) para não consultar o WAHA a cada mensagem.
const GROUP_TTL_MS = 10 * 60 * 1000;
const groupSubjectCache = new Map<string, { name: string; at: number }>();

export const resolveGroupSubject = async (whatsapp: Whatsapp, chatId: string): Promise<string> => {
  const key = `${whatsapp.id}:${chatId}`;
  const hit = groupSubjectCache.get(key);
  if (hit && Date.now() - hit.at < GROUP_TTL_MS) return hit.name;

  let name = digitsOf(chatId);
  try {
    const group = await WhatsAppGateway.getGroup(whatsapp, chatId);
    if (group.subject) name = group.subject;
  } catch (error) {
    const code = error instanceof WhatsAppGatewayError ? error.code : "UNEXPECTED";
    logger.warn(`WAHA getGroup falhou (${code}); usando id do grupo como nome`);
  }
  groupSubjectCache.set(key, { name, at: Date.now() });
  return name;
};

const mediaLabel = (msg: InboundMessage): string => (msg.mediaType ? `[${msg.mediaType}]` : "");

/** Efeitos da mensagem (campanha, automação, ticket.fromMe). Cada um é marcado ao concluir. */
const runEffects = async (
  whatsapp: Whatsapp,
  ticket: Ticket,
  msg: InboundMessage
): Promise<number> => {
  const wid = whatsapp.id;
  const companyId = whatsapp.companyId;
  let executed = 0;

  await ticket.update({ fromMe: msg.fromMe });

  if (!(await isEffectDone(wid, msg.id, EFFECTS.campaign))) {
    if (msg.fromMe) {
      await closeTicketOnCampaignMarker(msg.id, msg.body, companyId);
    } else {
      await confirmCampaignReply(digitsOf(msg.chatId), companyId);
    }
    await markEffectDone(wid, msg.id, EFFECTS.campaign);
    executed += 1;
  }

  // TODO(2b/3): automações. Hoje só o legado WAHA (saudação/expediente/avaliação).
  if (!msg.fromMe && !(await isEffectDone(wid, msg.id, EFFECTS.automation))) {
    await processWahaInboundAutomation({ whatsapp, ticket, body: msg.body });
    await markEffectDone(wid, msg.id, EFFECTS.automation);
    executed += 1;
  }

  return executed;
};

export const processInboundMessage = async (
  whatsapp: Whatsapp,
  msg: InboundMessage,
  options: InboundOptions = {}
): Promise<InboundResult> => {
  const companyId = whatsapp.companyId;
  const wid = whatsapp.id;

  if (!msg.id || !msg.chatId) return { status: "skipped", reason: "invalid" };
  if (msg.chatId === "status@broadcast") return { status: "skipped", reason: "status" };

  const existing = await Message.findOne({ where: { id: msg.id, companyId } });

  let ticket: Ticket;
  let contactKeyId: number;

  if (existing) {
    // Retry (ou eco do envio): a mensagem já existe; completa só os efeitos pendentes.
    // ShowTicketService (e não findByPk): o envio da saudação precisa de ticket.whatsapp e ticket.contact.
    try {
      ticket = await ShowTicketService(existing.ticketId, companyId);
    } catch (error) {
      if (error instanceof AppError) return { status: "skipped", reason: "ticket_missing", messageId: msg.id };
      throw error; // erro de banco: propaga para o retry
    }
    contactKeyId = existing.contactId ?? ticket.contactId;

    if (!(await isEffectDone(wid, msg.id, EFFECTS.unread))) {
      // A criação aconteceu sem o marcador de não lidas (crash entre os dois passos)
      const previous = msg.fromMe ? 0 : Number(await cacheLayer.get(UNREADS_KEY(contactKeyId))) || 0;
      await cacheLayer.set(UNREADS_KEY(contactKeyId), `${msg.fromMe ? 0 : previous + 1}`);
      await markEffectDone(wid, msg.id, EFFECTS.unread);
    }

    const executed = await runEffects(whatsapp, ticket, msg);
    if (executed === 0) return { status: "skipped", reason: "duplicate", messageId: msg.id, ticketId: ticket.id };
    return { status: "processed", ticketId: ticket.id, messageId: msg.id };
  }

  // Primeira vez: grupo bloqueado é descartado antes de criar qualquer coisa
  if (msg.isGroup) {
    const block = await Setting.findOne({ where: { companyId, key: "CheckMsgIsGroup" } });
    if (block?.value === "enabled") return { status: "skipped", reason: "group_blocked" };
  }

  // Grupo: contato do grupo (nome do grupo) + contato do participante
  let groupContact: Contact | undefined;
  if (msg.isGroup) {
    const subject = await resolveGroupSubject(whatsapp, msg.chatId);
    groupContact = await CreateOrUpdateContactService({
      name: subject,
      number: digitsOf(msg.chatId),
      isGroup: true,
      companyId,
      whatsappId: wid
    });
  }

  let contact: Contact;
  if (msg.isGroup && !msg.participant) {
    // mensagem minha num grupo sem participante: o contato do ticket é o próprio grupo
    contact = groupContact;
  } else {
    const counterpart = msg.isGroup ? msg.participant : msg.chatId;
    contact = await CreateOrUpdateContactService({
      name: (!msg.fromMe && msg.pushName) || digitsOf(counterpart),
      number: digitsOf(counterpart),
      isGroup: false,
      companyId,
      whatsappId: wid
    });
  }
  contactKeyId = contact.id;

  // Não lidas: calculadas agora, gravadas só depois de criar a mensagem
  const previousUnread = msg.fromMe ? 0 : Number(await cacheLayer.get(UNREADS_KEY(contact.id))) || 0;
  const unread = msg.fromMe ? 0 : previousUnread + 1;

  // Eco da mensagem de encerramento (complationMessage) não reabre o atendimento
  const lastMessage = await Message.findOne({
    where: { contactId: contact.id, companyId },
    order: [["createdAt", "DESC"]]
  });
  if (
    unread === 0 &&
    whatsapp.complationMessage &&
    formatBody(whatsapp.complationMessage, contact).trim().toLowerCase() ===
      lastMessage?.body?.trim().toLowerCase()
  ) {
    return { status: "skipped", reason: "complation_echo" };
  }

  ticket = await FindOrCreateTicketService(
    contact,
    wid,
    unread,
    companyId,
    groupContact,
    !msg.fromMe
  );

  const quotedMsgId =
    msg.quotedId && (await Message.findOne({ where: { id: msg.quotedId, companyId } }))
      ? msg.quotedId
      : null;

  let mediaUrl: string | undefined;
  let mediaDownloadedHere = false;
  if (msg.media?.url && options.saveMedia) {
    const saved = await options.saveMedia(msg);
    mediaUrl = saved?.fileName || undefined;
    mediaDownloadedHere = saved?.downloaded === true;
  }

  try {
    await CreateMessageService({
      messageData: {
        id: msg.id,
        ticketId: ticket.id,
        contactId: msg.fromMe ? undefined : contact.id,
        body: msg.body,
        fromMe: msg.fromMe,
        read: msg.fromMe,
        mediaType: msg.mediaType ?? undefined,
        mediaUrl,
        quotedMsgId,
        ack: msg.ack,
        remoteJid: msg.chatId,
        participant: msg.participant ?? undefined,
        dataJson: JSON.stringify(msg.raw),
        isEdited: false
      } as any,
      companyId
    });
  } catch (error) {
    // criação falhou: descarta só a mídia baixada NESTA tentativa (o retry baixa de novo).
    // Arquivo que já existia de uma tentativa anterior não é tocado.
    if (mediaUrl && mediaDownloadedHere && options.discardMedia) options.discardMedia(mediaUrl);
    throw error;
  }

  // Mensagem criada: agora sim, as não lidas (e o marcador do efeito)
  await cacheLayer.set(UNREADS_KEY(contact.id), `${unread}`);
  await markEffectDone(wid, msg.id, EFFECTS.unread);

  await ticket.update({ lastMessage: msg.body || mediaLabel(msg) });

  await runEffects(whatsapp, ticket, msg);
  return { status: "processed", ticketId: ticket.id, messageId: msg.id };
};

/** message.edited: atualiza o corpo da mensagem original e marca isEdited. */
export const applyInboundEdit = async (
  whatsapp: Whatsapp,
  edit: InboundEdit
): Promise<InboundResult> => {
  const companyId = whatsapp.companyId;
  const message = await Message.findOne({ where: { id: edit.targetId, companyId } });
  if (!message) return { status: "skipped", reason: "message_not_found" };

  await message.update({ body: edit.body || message.body, isEdited: true });
  getIO()
    .to(message.ticketId.toString())
    .emit(`company-${companyId}-appMessage`, { action: "update", message });

  return { status: "processed", messageId: message.id };
};

/**
 * call.received (oferta). Com o setting `call` desabilitado: rejeita via gateway (se a engine
 * suportar), avisa o contato e registra "chamada perdida" no ticket, como o wbotMonitor do Baileys.
 * Duplicata (a Message com o id da chamada já existe): ignora sem reenviar aviso.
 */
export const handleInboundCall = async (
  whatsapp: Whatsapp,
  call: InboundCall
): Promise<InboundResult> => {
  const companyId = whatsapp.companyId;

  const duplicate = await Message.findOne({ where: { id: call.id, companyId } });
  if (duplicate) return { status: "skipped", reason: "duplicate", messageId: call.id };

  const setting = await Setting.findOne({ where: { key: "call", companyId } });
  if (!setting || setting.value !== "disabled") {
    return { status: "skipped", reason: "calls_allowed" };
  }

  try {
    await WhatsAppGateway.rejectCall(whatsapp, call.from, call.id);
  } catch (error) {
    const code = error instanceof WhatsAppGatewayError ? error.code : "UNEXPECTED";
    logger.warn(`WAHA rejectCall não aplicado (${code}); seguindo com o aviso`);
  }

  try {
    await WhatsAppGateway.sendText(
      whatsapp,
      call.from,
      "*Mensagem Automática:*\n\nAs chamadas de voz e vídeo estão desabilitas para esse WhatsApp, favor enviar uma mensagem de texto. Obrigado"
    );
  } catch (error) {
    const code = error instanceof WhatsAppGatewayError ? error.code : "UNEXPECTED";
    logger.warn(`Aviso de chamada não enviado (${code})`);
  }

  const contact = await Contact.findOne({ where: { companyId, number: digitsOf(call.from) } });
  if (!contact) return { status: "skipped", reason: "no_contact" };
  const ticket = await Ticket.findOne({
    where: { contactId: contact.id, whatsappId: whatsapp.id, companyId }
  });
  if (!ticket) return { status: "skipped", reason: "no_ticket" };

  const date = new Date();
  const body = `Chamada de voz/vídeo perdida às ${date.getHours()}:${date.getMinutes()}`;
  await CreateMessageService({
    messageData: {
      id: call.id,
      ticketId: ticket.id,
      contactId: contact.id,
      body,
      fromMe: false,
      mediaType: "call_log",
      read: true,
      quotedMsgId: null,
      ack: 1
    } as any,
    companyId
  });
  await ticket.update({ lastMessage: body });
  if (ticket.status === "closed") {
    await ticket.update({ status: "pending" });
  }
  return { status: "processed", ticketId: ticket.id, messageId: call.id };
};
