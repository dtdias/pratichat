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

/** Chaves que nunca podem aparecer em log, Sentry ou JSON (comparação sem caixa). */
const SENSITIVE_KEYS = new Set([
  "x-api-key",
  "authorization",
  "cookie",
  "cookies",
  "set-cookie",
  "x-waha-webhook-secret",
  "headers",
  "config"
]);

/** Variáveis do .env.example que carregam senha, chave ou token (valor vazio é ignorado). */
export const SECRET_ENV_KEYS = [
  "DB_PASS",
  "REDIS_PASSWORD",
  "JWT_SECRET",
  "JWT_REFRESH_SECRET",
  "WAHA_API_KEY",
  "WAHA_WEBHOOK_SECRET",
  "WAHA_DASHBOARD_PASSWORD",
  "MAIL_PASS",
  "GERENCIANET_CLIENT_SECRET",
  "GERENCIANET_PIX_KEY",
  "ENV_TOKEN",
  "CREATE_ADMIN_PASSWORD",
  "SEED_ADMIN_PASSWORD"
];

/** Senha embutida em REDIS_URI (redis://:senha@host:porta). */
const redisUriPassword = (uri?: string): string | undefined => {
  const match = uri?.match(/^[a-z]+:\/\/[^:/@]*:([^@]+)@/i);
  return match ? match[1] : undefined;
};

/**
 * Valores de segredo conhecidos (do ambiente). Qualquer ocorrência no texto vira [redacted].
 * Mínimo de 6 caracteres: valores curtos demais trocariam trechos comuns do texto.
 */
export const secretValues = (env: NodeJS.ProcessEnv = process.env): string[] =>
  [...SECRET_ENV_KEYS.map(key => env[key]), redisUriPassword(env.REDIS_URI)]
    .filter((v): v is string => typeof v === "string" && v.length >= 6);

/** Troca qualquer valor de segredo do ambiente por [redacted]. */
export const redactText = (text: string, secrets: string[] = secretValues()): string =>
  secrets.reduce((acc, secret) => acc.split(secret).join("[redacted]"), text);

const codeOf = (error: any): string | undefined => {
  const code = error?.code ?? error?.original?.code ?? error?.parent?.code;
  return typeof code === "string" ? code : undefined;
};

/** Resumo sem config, headers, body, stack ou cause. Só o que serve para diagnóstico. */
export const sanitizeError = (error: unknown): SafeError => {
  const e: any = error ?? {};
  const status = e.statusCode ?? e.status ?? e.response?.status;
  const message = redactText(String(e.message ?? error ?? "erro")).slice(0, MAX_MESSAGE);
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
  stack: redactText(String((error as Error)?.stack || "")).slice(0, 2000)
});

/**
 * Erro novo para o Sentry, construído só a partir do resumo sanitizado (name/code/status/message)
 * e da stack já redigida. O Sentry agrupa por tipo e mensagem; o objeto original não vai.
 */
export const toSentryError = (error: unknown): Error => {
  const safe = sanitizeError(error);
  const out = new Error(safe.message);
  out.name = safe.name;
  if (safe.code) (out as any).code = safe.code;
  if (safe.status !== undefined) (out as any).status = safe.status;
  out.stack = redactText(String((error as Error)?.stack || "")).slice(0, 2000);
  return out;
};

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

/** Remove chaves sensíveis e redige segredos conhecidos em todo o evento do Sentry (profundidade limitada). */
const scrubValue = (value: any, secrets: string[], depth: number, seen: WeakSet<object>): any => {
  if (typeof value === "string") return redactText(value, secrets);
  if (value === null || typeof value !== "object") return value;
  if (depth > 12 || seen.has(value)) return undefined;
  seen.add(value);
  if (Array.isArray(value)) return value.map(item => scrubValue(item, secrets, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) continue;
    out[key] = scrubValue(value[key], secrets, depth + 1, seen);
  }
  return out;
};

/** beforeSend do Sentry: sem headers/config/cookies/chaves de API e com segredos conhecidos redigidos. */
export const scrubSentryEvent = <E extends object>(event: E, secrets: string[] = secretValues()): E => {
  const out: any = scrubValue(event, secrets, 0, new WeakSet<object>());
  // request do Sentry: corpo da requisição e cookies não saem (o corpo pode trazer senha)
  if (out && typeof out.request === "object" && out.request) {
    delete out.request.data;
    delete out.request.cookies;
    delete out.request.headers;
  }
  return out;
};
