/**
 * DTO neutro de entrada: o pipeline (InboundMessageService) não conhece o formato do WAHA.
 * O mapper de cada provider converte o payload para estes tipos.
 */

export interface InboundMedia {
  url?: string;
  mimetype?: string;
  filename?: string;
}

export interface InboundLocation {
  latitude: string;
  longitude: string;
  name?: string;
  address?: string;
}

export interface InboundMessage {
  /** id da mensagem no provider (chave de dedup e de Message.id) */
  id: string;
  /** JID do chat (contato ou grupo) normalizado: 5511…@c.us, …@g.us */
  chatId: string;
  fromMe: boolean;
  /** texto ou legenda; para localização/vCard, o corpo no formato do frontend */
  body: string;
  /** mediaType compatível com o frontend (image, video, audio, application, stickerMessage, locationMessage, contactMessage, contactsArrayMessage) ou null para texto */
  mediaType: string | null;
  hasMedia: boolean;
  media?: InboundMedia;
  location?: InboundLocation;
  vcards?: string[];
  /** id da mensagem citada (replyTo) */
  quotedId: string | null;
  pushName: string | null;
  /** autor dentro de grupo */
  participant: string | null;
  isGroup: boolean;
  timestamp: number;
  ack: number;
  /** payload original do provider (gravado em dataJson; enviado no campo raw das integrações na 2b) */
  raw: unknown;
}

export interface InboundEdit {
  /** id da mensagem original que foi editada */
  targetId: string;
  body: string;
  chatId: string;
  raw: unknown;
}

export interface InboundCall {
  id: string;
  /** JID de quem ligou */
  from: string;
  isVideo: boolean;
  isGroup: boolean;
  timestamp: number;
  raw: unknown;
}
