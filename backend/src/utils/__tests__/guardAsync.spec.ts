import * as Sentry from "@sentry/node";
import { logger } from "../logger";
import { runGuarded } from "../guardAsync";

const API_KEY_TEST = "TEST-KEY-nao-vazar-guard-8812";

jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

const wahaFailure = () =>
  Object.assign(new Error("Request failed with status code 503"), {
    code: "ERR_BAD_RESPONSE",
    response: { status: 503, data: {} },
    config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://waha/api/sendText" }
  });

describe("runGuarded: rejeição não escapa e não vaza a chave", () => {
  beforeEach(() => jest.clearAllMocks());

  it("resolve (não relança) mesmo com erro do axios e registra só o resumo", async () => {
    await expect(runGuarded("cron-x", () => Promise.reject(wahaFailure()))).resolves.toBeUndefined();

    const logged = JSON.stringify((logger.error as unknown as jest.Mock).mock.calls);
    expect(logged).toContain("cron-x");
    expect(logged).toContain("ERR_BAD_RESPONSE");
    expect(logged).not.toContain(API_KEY_TEST);
    expect(logged).not.toContain("headers");

    const sent = JSON.stringify((Sentry.captureException as unknown as jest.Mock).mock.calls);
    expect(sent).not.toContain(API_KEY_TEST);
  });

  it("forEach com runGuarded não gera unhandledRejection (o que derrubava o processo)", async () => {
    const seen: unknown[] = [];
    const onUnhandled = (reason: unknown) => seen.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      [1, 2, 3].forEach(() => runGuarded("ClosedAllOpenTickets", async () => {
        throw wahaFailure();
      }));
      // dá tempo para as rejeições (se existissem) serem reportadas
      await new Promise(resolve => setTimeout(resolve, 20));
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
    expect(seen).toHaveLength(0);
    // limite de taxa: 3 erros da mesma tarefa em sequência = 1 registro (os outros ficam suprimidos)
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

});
