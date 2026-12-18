import { WAMessage } from "@whiskeysockets/baileys";
import WALegacySocket from "@whiskeysockets/baileys"
import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";

import formatBody from "../../helpers/Mustache";
import {
  getWahaChatId,
  getWahaClient,
  getWahaSessionName,
  isWahaProvider
} from "../WahaServices/WahaSessionService";
import { processWahaMessage } from "../WahaServices/WahaMessageService";
import { attachCause, sanitizeError } from "../WahaServices/safeError";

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

const SendWhatsAppMessage = async ({
  body,
  ticket,
  quotedMsg
}: Request): Promise<WAMessage> => {
    if (isWahaProvider(ticket.whatsapp as any)) {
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
      Sentry.captureException(sanitizeError(err));
      // cause NÃO enumerável: fica fora de JSON.stringify e dos logs; o retry lê error.cause
      throw attachCause(new AppError("ERR_SENDING_WAPP_MSG"), err);
    }
  }

  let options = {};
  const wbot = await GetTicketWbot(ticket);
  const number = `${ticket.contact.number}@${
    ticket.isGroup ? "g.us" : "s.whatsapp.net"
  }`;
  if (quotedMsg) {
      const chatMessages = await Message.findOne({
        where: {
          id: quotedMsg.id
        }
      });

      if (chatMessages) {
        const msgFound = JSON.parse(chatMessages.dataJson);

        options = {
          quoted: {
            key: msgFound.key,
            message: {
              extendedTextMessage: msgFound.message.extendedTextMessage
            }
          }
        };
      }
    
  }

  try {
    const sentMessage = await wbot.sendMessage(number,{
        text: formatBody(body, ticket.contact)
      },
      {
        ...options
      }
    );
    await ticket.update({ lastMessage: formatBody(body, ticket.contact) });
    return sentMessage;
  } catch (err) {
    Sentry.captureException(err);
    console.log(err);
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }
};

export default SendWhatsAppMessage;
