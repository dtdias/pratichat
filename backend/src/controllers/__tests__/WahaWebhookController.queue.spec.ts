import { handle } from "../WahaWebhookController";
import { findWahaConnectionBySession } from "../../services/WahaServices/wahaConnectionIndex";
import { dispatchWahaEvent } from "../../services/WahaServices/wahaInboundProcessor";
import { processWahaWebhook } from "../../services/WahaServices/WahaMessageService";
import { logger } from "../../utils/logger";

jest.mock("../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../services/WahaServices/wahaConnectionIndex", () => ({
  findWahaConnectionBySession: jest.fn()
}));
jest.mock("../../services/WahaServices/wahaInboundProcessor", () => ({
  dispatchWahaEvent: jest.fn()
}));
jest.mock("../../services/WahaServices/WahaMessageService", () => ({
  processWahaWebhook: jest.fn()
}));

const reply = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};
const req = (body: any) => ({ body, header: () => undefined });

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.WAHA_WEBHOOK_SECRET;
  (findWahaConnectionBySession as unknown as jest.Mock).mockResolvedValue({ id: 12, companyId: 4 });
});

describe("webhook WAHA: fila indisponível (Redis parado ou lento)", () => {
  it("enfileiramento que estoura o timeout: responde 503 para o WAHA reentregar, com log error sem segredos", async () => {
    (dispatchWahaEvent as unknown as jest.Mock).mockRejectedValue(new Error("timeout de 3000 ms ao enfileirar"));
    const res = reply();

    await handle(req({ id: "EV-503", event: "message.any", session: "pratichat-4-12", payload: { id: "M1", body: "conteúdo" } }) as any, res);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({ error: "Inbound queue unavailable, retry later" });
    expect(processWahaWebhook).not.toHaveBeenCalled();
    const logged = JSON.stringify((logger.error as unknown as jest.Mock).mock.calls);
    expect(logged).toContain("waha_webhook_503");
    expect(logged).toContain("EV-503");
    expect(logged).not.toContain("conteúdo");
  });

  it("evento que não vai para a fila (session.status) não é afetado pela fila: 200", async () => {
    (dispatchWahaEvent as unknown as jest.Mock).mockResolvedValue("inline");
    const res = reply();
    await handle(req({ id: "EV-S", event: "session.status", session: "pratichat-4-12", payload: { status: "WORKING" } }) as any, res);
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
