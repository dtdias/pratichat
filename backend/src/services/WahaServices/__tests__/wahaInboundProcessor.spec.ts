import fs from "fs";
import Whatsapp from "../../../models/Whatsapp";
import { logger } from "../../../utils/logger";
import { WhatsAppGatewayError } from "../../WhatsAppGateway";
import { applyInboundEdit, handleInboundCall, processInboundMessage } from "../../InboundMessage/InboundMessageService";
import { enqueueWahaInbound, recordInboundFailure, startWahaInboundWorkers, WahaInboundJob } from "../wahaInboundQueue";
import { revokeWahaMessage, updateWahaMessageAck } from "../WahaMessageService";
import {
  ackEventId,
  chatKeyOf,
  discardWahaMedia,
  dispatchWahaEvent,
  isTransientError,
  processWahaInboundJob,
  processWahaInboundJobWithRetry,
  runWithRetry,
  saveWahaMedia,
  startWahaInboundProcessing,
  wahaMediaFileName
} from "../wahaInboundProcessor";

const mockDownloadMedia = jest.fn();
const API_KEY_TEST = "TEST-KEY-nao-vazar-9f3c";

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../InboundMessage/InboundMessageService", () => ({
  processInboundMessage: jest.fn(async () => ({ status: "processed" })),
  applyInboundEdit: jest.fn(async () => ({ status: "processed" })),
  handleInboundCall: jest.fn(async () => ({ status: "processed" }))
}));
jest.mock("../wahaInboundQueue", () => ({
  enqueueWahaInbound: jest.fn(async () => ({ jobId: "j", shard: 0 })),
  recordInboundFailure: jest.fn(async () => undefined),
  startWahaInboundWorkers: jest.fn()
}));
jest.mock("../WahaMessageService", () => ({
  updateWahaMessageAck: jest.fn(async () => undefined),
  revokeWahaMessage: jest.fn(async () => undefined)
}));
jest.mock("../WahaClient", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ downloadMedia: (...args: unknown[]) => mockDownloadMedia(...args) }))
}));

const whatsapp = { id: 12, companyId: 4 } as any;
const enqueue = enqueueWahaInbound as unknown as jest.Mock;
const findByPk = Whatsapp.findByPk as unknown as jest.Mock;
const inboundMsg = processInboundMessage as unknown as jest.Mock;
const record = recordInboundFailure as unknown as jest.Mock;

/** Erro de infraestrutura típico (ECONN), com a config do axios que leva a API key. */
const transient = (code = "ECONNRESET") => Object.assign(new Error("connect failed"), { code });
const axiosWithKey = () =>
  Object.assign(new Error("Request failed with status code 500"), {
    code: "ERR_BAD_RESPONSE",
    response: { status: 500, data: { error: "x" } },
    config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://waha/api/sendText", data: "{\"text\":\"segredo\"}" }
  });

beforeEach(() => {
  jest.clearAllMocks();
  // reseta implementações (clearAllMocks não limpa mockRejectedValue de um teste anterior)
  inboundMsg.mockReset().mockResolvedValue({ status: "processed" });
  record.mockReset().mockResolvedValue(undefined);
  enqueue.mockReset().mockResolvedValue({ jobId: "j", shard: 0 });
  findByPk.mockReset().mockResolvedValue(whatsapp);
  process.env.WAHA_INBOUND_RETRY_ATTEMPTS = "5";
  // base curta nos testes de ponta a ponta do worker (o cálculo 2/4/8/16 s é coberto em runWithRetry)
  process.env.WAHA_INBOUND_RETRY_BASE_MS = "1";
});

const msgPayload = {
  id: "M1",
  timestamp: 1700000000,
  from: "5511999990000@c.us",
  fromMe: false,
  to: "5511888880000@c.us",
  body: "oi",
  hasMedia: false,
  ack: 0
};
const job = (over: Partial<WahaInboundJob> = {}): WahaInboundJob => ({
  whatsappId: 12,
  kind: "message",
  payload: msgPayload,
  ...over
});

