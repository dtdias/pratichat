import { Op } from "sequelize";
import Campaign from "../../../models/Campaign";
import CampaignShipping from "../../../models/CampaignShipping";
import Message from "../../../models/Message";
import Ticket from "../../../models/Ticket";
import { campaignQueue } from "../../../queues";
import { closeTicketOnCampaignMarker, confirmCampaignReply } from "../campaignReply";

const emit = jest.fn();
jest.mock("../../../libs/socket", () => {
  const chain = (): any => ({ to: chain, emit: (...args: any[]) => mockEmit(...args) });
  return { getIO: () => ({ to: chain }) };
});
const mockEmit = (...args: any[]) => emit(...args);
jest.mock("../../../models/Campaign", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/CampaignShipping", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Message", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../queues", () => ({
  campaignQueue: { add: jest.fn() },
  parseToMilliseconds: jest.fn(() => 0),
  randomValue: jest.fn(() => 0)
}));

const m = (fn: unknown) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  m(Campaign.findAll).mockReset();
  m(CampaignShipping.findOne).mockReset();
  m(Message.findOne).mockReset();
  m(Ticket.findByPk).mockReset();
});

describe("confirmCampaignReply (resposta do contato)", () => {
  it("sem campanha em andamento: não faz nada", async () => {
    m(Campaign.findAll).mockResolvedValue([]);
    m(CampaignShipping.findOne).mockResolvedValue(null);
    await confirmCampaignReply("5511999990000", 4);
    expect(campaignQueue.add).not.toHaveBeenCalled();
  });

  it("envio pendente do número: confirma e reenfileira o disparo", async () => {
    m(Campaign.findAll).mockResolvedValue([{ id: 7 }]);
    const shipping = { id: 33, campaignId: 7, update: jest.fn() };
    m(CampaignShipping.findOne).mockResolvedValue(shipping);

    await confirmCampaignReply("5511999990000", 4);

    expect(CampaignShipping.findOne).toHaveBeenCalledWith({
      where: { campaignId: { [Op.in]: [7] }, number: "5511999990000", confirmation: null }
    });
    expect(shipping.update).toHaveBeenCalledWith(expect.objectContaining({ confirmation: true }));
    expect(campaignQueue.add).toHaveBeenCalledWith(
      "DispatchCampaign",
      { campaignShippingId: 33, campaignId: 7 },
      expect.objectContaining({ delay: 0 })
    );
  });
});

describe("closeTicketOnCampaignMarker (mensagem minha com marcador)", () => {
  it("sem marcador: não consulta nem fecha", async () => {
    await closeTicketOnCampaignMarker("M1", "olá", 4);
    expect(Message.findOne).not.toHaveBeenCalled();
  });

  it("com marcador e mensagem existente: fecha o ticket e emite", async () => {
    m(Message.findOne).mockResolvedValue({ ticketId: 77 });
    const ticket = { id: 77, companyId: 4, queueId: null, status: "open", update: jest.fn() };
    m(Ticket.findByPk).mockResolvedValue(ticket);

    await closeTicketOnCampaignMarker("M1", "‌ola", 4);

    expect(ticket.update).toHaveBeenCalledWith({ status: "closed" });
    expect(emit).toHaveBeenCalledWith("company-4-ticket", expect.objectContaining({ action: "update" }));
  });

  it("mensagem não encontrada: não quebra (o Baileys lançava aqui)", async () => {
    m(Message.findOne).mockResolvedValue(null);
    await expect(closeTicketOnCampaignMarker("M9", "‌ola", 4)).resolves.toBeUndefined();
    expect(Ticket.findByPk).not.toHaveBeenCalled();
  });
});
