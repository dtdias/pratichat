import { handle } from "../WahaWebhookController";
import { findWahaConnectionBySession } from "../../services/WahaServices/wahaConnectionIndex";
import { dispatchWahaEvent } from "../../services/WahaServices/wahaInboundProcessor";
import { processWahaWebhook } from "../../services/WahaServices/WahaMessageService";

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
const req = (body: any, headers: Record<string, string> = {}) => ({
  body,
  header: (name: string) => headers[name]
});

const whatsapp = { id: 12, companyId: 4, provider: "waha" };
const find = findWahaConnectionBySession as unknown as jest.Mock;
const dispatch = dispatchWahaEvent as unknown as jest.Mock;
const inline = processWahaWebhook as unknown as jest.Mock;

const OLD_ENV = process.env;
beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...OLD_ENV };
  delete process.env.WAHA_WEBHOOK_SECRET;
  find.mockResolvedValue(whatsapp);
  dispatch.mockResolvedValue("queued");
});
afterAll(() => {
  process.env = OLD_ENV;
});

describe("webhook WAHA: validação", () => {
  it("segredo errado: 401 sem processar", async () => {
    process.env.WAHA_WEBHOOK_SECRET = "certo";
    const res = reply();
    await handle(req({ event: "message", session: "s" }, { "X-WAHA-Webhook-Secret": "errado" }) as any, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("evento sem event/session: 400", async () => {
    const res = reply();
    await handle(req({ event: "message" }) as any, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("sessão sem conexão no banco: 404", async () => {
    find.mockResolvedValue(undefined);
    const res = reply();
    await handle(req({ event: "message", session: "pratichat-9-9", payload: {} }) as any, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe("webhook WAHA: resposta rápida e despacho", () => {
  it("mensagem: enfileira e responde 200 sem processar inline", async () => {
    const res = reply();
    await handle(req({ id: "EV-9", event: "message", session: "pratichat-4-12", payload: { id: "M1" } }) as any, res);
    expect(find).toHaveBeenCalledWith("pratichat-4-12");
    expect(dispatch).toHaveBeenCalledWith(12, "message", { id: "M1" }, "EV-9");
    expect(inline).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("session.status: segue inline (processWahaWebhook)", async () => {
    dispatch.mockResolvedValue("inline");
    const res = reply();
    await handle(req({ id: "EV-10", event: "session.status", session: "pratichat-4-12", payload: { status: "WORKING" } }) as any, res);
    expect(inline).toHaveBeenCalledWith(whatsapp, "session.status", { status: "WORKING" });
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