describe("classificação: só infraestrutura é repetida", () => {
  const pgError = (code: string) => Object.assign(new Error("pg"), { name: "SequelizeDatabaseError", original: { code } });
  it.each([
    ["ECONNREFUSED", { code: "ECONNREFUSED", message: "x" }, true],
    ["Sequelize: conexão terminada", Object.assign(new Error("Connection terminated unexpectedly"), { name: "SequelizeConnectionError" }), true],
    ["Redis: conexão fechada (sem código)", new Error("Connection is closed."), true],
    ["ioredis: MaxRetriesPerRequestError", Object.assign(new Error("Reached the max retries"), { name: "MaxRetriesPerRequestError" }), true],
    ["timeout de rede (sem código)", new Error("request timed out"), true],
    ["Postgres: deadlock 40P01", pgError("40P01"), true],
    ["Postgres: serialização 40001", pgError("40001"), true],
    ["Postgres: shutdown 57P01", pgError("57P01"), true],
    ["Postgres: não aceita conexão 57P03", pgError("57P03"), true],
    ["Postgres: muitas conexões 53300", pgError("53300"), true],
    ["Postgres: conexão 08006", pgError("08006"), true],
    ["Postgres: violação de unique 23505 (determinístico)", pgError("23505"), false],
    ["WAHA timeout", new WhatsAppGatewayError("WAHA_TIMEOUT", "lento"), true],
    ["WAHA 5xx", new WhatsAppGatewayError("WAHA_HTTP_ERROR", "502", 502), true],
    ["WAHA 429 (rate limit)", new WhatsAppGatewayError("WAHA_HTTP_ERROR", "429", 429), true],
    ["WAHA 422 (sessão)", new WhatsAppGatewayError("WAHA_SESSION_NOT_WORKING", "fora", 422), false],
    ["axios 503", { response: { status: 503 }, message: "x" }, true],
    ["axios 429", { response: { status: 429 }, message: "x" }, true],
    ["axios 404", { response: { status: 404 }, message: "x" }, false],
    ["AppError de negócio", Object.assign(new Error("ERR_WAPP_INVALID_CONTACT"), { statusCode: 400 }), false],
    ["AppError sem causa", Object.assign(new Error("ERR_SENDING_WAPP_MSG"), { statusCode: 400 }), false],
    ["validação do Sequelize", Object.assign(new Error("Validation error"), { name: "SequelizeValidationError" }), false],
    ["unique do Sequelize", Object.assign(new Error("Validation error"), { name: "SequelizeUniqueConstraintError" }), false],
    ["chave estrangeira", Object.assign(new Error("FK"), { name: "SequelizeForeignKeyConstraintError" }), false],
    ["bug (TypeError)", new TypeError("Cannot read properties of undefined (reading 'provider')"), false],
    ["negócio que cita redis e timeout", new Error("Configuração de redis de sessão sem timeout definido"), false],
    ["erro com código de negócio e mensagem de rede", Object.assign(new Error("socket hang up"), { code: "ERR_BUSINESS" }), false]
  ])("%s", (_label, error, expected) => {
    expect(isTransientError(error)).toBe(expected);
  });

  it("AppError com cause de rede (ERR_SENDING_WAPP_MSG com WAHA fora) é transitório", () => {
    const appError = Object.defineProperty(Object.assign(new Error("ERR_SENDING_WAPP_MSG"), { statusCode: 400 }), "cause", {
      value: transient(), enumerable: false
    });
    expect(isTransientError(appError)).toBe(true);
  });
});

