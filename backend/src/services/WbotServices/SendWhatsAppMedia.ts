import { WAMessage } from "@whiskeysockets/baileys";
import * as Sentry from "@sentry/node";
import fs from "fs";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import formatBody from "../../helpers/Mustache";
import {
  getWahaChatId,
  getWahaClient,
  getWahaSessionName,
  requireWahaConnection
} from "../WahaServices/WahaSessionService";
import { resolveWahaContactNumber } from "./SendWhatsAppMessage";
import { attachCause, sanitizeError, toSentryError } from "../WahaServices/safeError";
import { logger } from "../../utils/logger";

interface Request {
  media: Express.Multer.File;
  ticket: Ticket;
  body?: string;
}

/**
 * Envio de mídia de atendimento pelo WAHA (imagem, vídeo, áudio como voz com convert, documento).
 * Conexão que não é WAHA: erro "conexão legada: migre para WAHA" (etapa 4, sem fallback).
 */
const SendWhatsAppMedia = async ({
  media,
  ticket,
  body
}: Request): Promise<WAMessage> => {
  requireWahaConnection(ticket.whatsapp as any);
  try {
    const typeMessage = media.mimetype.split("/")[0];
    const bodyMessage = formatBody(body, ticket.contact);
    const contactNumber = await resolveWahaContactNumber(ticket);
    const input = {
      session: getWahaSessionName(ticket.whatsapp as any),
      chatId: getWahaChatId(contactNumber, ticket.isGroup),
      file: {
        data: fs.readFileSync(media.path).toString("base64"),
        filename: media.originalname,
        mimetype: media.mimetype
      },
      caption: bodyMessage,
      ...(media.mimetype.startsWith("audio/") ? { convert: true } : {})
    };
    const client = getWahaClient();
    const sentMessage = typeMessage === "image"
      ? await client.sendImage(input)
      : typeMessage === "video"
        ? await client.sendVideo(input)
        : typeMessage === "audio"
          ? await client.sendVoice(input)
          : await client.sendFile(input);

    await ticket.update({ lastMessage: bodyMessage || `[${typeMessage}]` });
    return sentMessage as WAMessage;
  } catch (err) {
    // WAHA: o erro do axios leva config.headers (X-Api-Key). Só o resumo vai a log e Sentry.
    Sentry.captureException(toSentryError(err));
    logger.error(sanitizeError(err), "[WAHA] falha ao enviar mídia");
    // cause NÃO enumerável (fora de JSON e logs); o classificador de retry lê error.cause
    throw attachCause(new AppError("ERR_SENDING_WAPP_MSG"), err);
  }
};

export default SendWhatsAppMedia;
