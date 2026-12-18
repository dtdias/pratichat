import path from "path";
import fs from "fs";
import { logger } from "../../utils/logger";
import Message from "../../models/Message";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { getIO } from "../../libs/socket";
import WahaClient from "./WahaClient";
import { sanitizeError } from "./safeError";
import {
  applyWahaQrCode,
  getWahaSessionName,
  isWahaBusy,
  runWahaWrite,
  updateWahaSession
} from "./WahaSessionService";
import { shouldIgnoreWebhookStatus } from "./WahaLifecycle";
import { getWahaFailureReason } from "./WahaUtils";
import { processWahaInboundAutomation } from "../TicketServices/WahaInboundAutomationService";

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

const mapAck = (ack?: number): number => {
  if (ack === undefined || ack === null) return 0;
  if (ack <= 0) return 1;
  if (ack === 1) return 2;
  if (ack === 2) return 3;
  if (ack >= 3) return 4;
  return 1;
};

const normalizeChatId = (chatId: string): string => {
  if (chatId.endsWith("@s.whatsapp.net")) {
    return `${chatId.replace("@s.whatsapp.net", "")}@c.us`;
  }
  return chatId;
};

const getChatId = (payload: any): string | null => {
  const rawChatId = payload.fromMe
    ? payload.to
    : payload.from || payload.chatId;
  if (!rawChatId) return null;

  const alternateSender = payload._data?.Info?.SenderAlt;
  const chatId =
    !payload.fromMe && rawChatId.endsWith("@lid") && alternateSender
      ? alternateSender
      : rawChatId;

  return normalizeChatId(chatId);
};

const getMediaFile = async (
  client: WahaClient,
  session: string,
  payload: any
): Promise<{ fileName: string; mediaType: string } | null> => {
  if (!payload.hasMedia || !payload.media?.url) return null;

  fs.mkdirSync(publicFolder, { recursive: true });
  const mediaType = payload.media.mimetype?.split("/")[0] || "document";
  const extension = path.extname(payload.media.filename || "") ||
    `.${payload.media.mimetype?.split("/")[1]?.split(";")[0] || "bin"}`;
  const fileName = `waha-${Date.now()}-${payload.id.replace(/[^a-zA-Z0-9_-]/g, "")}${extension}`;
  await client.downloadMedia(payload.media.url, path.join(publicFolder, fileName));
  return { fileName, mediaType };
};

export const processWahaMessage = async (
  whatsapp: Whatsapp,
  payload: any,
  client = new WahaClient()
): Promise<void> => {
  const id = payload.id;
  const chatId = getChatId(payload);
  if (!id || !chatId || chatId === "status@broadcast") return;

  const existing = await Message.findByPk(id);
  if (existing) return;

  const isGroup = chatId.endsWith("@g.us");
  const contactNumber = isGroup ? chatId : chatId.split("@")[0];
  const name =
    payload.pushName ||
    payload._data?.Info?.PushName ||
    payload._data?.notifyName ||
    contactNumber;

  if (!isGroup && payload.from && payload.from.endsWith("@lid")) {
    const legacyNumber = payload.from.split("@")[0].replace(/[^0-9]/g, "");
    const legacyContact = await Contact.findOne({
      where: { number: legacyNumber, companyId: whatsapp.companyId }
    });
    const normalizedContact = await Contact.findOne({
      where: { number: contactNumber, companyId: whatsapp.companyId }
    });
    if (legacyContact && !normalizedContact) {
      await legacyContact.update({ number: contactNumber, name });
    }
  }

  const contact = await CreateOrUpdateContactService({
    name,
    number: contactNumber,
    isGroup,
    companyId: whatsapp.companyId,
    whatsappId: whatsapp.id
  });
  const ticket = await FindOrCreateTicketService(
    contact,
    whatsapp.id,
    payload.fromMe ? 0 : 1,
    whatsapp.companyId,
    undefined,
    !payload.fromMe
  );
  const media = await getMediaFile(client, getWahaSessionName(whatsapp), payload);
  const body = payload.body || "";

  await ticket.update({ lastMessage: body || (media ? `[${media.mediaType}]` : "") });
  await CreateMessageService({
    companyId: whatsapp.companyId,
    messageData: {
      id,
      ticketId: ticket.id,
      contactId: contact.id,
      body,
      fromMe: Boolean(payload.fromMe),
      read: Boolean(payload.fromMe),
      ack: mapAck(payload.ack),
      mediaType: media?.mediaType,
      mediaUrl: media?.fileName,
      remoteJid: chatId,
      participant: payload.participant,
      dataJson: JSON.stringify(payload)
    } as any
  });

  if (!payload.fromMe) {
    await processWahaInboundAutomation({ whatsapp, ticket, body });
  }
};

export const updateWahaMessageAck = async (
  whatsapp: Whatsapp,
  payload: any
): Promise<void> => {
  const message = await Message.findByPk(payload.id);
  if (!message) return;

  await message.update({ ack: mapAck(payload.ack) });
  getIO()
    .to(message.ticketId.toString())
    .emit(`company-${whatsapp.companyId}-appMessage`, {
      action: "update",
      message
    });
};

export const revokeWahaMessage = async (
  whatsapp: Whatsapp,
  payload: any
): Promise<void> => {
  const messageId = payload.after?.id || payload.before?.id;
  if (!messageId) return;
  const message = await Message.findByPk(messageId);
  if (!message) return;

  await message.update({ isDeleted: true, body: "" });
  getIO()
    .to(message.ticketId.toString())
    .emit(`company-${whatsapp.companyId}-appMessage`, {
      action: "update",
      message
    });
};

export const processWahaWebhook = async (
  whatsapp: Whatsapp,
  event: string,
  payload: any,
  client = new WahaClient()
): Promise<void> => {
  try {
    if (event === "session.status") {
      const status = payload.status as string | undefined;
      const sessionName = getWahaSessionName(whatsapp);
      if (status === "FAILED") {
        logger.error({ session: sessionName, reason: getWahaFailureReason(payload) }, "[WAHA] sessão em FAILED (webhook)");
      }
      // Durante start/reset (ou com monitor vivo), queda/transitório não é gravado: o fluxo decide.
      if (shouldIgnoreWebhookStatus(status, isWahaBusy(whatsapp.id))) {
        logger.info({ session: sessionName, status }, "[WAHA] webhook de queda ignorado: start/reset/monitor em andamento");
        return;
      }
      await runWahaWrite(whatsapp.id, async () => {
        // Instância recarregada: nunca emite um estado (ou QR) antigo.
        const current = (await Whatsapp.findByPk(whatsapp.id)) || whatsapp;
        await updateWahaSession(current, payload);
        if (status === "SCAN_QR_CODE") {
          const qrcode = await client.getQrCode(sessionName);
          // applyWahaQrCode não grava QR vazio nem sobrescreve se a conexão já saiu de qrcode.
          await applyWahaQrCode(whatsapp.id, qrcode);
        }
      });
      return;
    }

    if (event === "message.ack") {
      await updateWahaMessageAck(whatsapp, payload);
      return;
    }

    if (event === "message.revoked") {
      await revokeWahaMessage(whatsapp, payload);
      return;
    }

    // message / message.any / message.edited / call.received: pipeline assíncrono
    // (dispatchWahaEvent → fila wahaInboundQueue → processWahaInboundJob). Não processar aqui.
  } catch (error) {
    // resumo sem config/headers (o erro do axios leva a X-Api-Key); o erro original segue para cima
    logger.error(sanitizeError(error));
    throw error;
  }
};
