import moment from "moment";
import { Op } from "sequelize";
import { getIO } from "../../libs/socket";
import Message from "../../models/Message";
import Queue from "../../models/Queue";
import Setting from "../../models/Setting";
import Ticket from "../../models/Ticket";
import TicketTraking from "../../models/TicketTraking";
import UserRating from "../../models/UserRating";
import Whatsapp from "../../models/Whatsapp";
import VerifyCurrentSchedule from "../CompanyService/VerifyCurrentSchedule";
import ShowWhatsAppService from "../WhatsappService/ShowWhatsAppService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import formatBody from "../../helpers/Mustache";

const sendRating = async (
  ticket: Ticket,
  ticketTraking: TicketTraking,
  body: string
): Promise<boolean> => {
  const rate = Number.parseFloat(body);
  if (!Number.isFinite(rate)) return false;

  const { complationMessage } = await ShowWhatsAppService(
    ticket.whatsappId,
    ticket.companyId
  );

  await UserRating.create({
    ticketId: ticketTraking.ticketId,
    companyId: ticketTraking.companyId,
    userId: ticketTraking.userId,
    rate: Math.min(Math.max(rate, 1), 5)
  });

  if (complationMessage) {
    await SendWhatsAppMessage({
      body: formatBody(`\u200e${complationMessage}`, ticket.contact),
      ticket
    });
  }

  await ticketTraking.update({
    finishedAt: moment().toDate(),
    rated: true
  });
  await ticket.update({
    queueId: null,
    chatbot: null,
    queueOptionId: null,
    userId: null,
    status: "closed"
  });

  getIO()
    .to(`company-${ticket.companyId}-open`)
    .to(`queue-${ticket.queueId}-open`)
    .to(ticket.id.toString())
    .emit(`company-${ticket.companyId}-ticket`, {
      action: "delete",
      ticket,
      ticketId: ticket.id
    });

  getIO()
    .to(`company-${ticket.companyId}-closed`)
    .to(ticket.id.toString())
    .emit(`company-${ticket.companyId}-ticket`, {
      action: "update",
      ticket,
      ticketId: ticket.id
    });

  return true;
};

const sendGreeting = async (
  ticket: Ticket,
  whatsapp: Whatsapp
): Promise<boolean> => {
  if (ticket.userId || ticket.isGroup || !whatsapp.greetingMessage) return false;

  const previous = await Message.findOne({
    where: {
      ticketId: ticket.id,
      fromMe: true,
      body: { [Op.like]: `%${whatsapp.greetingMessage}%` }
    }
  });
  if (previous) return false;

  await SendWhatsAppMessage({
    body: formatBody(whatsapp.greetingMessage, ticket.contact),
    ticket
  });
  return true;
};

const isOutsideQueueSchedule = async (queueId: number): Promise<boolean> => {
  const queue = await Queue.findByPk(queueId);
  const schedules = (queue as any)?.schedules;
  if (!Array.isArray(schedules)) return false;

  const now = moment();
  const weekday = now.format("dddd").toLowerCase();
  const schedule = schedules.find(
    (item: any) =>
      item.weekdayEn === weekday && item.startTime && item.endTime
  );
  if (!schedule) return false;

  const startTime = moment(schedule.startTime, "HH:mm");
  const endTime = moment(schedule.endTime, "HH:mm");
  return now.isBefore(startTime) || now.isAfter(endTime);
};

const sendOutOfHours = async (
  ticket: Ticket,
  whatsapp: Whatsapp
): Promise<boolean> => {
  const scheduleType = await Setting.findOne({
    where: { companyId: ticket.companyId, key: "scheduleType" }
  });
  if (!scheduleType) return false;

  if (scheduleType.value === "company") {
    const currentSchedule = await VerifyCurrentSchedule(ticket.companyId);
    if (currentSchedule && currentSchedule.inActivity === false && whatsapp.outOfHoursMessage) {
      await SendWhatsAppMessage({
        body: formatBody(whatsapp.outOfHoursMessage, ticket.contact),
        ticket
      });
      return true;
    }
  }

  if (
    scheduleType.value === "queue" &&
    ticket.queueId &&
    await isOutsideQueueSchedule(ticket.queueId)
  ) {
    const queue = await Queue.findByPk(ticket.queueId);
    if (queue?.outOfHoursMessage) {
      await SendWhatsAppMessage({
        body: formatBody(queue.outOfHoursMessage, ticket.contact),
        ticket
      });
      return true;
    }
  }

  return false;
};

export const processWahaInboundAutomation = async ({
  whatsapp,
  ticket,
  body
}: {
  whatsapp: Whatsapp;
  ticket: Ticket;
  body: string;
}): Promise<void> => {
  const ticketTraking = await TicketTraking.findOne({
    where: { ticketId: ticket.id, finishedAt: null }
  });

  if (
    ticketTraking &&
    ticketTraking.userId !== null &&
    ticketTraking.ratingAt !== null
  ) {
    if (await sendRating(ticket, ticketTraking, body)) return;
  }

  if (await sendOutOfHours(ticket, whatsapp)) return;
  await sendGreeting(ticket, whatsapp);
};
