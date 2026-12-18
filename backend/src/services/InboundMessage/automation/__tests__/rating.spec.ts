import UserRating from "../../../../models/UserRating";
import SendWhatsAppMessage from "../../../WbotServices/SendWhatsAppMessage";
import ShowWhatsAppService from "../../../WhatsappService/ShowWhatsAppService";
import { handleRatingReply, isRatingPending, parseRating } from "../rating";

jest.mock("../../../../models/UserRating", () => ({ __esModule: true, default: { create: jest.fn(async () => ({})) } }));
jest.mock("../../../WbotServices/SendWhatsAppMessage", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));
jest.mock("../../../WhatsappService/ShowWhatsAppService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ complationMessage: "Obrigado pelo contato" }))
}));
jest.mock("../../../../helpers/Mustache", () => ({ __esModule: true, default: (b: string) => b }));
jest.mock("../../../../libs/socket", () => {
  const chain: any = { to: () => chain, emit: () => undefined };
  return { getIO: () => chain };
});

const create = UserRating.create as unknown as jest.Mock;
const send = SendWhatsAppMessage as unknown as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("parseRating / isRatingPending", () => {
  it("só um dígito de 1 a 5 (espaços à volta) é nota", () => {
    expect(parseRating("2")).toBe(2);
    expect(parseRating(" 3 ")).toBe(3);
    expect(parseRating("1")).toBe(1);
    expect(parseRating("5")).toBe(5);
  });

  it("qualquer outra resposta não é nota (mudança em relação ao legado, que usava parseFloat)", () => {
    for (const body of ["2 ótimo", "1.5", "7", "0", "10", "oi", "", "2a", "-1"]) {
      expect(parseRating(body)).toBeNull();
    }
  });

  it("pendente só com usuário atribuído e pedido de avaliação enviado", () => {
    expect(isRatingPending(null)).toBe(false);
    expect(isRatingPending({ userId: null, ratingAt: new Date() } as any)).toBe(false);
    expect(isRatingPending({ userId: 3, ratingAt: null } as any)).toBe(false);
    expect(isRatingPending({ userId: 3, ratingAt: new Date() } as any)).toBe(true);
  });
});

describe("handleRatingReply", () => {
  const ticket: any = { id: 7, companyId: 4, whatsappId: 12, queueId: 2, contact: {}, update: jest.fn(async () => ({})) };
  const tracking: any = { ticketId: 7, companyId: 4, userId: 3, update: jest.fn(async () => ({})) };

  it("resposta inválida: não é avaliação (não grava nada, não fecha)", async () => {
    expect(await handleRatingReply(ticket, tracking, "oi, tudo bem?")).toBe(false);
    expect(create).not.toHaveBeenCalled();
    expect(ticket.update).not.toHaveBeenCalled();
  });

  it("resposta válida: grava a nota, envia o encerramento e fecha o ticket", async () => {
    expect(await handleRatingReply(ticket, tracking, "2")).toBe(true);
    expect(create).toHaveBeenCalledWith({ ticketId: 7, companyId: 4, userId: 3, rate: 2 });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ ticket }));
    expect((send.mock.calls[0][0] as any).body).toContain("Obrigado pelo contato");
    expect(ticket.update).toHaveBeenCalledWith(expect.objectContaining({ status: "closed", userId: null, queueId: null }));
    expect(tracking.update).toHaveBeenCalledWith(expect.objectContaining({ rated: true }));
  });

  it("'7' e '0' não são avaliação (fora de 1..5): seguem o fluxo, sem gravar", async () => {
    expect(await handleRatingReply(ticket, tracking, "7")).toBe(false);
    expect(await handleRatingReply(ticket, tracking, "0")).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it("sem mensagem de encerramento configurada: não envia", async () => {
    (ShowWhatsAppService as unknown as jest.Mock).mockResolvedValueOnce({ complationMessage: null });
    await handleRatingReply(ticket, tracking, "3");
    expect(send).not.toHaveBeenCalled();
  });
});
