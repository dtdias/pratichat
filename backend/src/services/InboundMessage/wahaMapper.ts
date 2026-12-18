import { InboundCall, InboundEdit, InboundLocation, InboundMessage } from "./types";

// Mapeia o payload do WAHA (schema WAMessage / WAMessageEditedBody / CallData do OpenAPI gows-2026.11.1)
// para o DTO neutro. Funções puras: sem banco, sem rede.

export const mapWahaAck = (ack?: number): number => {
  if (ack === undefined || ack === null) return 0;
  if (ack <= 0) return 1;
  if (ack === 1) return 2;
  if (ack === 2) return 3;
  if (ack >= 3) return 4;
  return 1;
};

const normalizeJid = (jid: string): string =>
  jid.endsWith("@s.whatsapp.net") ? `${jid.replace("@s.whatsapp.net", "")}@c.us` : jid;

/** Chat do evento: em mensagem enviada por mim é o destinatário (to); senão, o remetente (from). */
export const resolveWahaChatId = (payload: any): string | null => {
  const raw = payload?.fromMe ? payload?.to : payload?.from || payload?.chatId;
  if (!raw) return null;
  const alternate = payload?._data?.Info?.SenderAlt;
  const chat = !payload?.fromMe && String(raw).endsWith("@lid") && alternate ? alternate : raw;
  return normalizeJid(String(chat));
};

/** Tipo de mídia no formato que o frontend já usa (image/video/audio/application). */
export const mediaTypeFromMime = (mimetype?: string): string => {
  const top = (mimetype || "").split("/")[0];
  if (top === "image" || top === "video" || top === "audio") return top;
  return "application";
};

export const buildLocationBody = (location: InboundLocation): string => {
  const { latitude, longitude } = location;
  const url = `https://maps.google.com/maps?q=${latitude}%2C${longitude}&z=17&hl=pt-BR`;
  return `|${url}|${latitude}, ${longitude} `;
};

export const mapWahaMessage = (payload: any): InboundMessage | null => {
  const id: string | undefined = payload?.id;
  const chatId = resolveWahaChatId(payload);
  if (!id || !chatId) return null;

  const fromMe = Boolean(payload.fromMe);
  const isGroup = chatId.endsWith("@g.us");
  const participant: string | null = payload.participant || payload.author || null;
  const pushName: string | null =
    payload.pushName || payload._data?.Info?.PushName || payload._data?.notifyName || null;
  const hasMedia = Boolean(payload.hasMedia);
  const isSticker = Boolean(payload._data?.message?.stickerMessage);

  let body: string = payload.body || "";
  let mediaType: string | null = null;
  let media: InboundMessage["media"];
  let location: InboundLocation | undefined;
  let vcards: string[] | undefined;

  if (payload.location && payload.location.latitude !== undefined && payload.location.longitude !== undefined) {
    location = {
      latitude: String(payload.location.latitude),
      longitude: String(payload.location.longitude),
      name: payload.location.name,
      address: payload.location.address
    };
    mediaType = "locationMessage";
    body = buildLocationBody(location);
  } else if (Array.isArray(payload.vCards) && payload.vCards.length > 0) {
    vcards = payload.vCards.map(String);
    if (vcards.length === 1) {
      mediaType = "contactMessage";
      body = vcards[0];
    } else {
      mediaType = "contactsArrayMessage";
      body = "varios contatos";
    }
  } else if (isSticker) {
    mediaType = "stickerMessage";
    body = body || "sticker";
  } else if (hasMedia) {
    mediaType = mediaTypeFromMime(payload.media?.mimetype);
    if (payload.media?.url) {
      media = {
        url: payload.media.url,
        mimetype: payload.media.mimetype,
        filename: payload.media.filename
      };
    }
  }

  return {
    id,
    chatId,
    fromMe,
    body,
    mediaType,
    hasMedia,
    media,
    location,
    vcards,
    quotedId: payload.replyTo?.id ?? null,
    pushName,
    participant,
    isGroup,
    timestamp: Number(payload.timestamp) || Math.floor(Date.now() / 1000),
    ack: mapWahaAck(payload.ack),
    raw: payload
  };
};

export const mapWahaEdit = (payload: any): InboundEdit | null => {
  const targetId: string | undefined = payload?.editedMessageId || payload?.id;
  const chatId = resolveWahaChatId(payload);
  if (!targetId || !chatId) return null;
  return {
    targetId,
    body: payload.body || "",
    chatId,
    raw: payload
  };
};

export const mapWahaCall = (payload: any): InboundCall | null => {
  if (!payload?.id) return null;
  const from: string | undefined = payload.from;
  if (!from) return null;
  return {
    id: String(payload.id),
    from: normalizeJid(from),
    isVideo: Boolean(payload.isVideo),
    isGroup: Boolean(payload.isGroup),
    timestamp: Number(payload.timestamp) || Math.floor(Date.now() / 1000),
    raw: payload
  };
};
