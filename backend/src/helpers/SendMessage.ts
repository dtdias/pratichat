import Whatsapp from "../models/Whatsapp";
import GetWhatsappWbot from "./GetWhatsappWbot";
import fs from "fs";
import path from "path";
import mime from "mime-types";

import { getMessageOptions } from "../services/WbotServices/SendWhatsAppMedia";
import {
  getWahaChatId,
  getWahaClient,
  getWahaSessionName,
  isWahaProvider
} from "../services/WahaServices/WahaSessionService";

export type MessageData = {
  number: number | string;
  body: string;
  mediaPath?: string;
  fileName?: string;
};

export const SendMessage = async (
  whatsapp: Whatsapp,
  messageData: MessageData
): Promise<any> => {
  try {
    if (isWahaProvider(whatsapp)) {
      const session = getWahaSessionName(whatsapp);
      const chatId = getWahaChatId(String(messageData.number), false);
      const client = getWahaClient();

      if (messageData.mediaPath) {
        const mimetype = mime.lookup(messageData.mediaPath) || "application/octet-stream";
        const type = mimetype.split("/")[0];
        const input = {
          session,
          chatId,
          file: {
            data: fs.readFileSync(messageData.mediaPath).toString("base64"),
            filename: messageData.fileName || path.basename(messageData.mediaPath),
            mimetype
          },
          caption: messageData.body,
          ...(type === "audio" ? { convert: true } : {})
        };

        if (type === "image") return client.sendImage(input);
        if (type === "video") return client.sendVideo(input);
        if (type === "audio") return client.sendVoice(input);
        return client.sendFile(input);
      }

      return client.sendText({ session, chatId, text: messageData.body });
    }

    const wbot = await GetWhatsappWbot(whatsapp);
    const chatId = `${messageData.number}@s.whatsapp.net`;

    let message;

    if (messageData.mediaPath) {
      const options = await getMessageOptions(
        messageData.fileName,
        messageData.mediaPath,
        messageData.body
      );
      if (options) {
        const body = fs.readFileSync(messageData.mediaPath);
        message = await wbot.sendMessage(chatId, {
          ...options
        });
      }
    } else {
      const body = `\u200e ${messageData.body}`;
      message = await wbot.sendMessage(chatId, { text: body });
    }

    return message;
  } catch (err: any) {
    throw new Error(err);
  }
};
