import pino from "pino";
import AppError from "../../../errors/AppError";
import { attachCause, errorLogFields, sanitizeError } from "../safeError";

const API_KEY_TEST = "TEST-KEY-nao-vazar-9f3c";

/** Erro no formato do axios: config.headers leva a X-Api-Key do WAHA. */
const axiosError = () =>
  Object.assign(new Error("Request failed with status code 500"), {
    code: "ERR_BAD_RESPONSE",
    response: { status: 500, data: { error: "x" } },
    config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://waha/api/sendText", data: "{\"text\":\"segredo\"}" }
  });

/** Logger de teste com o mesmo comportamento padrão do pino usado em utils/logger.ts (sem transport). */
const captureLogger = () => {
  const chunks: string[] = [];
  const log = pino({}, { write: (s: string) => void chunks.push(s) } as any);
  return { log, output: () => chunks.join("") };
};

describe("errorLogFields (handler 500 de app.ts): resumo + stack truncada, sem a chave", () => {
  it("a stack entra (com frames) e vem truncada em 2000 caracteres", () => {
    const err = new Error("falha interna");
    err.stack = `Error: falha interna\n${"    at fn (file.ts:1:1)\n".repeat(400)}`;
    const fields = errorLogFields(err);
    expect(fields.stack).toContain("Error: falha interna");
    expect(fields.stack).toContain("at fn (file.ts:1:1)");
    expect(fields.stack.length).toBe(2000);
    expect(fields).toMatchObject({ name: "Error", message: "falha interna" });
  });

  it("erro axios com X-Api-Key: nem o resumo nem a stack contêm a chave, config ou headers", () => {
    const fields = errorLogFields(axiosError());
    const { log, output } = captureLogger();
    log.error(fields);
    const out = output();
    expect(out).toContain("\"stack\":\"Error: Request failed with status code 500");
    expect(out).not.toContain(API_KEY_TEST);
    expect(out).not.toContain("X-Api-Key");
    expect(out).not.toContain("headers");
    expect(out).not.toContain("config");
    expect(out).not.toContain("segredo");
  });

  it("não lança com valor que não é Error (stack vazia)", () => {
    expect(errorLogFields("texto solto").stack).toBe("");
    expect(errorLogFields(undefined).stack).toBe("");
  });
});

describe("sanitizeError", () => {
  it("devolve só name, code, status e message (sem config, headers, response ou stack)", () => {
    const s = sanitizeError(axiosError());
    expect(s).toEqual({ name: "Error", code: "ERR_BAD_RESPONSE", status: 500, message: "Request failed with status code 500" });
    expect(JSON.stringify(s)).not.toContain(API_KEY_TEST);
  });

  it("corta mensagem longa em 200 caracteres", () => {
    expect(sanitizeError(new Error("y".repeat(900))).message.length).toBe(200);
  });

  it("código do Postgres vem de original.code ou parent.code", () => {
    expect(sanitizeError({ name: "SequelizeDatabaseError", message: "x", original: { code: "40P01" } }).code).toBe("40P01");
    expect(sanitizeError({ name: "SequelizeDatabaseError", message: "x", parent: { code: "23505" } }).code).toBe("23505");
  });
});

describe("attachCause: a causa não aparece em JSON.stringify nem no logger", () => {
  it("cause continua legível pelo código (classificador de retry) mas não é enumerável", () => {
    const cause = axiosError();
    const appError = attachCause(new AppError("ERR_SENDING_WAPP_MSG"), cause);
    expect((appError as any).cause).toBe(cause);
    expect(Object.keys(appError)).not.toContain("cause");
    expect(Object.getOwnPropertyDescriptor(appError, "cause")?.enumerable).toBe(false);
  });

  it("JSON.stringify do AppError não contém a API key, config nem headers", () => {
    const appError = attachCause(new AppError("ERR_SENDING_WAPP_MSG"), axiosError());
    const json = JSON.stringify(appError);
    expect(json).not.toContain(API_KEY_TEST);
    expect(json).not.toContain("X-Api-Key");
    expect(json).not.toContain("config");
    expect(json).not.toContain("headers");
  });

  it("o serializer do pino (logger) não grava a API key nem config/headers, em nenhum formato de chamada", () => {
    const appError = attachCause(new AppError("ERR_SENDING_WAPP_MSG"), axiosError());
    const { log, output } = captureLogger();
    log.error(appError);
    log.error({ err: appError });
    log.error(sanitizeError(appError));
    const out = output();
    expect(out.length).toBeGreaterThan(0);
    expect(out).not.toContain(API_KEY_TEST);
    expect(out).not.toContain("X-Api-Key");
    expect(out).not.toContain("headers");
    expect(out).not.toContain("config");
  });

  it("controle: o erro bruto do axios vazaria a chave pelo logger (prova que o teste detecta o vazamento)", () => {
    const { log, output } = captureLogger();
    log.error(axiosError());
    expect(output()).toContain(API_KEY_TEST);
  });
});
