import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import {
  getWahaChatId,
  getWahaClient,
  getWahaSessionName,
  requireWahaConnection
} from "../WahaServices/WahaSessionService";

/** Exclusão para todos pelo WAHA. Conexão legada → "conexão legada: migre para WAHA" (etapa 4). */
const DeleteWhatsAppMessage = async (messageId: string): Promise<Message> => {
  const message = await Message.findByPk(messageId, {
    include: [
      {
        model: Ticket,
        as: "ticket",
        include: ["contact", "whatsapp"]
      }
    ]
  });

  if (!message) {
    throw new AppError("No message found with this ID.");
  }

  const { ticket } = message;
  requireWahaConnection(ticket.whatsapp as any);

  try {
    await getWahaClient().deleteMessage(
      getWahaSessionName(ticket.whatsapp as any),
      getWahaChatId(ticket.contact.number, ticket.isGroup),
      message.id
    );
    await message.update({ isDeleted: true });
    return message;
  } catch (err) {
    throw new AppError("ERR_DELETE_WAPP_MSG");
  }
};

export default DeleteWhatsAppMessage;