describe("runWithRetry: retry em linha com backoff exponencial", () => {
  it("espera 2, 4, 8 e 16 s (base 2 s) entre as 5 tentativas de infraestrutura (~30 s)", async () => {
    const sleeps: number[] = [];
    const work = jest.fn().mockRejectedValue(transient());
    await expect(
      runWithRetry(work, { attempts: 5, baseMs: 2000, sleep: async ms => void sleeps.push(ms) })
    ).rejects.toThrow("connect failed");
    expect(work).toHaveBeenCalledTimes(5);
    expect(sleeps).toEqual([2000, 4000, 8000, 16000]);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(30000);
  });

  it("erro determinístico não é repetido: uma tentativa, sem espera", async () => {
    const sleep = jest.fn(async () => undefined);
    const work = jest.fn().mockRejectedValue(new TypeError("payload inválido"));
    await expect(runWithRetry(work, { attempts: 5, baseMs: 1, sleep })).rejects.toThrow("payload inválido");
    expect(work).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("sucesso numa tentativa intermediária devolve o resultado", async () => {
    const work = jest.fn().mockRejectedValueOnce(transient()).mockResolvedValueOnce("ok");
    await expect(runWithRetry(work, { attempts: 5, baseMs: 1, sleep: async () => undefined })).resolves.toBe("ok");
    expect(work).toHaveBeenCalledTimes(2);
  });
});

describe("processWahaInboundJobWithRetry: ordem e falha definitiva", () => {
  it("falha transitória na 1ª mensagem: a 2ª do mesmo chat só roda depois que a 1ª conclui", async () => {
    const order: string[] = [];
    inboundMsg.mockImplementation(async (_wa: unknown, msg: { id: string }) => {
      order.push(`start:${msg.id}`);
      if (msg.id === "M1" && order.filter(x => x === "start:M1").length === 1) {
        order.push("fail:M1");
        throw transient();
      }
      order.push(`done:${msg.id}`);
      return { status: "processed" };
    });

    await processWahaInboundJobWithRetry(job({ payload: { ...msgPayload, id: "M1" } }));
    await processWahaInboundJobWithRetry(job({ payload: { ...msgPayload, id: "M2" } }));

    expect(order).toEqual(["start:M1", "fail:M1", "start:M1", "done:M1", "start:M2", "done:M2"]);
    expect(record).not.toHaveBeenCalled();
  });

  it("erro determinístico: falha definitiva na 1ª tentativa, com registro e log (sem o corpo)", async () => {
    inboundMsg.mockRejectedValue(new TypeError("payload inválido"));
    await expect(
      processWahaInboundJobWithRetry(job({ payload: { ...msgPayload, id: "M7", body: "segredo do cliente" } }))
    ).rejects.toThrow("payload inválido");

    expect(inboundMsg).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ messageId: "M7", chatId: "5511999990000@c.us", attempts: 1, retryable: false })
    );
    const logged = (logger.error as unknown as jest.Mock).mock.calls.map(c => JSON.stringify(c)).join(" ");
    expect(logged).toContain('"messageId":"M7"');
    expect(logged).not.toContain("segredo do cliente");
  });

  it("infraestrutura que não se recupera: esgota as 5 tentativas e registra com retryable=true", async () => {
    inboundMsg.mockRejectedValue(transient());
    await expect(processWahaInboundJobWithRetry(job({ payload: { ...msgPayload, id: "M8" } }))).rejects.toThrow("connect failed");
    expect(inboundMsg).toHaveBeenCalledTimes(5);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ messageId: "M8", attempts: 5, retryable: true }));
  });

  it("Redis fora na hora de registrar: a falha vai só para o log e o erro original é relançado", async () => {
    inboundMsg.mockRejectedValue(new TypeError("bug"));
    record.mockRejectedValueOnce(new Error("Connection is closed"));
    await expect(processWahaInboundJobWithRetry(job({ payload: { ...msgPayload, id: "M9" } }))).rejects.toThrow("bug");
    const events = (logger.error as unknown as jest.Mock).mock.calls.map(c => c[0]?.event);
    expect(events).toEqual(expect.arrayContaining(["waha_inbound_failed", "waha_inbound_failure_record_failed"]));
  });
});

