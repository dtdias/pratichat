import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import { InboundMessage } from "../types";
import type { StepStore } from "../automation/steps";

/**
 * Bots de entrada (etapa 3a: OpenAI e Typebot). Falam com o cliente só por este sender, que é o único
 * ponto que conhece o provider (WAHA hoje). Nada aqui importa Baileys nem chama APIs externas direto.
 */

export interface BotMedia {
  type: "image" | "audio" | "voice" | "document";
  /** URL pública (ex.: mídia do Typebot) */
  url?: string;
  /** arquivo local (ex.: resposta em áudio gerada pelo TTS) */
  path?: string;
  mimetype: string;
  caption?: string;
}

export interface BotSender {
  sendText(body: string): Promise<void>;
  sendMedia(media: BotMedia): Promise<void>;
  startTyping(): Promise<void>;
  stopTyping(): Promise<void>;
}

export interface BotContact {
  id: number;
  name: string | null;
  number: string;
  isGroup: boolean;
}

export interface BotContext {
  companyId: number;
  whatsapp: Whatsapp;
  ticket: Ticket;
  contact: BotContact;
  msg: InboundMessage;
  sender: BotSender;
  /** marcadores por etapa da mensagem (retry seguro dos bots) */
  steps: StepStore;
}
