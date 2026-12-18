import * as Sentry from "@sentry/node";
import { logger } from "../logger";
import { logBackgroundError } from "../guardAsync";

// Chave do limite de taxa = tarefa + nome do erro + código (arquivo separado do guardAsync.spec.ts)
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../logger", () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));

const pgError = (code: string) => Object.assign(new Error("connection terminated"), { name: "SequelizeConnectionError", code });

beforeEach(() => {
  jest.clearAllMocks();
});

describe("logBackgroundError: limite de taxa por tarefa + tipo + código", () => {
  it("o mesmo erro repetido na mesma tarefa é suprimido", () => {
    expect(logBackgroundError("job-rep", pgError("08006"))).toBe(true);
    expect(logBackgroundError("job-rep", pgError("08006"))).toBe(false);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("erro de OUTRO tipo na mesma tarefa não é suprimido pelo primeiro", () => {
    expect(logBackgroundError("job-mix", pgError("08006"))).toBe(true);
    expect(logBackgroundError("job-mix", new TypeError("Cannot read properties of undefined"))).toBe(true);
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it("mesmo tipo com código diferente também não é suprimido", () => {
    expect(logBackgroundError("job-code", pgError("08006"))).toBe(true);
    expect(logBackgroundError("job-code", pgError("57P01"))).toBe(true);
  });

  it("registro: sem config/headers, com where e suprimidos", () => {
    logBackgroundError("job-log", Object.assign(new Error("x"), { config: { headers: { "X-Api-Key": "SEGREDO" } } }));
    const logged = JSON.stringify((logger.error as unknown as jest.Mock).mock.calls);
    expect(logged).toContain('"where":"job-log"');
    expect(logged).not.toContain("SEGREDO");
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
