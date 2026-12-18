import { createRateLimiter } from "../rateLimit";
import { logBackgroundError } from "../guardAsync";
import { logger } from "../logger";
import * as Sentry from "@sentry/node";

jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

describe("createRateLimiter: no máximo 1 registro por chave a cada janela", () => {
  it("o 1º registra; os do meio são suprimidos; após a janela registra com o total suprimido", () => {
    let t = 0;
    const limit = createRateLimiter(60_000, () => t);

    expect(limit("tarefa-a")).toEqual({ log: true, suppressed: 0 });
    t = 5_000;
    expect(limit("tarefa-a").log).toBe(false);
    t = 30_000;
    expect(limit("tarefa-a").log).toBe(false);
    t = 59_999;
    expect(limit("tarefa-a").log).toBe(false);
    t = 60_000;
    expect(limit("tarefa-a")).toEqual({ log: true, suppressed: 3 });
    t = 61_000;
    expect(limit("tarefa-a")).toEqual({ log: false, suppressed: 0 });
  });

  it("chaves diferentes têm janelas independentes", () => {
    let t = 0;
    const limit = createRateLimiter(60_000, () => t);
    expect(limit("a").log).toBe(true);
    expect(limit("b").log).toBe(true);
    expect(limit("a").log).toBe(false);
  });
});

describe("logBackgroundError: erro repetido na queda não lota o log nem o Sentry", () => {
  beforeEach(() => jest.clearAllMocks());

  it("100 erros seguidos na mesma tarefa geram 1 log e 1 envio ao Sentry (sem a chave)", () => {
    const key = "tarefa-limite-" + Math.random();
    const boom = Object.assign(new Error("Connection terminated unexpectedly"), {
      config: { headers: { "X-Api-Key": "TEST-KEY-nao-vazar-rl-2201" } }
    });
    let logged = 0;
    for (let i = 0; i < 100; i++) if (logBackgroundError(key, boom)) logged += 1;
    expect(logged).toBe(1);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify((logger.error as unknown as jest.Mock).mock.calls)).not.toContain("TEST-KEY-nao-vazar-rl-2201");
  });
});