describe("segurança: nada de config/headers no log nem no registro de falha", () => {
  it("erro do axios com X-Api-Key: o registro e os logs não contêm a chave nem config/headers", async () => {
    inboundMsg.mockRejectedValue(axiosWithKey());
    await expect(processWahaInboundJobWithRetry(job({ payload: { ...msgPayload, id: "M-KEY" } }))).rejects.toThrow("Request failed");

    const recorded = JSON.stringify(record.mock.calls[0][0]);
    const logged = JSON.stringify((logger.error as unknown as jest.Mock).mock.calls) + JSON.stringify((logger.warn as unknown as jest.Mock).mock.calls);
    for (const text of [recorded, logged]) {
      expect(text).not.toContain(API_KEY_TEST);
      expect(text).not.toContain("X-Api-Key");
      expect(text).not.toContain("headers");
      expect(text).not.toContain("config");
      expect(text).not.toContain("segredo");
    }
    expect(record.mock.calls[0][0].error).toEqual({ name: "Error", code: "ERR_BAD_RESPONSE", status: 500, message: "Request failed with status code 500" });
  });

  it("mensagem de erro muito longa é cortada no registro", async () => {
    inboundMsg.mockRejectedValue(new TypeError("x".repeat(500)));
    await expect(processWahaInboundJobWithRetry(job({ payload: { ...msgPayload, id: "M-LONG" } }))).rejects.toThrow();
    expect(record.mock.calls[0][0].error.message.length).toBeLessThanOrEqual(200);
  });
});

