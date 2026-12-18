import { isBotStageError, asBotStage } from "../../InboundMessage/bots/botStage";
import { runWithRetry } from "../wahaInboundProcessor";

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../InboundMessage/InboundMessageService", () => ({
  processInboundMessage: jest.fn(),
  applyInboundEdit: jest.fn(),
  handleInboundCall: jest.fn()
}));
jest.mock("../wahaInboundQueue", () => ({
  enqueueWahaInbound: jest.fn(),
  recordInboundFailure: jest.fn(),
  startWahaInboundWorkers: jest.fn()
}));
jest.mock("../WahaMessageService", () => ({ revokeWahaMessage: jest.fn(), updateWahaMessageAck: jest.fn() }));

const transient = () => Object.assign(new Error("rede"), { code: "ECONNRESET" });
const noSleep = async () => undefined;

describe("limite de tentativas por tipo de erro", () => {
  it("erro de etapa de bot: 2 tentativas (1 retry); o pior caso fica em 2 execuções", async () => {
    let calls = 0;
    const work = () =>
      asBotStage(async () => {
        calls += 1;
        throw transient();
      });
    await expect(
      runWithRetry(work, { attempts: 5, attemptsFor: e => (isBotStageError(e) ? 2 : 5), baseMs: 1, sleep: noSleep, isRetryable: () => true })
    ).rejects.toThrow("rede");
    expect(calls).toBe(2);
  });

  it("erro fora dos bots: continua com as 5 tentativas", async () => {
    let calls = 0;
    const work = async () => {
      calls += 1;
      throw transient();
    };
    await expect(
      runWithRetry(work, { attempts: 5, attemptsFor: e => (isBotStageError(e) ? 2 : 5), baseMs: 1, sleep: noSleep, isRetryable: () => true })
    ).rejects.toThrow("rede");
    expect(calls).toBe(5);
  });

  it("sem attemptsFor, o comportamento anterior não muda (5 tentativas)", async () => {
    let calls = 0;
    await expect(
      runWithRetry(async () => { calls += 1; throw transient(); }, { attempts: 5, baseMs: 1, sleep: noSleep, isRetryable: () => true })
    ).rejects.toThrow();
    expect(calls).toBe(5);
  });

  it("a marcação de etapa de bot não altera o erro", async () => {
    const original = new Error("x");
    const thrown = await asBotStage(async () => { throw original; }).catch(e => e);
    expect(thrown).toBe(original);
    expect(isBotStageError(thrown)).toBe(true);
    expect(isBotStageError(new Error("y"))).toBe(false);
  });
});
