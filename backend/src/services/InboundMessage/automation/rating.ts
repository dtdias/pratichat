import moment from "moment";
import { getIO } from "../../../libs/socket";
import Ticket from "../../../models/Ticket";
import TicketTraking from "../../../models/TicketTraking";
import UserRating from "../../../models/UserRating";
import ShowWhatsAppService from "../../WhatsappService/ShowWhatsAppService";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import formatBody from "../../../helpers/Mustache";
import { LRM } from "./menus";

/**
 * Avaliação do atendimento (implementação única do pipeline). Substitui a cópia do WAHA
 * (WahaInboundAutomationService, removida) e a do listener do Baileys (que continua como estava).
 *
 * Pedido de avaliação: enviado pelo fechamento do ticket (UpdateTicketService, `userRating`).
 * Aqui só se trata a RESPOSTA. Resposta numérica: grava UserRating (1..5), fecha o ticket e
 * envia a mensagem de encerramento. Resposta não numérica: não é avaliação; a mensagem segue o fluxo.
 */

export const isRatingPending = (ticketTraking: TicketTraking | null): boolean =>
  !!ticketTraking && ticketTraking.userId !== null && ticketTraking.ratingAt !== null;

/**
 * Nota da resposta: SÓ um dígito de 1 a 5 (com espaços opcionais). "2" → 2; "2 ótimo", "1.5", "7",
 * "oi" → null (não é avaliação). Mudança em relação ao legado, que usava parseFloat (aceitava "2 ótimo"
 * e "7", com clamp).
 */
export const parseRating = (body: string): number | null => {
  const m = /^\s*([1-5])\s*$/.exec(String(body ?? ""));
  return m ? Number(m[1]) : null;
};

/** Trata a resposta de avaliação. Retorna true se a mensagem foi consumida como avaliação. */
export const handleRatingReply = async (
  ticket: Ticket,
  ticketTraking: TicketTraking,
  body: string
): Promise<boolean> => {
  const rate = parseRating(body);
  if (rate === null) return false;

  const { complationMessage } = await ShowWhatsAppService(ticket.whatsappId, ticket.companyId);

  await UserRating.create({
    ticketId: ticketTraking.ticketId,
    companyId: ticketTraking.companyId,
    userId: ticketTraking.userId,
    rate: Math.min(Math.max(rate, 1), 5)
  });

  if (complationMessage) {
    await SendWhatsAppMessage({
      body: formatBody(`${LRM}${complationMessage}`, ticket.contact),
      ticket
    });
  }

  await ticketTraking.update({ finishedAt: moment().toDate(), rated: true });
  await ticket.update({
    queueId: null,
    chatbot: null,
    queueOptionId: null,
    userId: null,
    status: "closed"
  });

  const io = getIO();
  io.to(`company-${ticket.companyId}-open`)
    .to(`queue-${ticket.queueId}-open`)
    .to(ticket.id.toString())
    .emit(`company-${ticket.companyId}-ticket`, { action: "delete", ticket, ticketId: ticket.id });
  io.to(`company-${ticket.companyId}-closed`)
    .to(ticket.id.toString())
    .emit(`company-${ticket.companyId}-ticket`, { action: "update", ticket, ticketId: ticket.id });

  return true;
};
