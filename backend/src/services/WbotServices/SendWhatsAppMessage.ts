import { WAMessage } from "@whiskeysockets/baileys";
import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";

import formatBody from "../../helpers/Mustache";
import {
  getWahaChatId,
  getWahaClient,
  getWahaSessionName,
  requireWahaConnection
} from "../WahaServices/WahaSessionService";
import { processWahaMessage } from "../WahaServices/WahaMessageService";
import { attachCause, toSentryError } from "../WahaServices/safeError";

interface Request {
  body: string;
  ticket: Ticket;
  quotedMsg?: Message;
}

export const resolveWahaContactNumber = async (ticket: Ticket): Promise<string> => {
  if (ticket.isGroup || !ticket.contact?.number) return ticket.contact?.number || "";

  const latestInbound = await Message.findOne({
    where: { ticketId: ticket.id, fromMe: false },
    order: [["createdAt", "DESC"]]
  });
  if (!latestInbound?.dataJson) return ticket.contact.number;

  try {
    const payload = JSON.parse(latestInbound.dataJson);
    const alternate = payload?._data?.Info?.SenderAlt;
    if (alternate && alternate.includes("@")) {
      const number = alternate.split("@")[0].replace(/[^0-9]/g, "");
      if (number && number !== ticket.contact.number) {
        await ticket.contact.update({ number });
      }
      return number || ticket.contact.number;
    }
  } catch (_error) {
    return ticket.contact.number;
  }

  return ticket.contact.number;
};

const getWahaMessageId = (message: any): string | null => {
  const id = message?.id || message?._data?.id;

  if (typeof id === "string") return id;
  if (typeof id?._serialized === "string") return id._serialized;

  return null;
};

/**
 * Envio de texto de atendimento pelo WAHA. Conexão que não é WAHA: erro "conexão legada: migre para WAHA"
 * (sem fallback para Baileys, etapa 4).
 */
const SendWhatsAppMessage = async ({
  body,
  ticket,
  quotedMsg
}: Request): Promise<WAMessage> => {
  requireWahaConnection(ticket.whatsapp as any);
  try {
    const formattedBody = formatBody(body, ticket.contact);
    const contactNumber = await resolveWahaContactNumber(ticket);
    const sentMessage = await getWahaClient().sendText({
      session: getWahaSessionName(ticket.whatsapp as any),
      chatId: getWahaChatId(contactNumber, ticket.isGroup),
      text: formattedBody,
      ...(quotedMsg ? { reply_to: quotedMsg.id } : {})
    });
    const messageId = getWahaMessageId(sentMessage);

    if (messageId) {
      await processWahaMessage(
        ticket.whatsapp,
        {
          ...sentMessage,
          id: messageId,
          fromMe: true,
          to: getWahaChatId(contactNumber, ticket.isGroup),
          body: formattedBody
        },
        getWahaClient()
      );
    }

    await ticket.update({ lastMessage: formattedBody });
    return sentMessage as WAMessage;
  } catch (err) {
    // Sem o erro bruto do axios: ele carrega config.headers (X-Api-Key do WAHA)
    Sentry.captureException(toSentryError(err));
    // cause NÃO enumerável: fica fora de JSON.stringify e dos logs; o retry lê error.cause
    throw attachCause(new AppError("ERR_SENDING_WAPP_MSG"), err);
  }
};

export default SendWhatsAppMessage;
