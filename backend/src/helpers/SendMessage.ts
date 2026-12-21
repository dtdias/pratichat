import Whatsapp from "../models/Whatsapp";
import fs from "fs";
import path from "path";
import mime from "mime-types";

import {
  getWahaChatId,
  getWahaClient,
  getWahaSessionName,
  requireWahaConnection
} from "../services/WahaServices/WahaSessionService";

export type MessageData = {
  number: number | string;
  body: string;
  mediaPath?: string;
  fileName?: string;
};

/** Envio pela API externa, fila e agendadas: só WAHA. Conexão legada → "conexão legada: migre para WAHA". */
export const SendMessage = async (
  whatsapp: Whatsapp,
  messageData: MessageData
): Promise<any> => {
  requireWahaConnection(whatsapp);
  try {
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

      if (type === "image") return await client.sendImage(input);
      if (type === "video") return await client.sendVideo(input);
      if (type === "audio") return await client.sendVoice(input);
      return await client.sendFile(input);
    }

    return await client.sendText({ session, chatId, text: messageData.body });
  } catch (err: any) {
    throw new Error(err);
  }
};
