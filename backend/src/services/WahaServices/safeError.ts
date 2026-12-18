/**
 * Erros que cruzam fronteira de log, Sentry ou Redis. O erro do axios carrega `config` com os
 * cabeçalhos da requisição (X-Api-Key do WAHA): nunca pode sair como objeto inteiro.
 */

export interface SafeError {
  name: string;
  code?: string;
  status?: number;
  message: string;
}

const MAX_MESSAGE = 200;

const codeOf = (error: any): string | undefined => {
  const code = error?.code ?? error?.original?.code ?? error?.parent?.code;
  return typeof code === "string" ? code : undefined;
};

/** Resumo sem config, headers, body, stack ou cause. Só o que serve para diagnóstico. */
export const sanitizeError = (error: unknown): SafeError => {
  const e: any = error ?? {};
  const status = e.statusCode ?? e.status ?? e.response?.status;
  const message = String(e.message ?? error ?? "erro").slice(0, MAX_MESSAGE);
  const out: SafeError = {
    name: typeof e.name === "string" && e.name ? e.name : String(e.constructor?.name || "Error"),
    message
  };
  const code = codeOf(e);
  if (code) out.code = code;
  if (typeof status === "number") out.status = status;
  return out;
};

/**
 * Campos para log de erro não tratado: resumo sanitizado + stack truncada (2000 chars).
 * A stack de erro do axios traz só mensagem e frames (não traz config/headers).
 */
export const errorLogFields = (error: unknown): SafeError & { stack: string } => ({
  ...sanitizeError(error),
  stack: String((error as Error)?.stack || "").slice(0, 2000)
});

/**
 * Anexa a causa sem torná-la enumerável: JSON.stringify e o serializer do pino não a veem.
 * O classificador de retry (isTransientError) continua lendo `error.cause`.
 */
export const attachCause = <T extends object>(target: T, cause: unknown): T => {
  Object.defineProperty(target, "cause", {
    value: cause,
    enumerable: false,
    configurable: true,
    writable: false
  });
  return target;
};
