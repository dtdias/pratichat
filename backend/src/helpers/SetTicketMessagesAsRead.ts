import { getIO } from "../libs/socket";
import Message from "../models/Message";
import Ticket from "../models/Ticket";
import { logger } from "../utils/logger";
import {
  getWahaChatId,
  getWahaClient,
  getWahaSessionName,
  requireWahaConnection
} from "../services/WahaServices/WahaSessionService";

/** Marca como lida pelo WAHA (sendSeen). Conexão legada: aviso no log e nada é marcado (etapa 4). */
const SetTicketMessagesAsRead = async (ticket: Ticket): Promise<void> => {
  await ticket.update({ unreadMessages: 0 });

  try {
    requireWahaConnection(ticket.whatsapp as any);
    await getWahaClient().sendSeen(
      getWahaSessionName(ticket.whatsapp as any),
      getWahaChatId(ticket.contact.number, ticket.isGroup)
    );
    await Message.update(
      { read: true },
      { where: { ticketId: ticket.id, read: false } }
    );
  } catch (err) {
    // AppError não é instância de Error: a mensagem sai de .message (senão o log vira [object Object])
    logger.warn(
      `Could not mark messages as read. Maybe whatsapp session disconnected? Err: ${(err as any)?.message ?? err}`
    );
  }

  const io = getIO();
  io.to(`company-${ticket.companyId}-mainchannel`).emit(`company-${ticket.companyId}-ticket`, {
    action: "updateUnread",
    ticketId: ticket.id
  });
};

export default SetTicketMessagesAsRead;
