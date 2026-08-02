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

interface Request {
  body: string;
  ticket: Ticket;
  quotedMsg?: Message;
}

const SendWhatsAppMessage = async ({
  body,
  ticket,
  quotedMsg
}: Request): Promise<WAMessage> => {
  if (isWahaProvider(ticket.whatsapp as any)) {
    try {
      const formattedBody = formatBody(body, ticket.contact);
      const sentMessage = await getWahaClient().sendText({
        session: getWahaSessionName(ticket.whatsapp as any),
        chatId: getWahaChatId(ticket.contact.number, ticket.isGroup),
        text: formattedBody,
        ...(quotedMsg ? { reply_to: quotedMsg.id } : {})
      });
      await ticket.update({ lastMessage: formattedBody });
      return sentMessage as WAMessage;
    } catch (err) {
      Sentry.captureException(err);
      throw new AppError("ERR_SENDING_WAPP_MSG");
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
