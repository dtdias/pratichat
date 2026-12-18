import moment from "moment";
import { Op } from "sequelize";
import { getIO } from "../../libs/socket";
import Campaign from "../../models/Campaign";
import CampaignShipping from "../../models/CampaignShipping";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import { campaignQueue, parseToMilliseconds, randomValue } from "../../queues";

/**
 * Compartilhado entre o Baileys (wbotMessageListener) e o pipeline WAHA (InboundMessageService).
 * Mesmo código, mesmo resultado nos dois caminhos.
 */

/** Resposta de contato a uma campanha em andamento: confirma o envio e reenfileira o disparo. */
export const confirmCampaignReply = async (number: string, companyId: number): Promise<void> => {
  const campaigns = await Campaign.findAll({
    where: { companyId, status: "EM_ANDAMENTO", confirmation: true }
  });
  if (!campaigns) return;

  const ids = campaigns.map(c => c.id);
  const campaignShipping = await CampaignShipping.findOne({
    where: { campaignId: { [Op.in]: ids }, number, confirmation: null }
  });
  if (!campaignShipping) return;

  await campaignShipping.update({
    confirmedAt: moment(),
    confirmation: true
  });
  await campaignQueue.add(
    "DispatchCampaign",
    {
      campaignShippingId: campaignShipping.id,
      campaignId: campaignShipping.campaignId
    },
    {
      delay: parseToMilliseconds(randomValue(0, 10))
    }
  );
};

/** Mensagem enviada por mim com marcador de campanha (‌) fecha o ticket. */
export const closeTicketOnCampaignMarker = async (
  messageId: string,
  body: string,
  companyId: number
): Promise<void> => {
  const isCampaign = /‌/.test(body || "");
  if (!isCampaign) return;

  const io = getIO();
  const messageRecord = await Message.findOne({
    where: { id: messageId, companyId }
  });
  if (!messageRecord) return;

  const ticket = await Ticket.findByPk(messageRecord.ticketId);
  if (!ticket) return;
  await ticket.update({ status: "closed" });

  io.to(`company-${ticket.companyId}-open`)
    .to(`queue-${ticket.queueId}-open`)
    .emit(`company-${ticket.companyId}-ticket`, {
      action: "delete",
      ticket,
      ticketId: ticket.id
    });

  io.to(`company-${ticket.companyId}-${ticket.status}`)
    .to(`queue-${ticket.queueId}-${ticket.status}`)
    .to(ticket.id.toString())
    .emit(`company-${ticket.companyId}-ticket`, {
      action: "update",
      ticket,
      ticketId: ticket.id
    });
};