describe("mídia: nome determinístico por conexão e sem órfão", () => {
  const media = { id: "WAMSG-9", media: { url: "http://x/a.png", mimetype: "image/png", filename: "a.png" } } as any;

  it("o nome inclui a conexão e depende só do id da mensagem (o retry reaproveita o mesmo arquivo)", () => {
    expect(wahaMediaFileName(12, media)).toBe("waha-12-WAMSG-9.png");
    expect(wahaMediaFileName(12, media)).toBe(wahaMediaFileName(12, media));
    expect(wahaMediaFileName(13, media)).toBe("waha-13-WAMSG-9.png");
  });

  it("extensão sanitizada para [a-zA-Z0-9]; sem extensão válida usa bin", () => {
    expect(wahaMediaFileName(1, { id: "A", media: { filename: "doc.p%d-f", mimetype: "" } } as any)).toBe("waha-1-A.pdf");
    expect(wahaMediaFileName(1, { id: "A", media: { mimetype: "image/png; charset=../../x" } } as any)).toBe("waha-1-A.png");
    expect(wahaMediaFileName(1, { id: "A", media: { filename: "sem-extensao", mimetype: "" } } as any)).toBe("waha-1-A.bin");
    expect(wahaMediaFileName(1, { id: "A", media: { mimetype: "" } } as any)).toBe("waha-1-A.bin");
  });

  it("id que some na sanitização usa um hash estável (nunca 'waha-1-.png')", () => {
    const name = wahaMediaFileName(1, { id: "::::/..", media: { mimetype: "image/png" } } as any);
    expect(name).toMatch(/^waha-1-[0-9a-f]{16}\.png$/);
    expect(name).toBe(wahaMediaFileName(1, { id: "::::/..", media: { mimetype: "image/png" } } as any));
  });

  it("arquivo já baixado: o retry reaproveita e devolve downloaded=false (não é descartado)", async () => {
    jest.spyOn(fs, "mkdirSync").mockImplementation(() => undefined as any);
    jest.spyOn(fs, "existsSync").mockReturnValue(true);
    mockDownloadMedia.mockReset();
    await expect(saveWahaMedia(12, media)).resolves.toEqual({ fileName: "waha-12-WAMSG-9.png", downloaded: false });
    expect(mockDownloadMedia).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it("download vai para .part e só vira arquivo final ao concluir (rename); downloaded=true", async () => {
    jest.spyOn(fs, "mkdirSync").mockImplementation(() => undefined as any);
    jest.spyOn(fs, "existsSync").mockReturnValue(false);
    const rename = jest.spyOn(fs, "renameSync").mockImplementation(() => undefined);
    mockDownloadMedia.mockReset().mockResolvedValue(undefined);
    await expect(saveWahaMedia(12, media)).resolves.toEqual({ fileName: "waha-12-WAMSG-9.png", downloaded: true });
    expect(mockDownloadMedia.mock.calls[0][1]).toMatch(/waha-12-WAMSG-9\.png\.part$/);
    expect(rename.mock.calls[0][0]).toMatch(/waha-12-WAMSG-9\.png\.part$/);
    jest.restoreAllMocks();
  });

  it("descarte só de nomes waha-<n>-* válidos (nada de path traversal)", () => {
    const unlink = jest.spyOn(fs, "unlinkSync").mockImplementation(() => undefined);
    discardWahaMedia("waha-12-WAMSG-9.png");
    discardWahaMedia("../../etc/passwd");
    discardWahaMedia("waha-x-y.png");
    expect(unlink).toHaveBeenCalledTimes(1);
    jest.restoreAllMocks();
  });
});

describe("ack: acks sucessivos da mesma mensagem não são duplicados", () => {
  it("sem id no envelope, o eventId inclui o valor do ack", async () => {
    await dispatchWahaEvent(12, "message.ack", { id: "M1", from: "5511999990000@c.us", fromMe: false, ack: 2 });
    await dispatchWahaEvent(12, "message.ack", { id: "M1", from: "5511999990000@c.us", fromMe: false, ack: 3 });
    const ids = enqueue.mock.calls.map(c => c[1]);
    expect(ids[0]).not.toEqual(ids[1]);
    expect(ids[0]).toContain("ack2");
    expect(ids[1]).toContain("ack3");
  });

  it("com id no envelope, o id do envelope prevalece", async () => {
    await dispatchWahaEvent(12, "message.ack", { id: "M1", ack: 2 }, "ENV-1");
    expect(enqueue.mock.calls[0][1]).toBe("ENV-1");
  });

  it("ackEventId é determinístico", () => {
    expect(ackEventId({ id: "M1", ack: 4, ackName: "READ" })).toBe("M1-ack4-READ");
  });
});

describe("dispatchWahaEvent: roteamento e chave do chat", () => {
  it("message e message.any vão para a fila com a chave do chat e o id do envelope", async () => {
    expect(await dispatchWahaEvent(12, "message", msgPayload, "EV1")).toBe("queued");
    expect(enqueue).toHaveBeenLastCalledWith("5511999990000@c.us", "EV1", { whatsappId: 12, kind: "message", payload: msgPayload });
    expect(await dispatchWahaEvent(12, "message.any", msgPayload, "EV2")).toBe("queued");
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it("message sem envelope usa o id da mensagem como chave", async () => {
    await dispatchWahaEvent(12, "message", msgPayload);
    expect(enqueue.mock.calls[0][1]).toBe("M1");
  });

  it("message.edited, call.received e message.revoked vão para a fila no shard do chat", async () => {
    await dispatchWahaEvent(12, "message.edited", { ...msgPayload, editedMessageId: "M1" }, "E1");
    expect(enqueue).toHaveBeenLastCalledWith("5511999990000@c.us", "E1", expect.objectContaining({ kind: "edited" }));

    await dispatchWahaEvent(12, "call.received", { id: "C1", from: "5511999990000@c.us" }, "E2");
    expect(enqueue).toHaveBeenLastCalledWith("5511999990000@c.us", "E2", expect.objectContaining({ kind: "call" }));

    const revoked = { revokedMessageId: "M1", after: { id: "M1", from: "5511999990000@c.us", fromMe: false }, before: null };
    await dispatchWahaEvent(12, "message.revoked", revoked, "E4");
    expect(enqueue).toHaveBeenLastCalledWith("5511999990000@c.us", "E4", expect.objectContaining({ kind: "revoked" }));
  });

  it("chatKeyOf de revogação usa o chat do 'after' (ou do 'before')", () => {
    expect(chatKeyOf("revoked", { after: { from: "5511999990000@c.us", fromMe: false } })).toBe("5511999990000@c.us");
    expect(chatKeyOf("revoked", { before: { to: "5511999990000@c.us", fromMe: true } })).toBe("5511999990000@c.us");
  });

  it("message.reaction é ignorada; session.status segue inline", async () => {
    expect(await dispatchWahaEvent(12, "message.reaction", { id: "R1" }, "E5")).toBe("ignored");
    expect(await dispatchWahaEvent(12, "session.status", { status: "WORKING" }, "E6")).toBe("inline");
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("falha ao enfileirar propaga (o controller responde 503)", async () => {
    enqueue.mockRejectedValueOnce(new Error("timeout de 3000 ms ao enfileirar"));
    await expect(dispatchWahaEvent(12, "message", msgPayload, "E7")).rejects.toThrow("timeout");
  });
});

describe("processWahaInboundJob: um processamento", () => {
  it("message: mapeia e chama o pipeline com a conexão atual, saveMedia (com o id da conexão) e discardMedia", async () => {
    const r = await processWahaInboundJob(job());
    expect(r.status).toBe("processed");
    expect(findByPk).toHaveBeenCalledWith(12);
    expect(inboundMsg).toHaveBeenCalledWith(
      whatsapp,
      expect.objectContaining({ id: "M1", chatId: "5511999990000@c.us" }),
      expect.objectContaining({ saveMedia: expect.any(Function), discardMedia: expect.any(Function) })
    );
  });

  it("conexão apagada entre o webhook e o worker: ignora", async () => {
    findByPk.mockResolvedValue(null);
    expect(await processWahaInboundJob(job({ whatsappId: 99 }))).toEqual({ status: "skipped", reason: "connection_not_found" });
  });

  it("payload sem id/chat não mapeia", async () => {
    expect((await processWahaInboundJob(job({ payload: { fromMe: false } }))).reason).toBe("unmappable");
  });

  it("edited, call, ack e revoked chamam as funções certas", async () => {
    await processWahaInboundJob(job({ kind: "edited", payload: { ...msgPayload, editedMessageId: "M1", body: "x" } }));
    expect(applyInboundEdit).toHaveBeenCalledWith(whatsapp, expect.objectContaining({ targetId: "M1" }));
    await processWahaInboundJob(job({ kind: "call", payload: { id: "C1", from: "5511999990000@c.us", isVideo: true, isGroup: false, timestamp: 1 } }));
    expect(handleInboundCall).toHaveBeenCalledWith(whatsapp, expect.objectContaining({ id: "C1" }));
    await processWahaInboundJob(job({ kind: "ack", payload: { id: "M1", ack: 2 } }));
    expect(updateWahaMessageAck).toHaveBeenCalledWith(whatsapp, { id: "M1", ack: 2 });
    await processWahaInboundJob(job({ kind: "revoked", payload: { revokedMessageId: "M1", after: { id: "M1" } } }));
    expect(revokeWahaMessage).toHaveBeenCalledWith(whatsapp, { revokedMessageId: "M1", after: { id: "M1" } });
  });
});

describe("ligação do worker: sempre com retry", () => {
  it("startWahaInboundProcessing liga o processador COM retry: falha transitória é repetida", async () => {
    (startWahaInboundWorkers as unknown as jest.Mock).mockClear();
    startWahaInboundProcessing();
    const handler = (startWahaInboundWorkers as unknown as jest.Mock).mock.calls[0][0];
    inboundMsg.mockRejectedValueOnce(transient()).mockResolvedValueOnce({ status: "processed" });

    await expect(handler(job({ payload: { ...msgPayload, id: "M-WIRE" } }))).resolves.toMatchObject({ status: "processed" });
    expect(inboundMsg).toHaveBeenCalledTimes(2);
  });
});
