import path from "path";
import { WhatsAppGateway } from "../../WhatsAppGateway";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import CreateMessageService from "../../MessageServices/CreateMessageService";
import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import { InboundMessage } from "../types";
import { BotMedia, BotSender } from "./types";

interface SenderParams {
  companyId: number;
  whatsapp: Whatsapp;
  ticket: Ticket;
  msg: InboundMessage;
}

/** Tipo de mensagem gravado (compatível com o frontend). Voz e áudio viram "audio". */
const mediaTypeOf = (type: BotMedia["type"]): string => {
  if (type === "voice" || type === "audio") return "audio";
  if (type === "image") return "image";
  return "application";
};

/**
 * Sender do WAHA: texto pelo SendWhatsAppMessage (grava a Message); mídia pelo gateway, gravada como
 * Message fromMe (o eco do WAHA cai no ramo "já existe" do pipeline, sem duplicar).
 */
export const createWahaSender = (ctx: SenderParams): BotSender => {
  const chatId = ctx.msg.chatId;
  return {
    sendText: async body => {
      await SendWhatsAppMessage({ body, ticket: ctx.ticket });
    },
    sendMedia: async media => {
      const result = await WhatsAppGateway.sendMedia(ctx.whatsapp, chatId, {
        type: media.type,
        url: media.url,
        path: media.path,
        mimetype: media.mimetype,
        caption: media.caption
      });
      // Sem id do gateway, NÃO criamos Message com id artificial: o eco do WAHA (fromMe) grava a mensagem
      // com o id real. Criar com id inventado duplicaria a mídia quando o eco chegasse.
      if (!result.id) return;
      const fileName = media.path ? path.basename(media.path) : media.url ?? null;
      await CreateMessageService({
        messageData: {
          id: result.id,
          ticketId: ctx.ticket.id,
          body: media.caption ?? "",
          fromMe: true,
          read: true,
          mediaType: mediaTypeOf(media.type),
          mediaUrl: fileName,
          ack: 1,
          remoteJid: chatId,
          dataJson: JSON.stringify(result.raw ?? {})
        } as any,
        companyId: ctx.companyId
      });
    },
    startTyping: async () => {
      await WhatsAppGateway.startTyping(ctx.whatsapp, chatId);
    },
    stopTyping: async () => {
      await WhatsAppGateway.stopTyping(ctx.whatsapp, chatId);
    }
  };
};
