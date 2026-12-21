/**
 * Forma pública de registros com segredo (prompt, integração de fila, conexão WhatsApp, ticket).
 * Leitura (HTTP e socket) NUNCA devolve o valor: campo vira "" e `<campo>Configured` diz se existe.
 * Escrita: "" no campo significa "manter o valor atual" (ver UpdatePromptService/UpdateWhatsAppService).
 * Os services continuam devolvendo o model completo: o bot e a fila usam o valor real do banco.
 */

import AppError from "../errors/AppError";

const plainOf = (record: any): Record<string, any> | null => {
  if (record === null || record === undefined) return null;
  return typeof record.toJSON === "function" ? record.toJSON() : { ...record };
};

const isFilled = (value: unknown): boolean => value !== null && value !== undefined && String(value) !== "";

/** Zera os campos secretos e acrescenta `<campo>Configured`. */
export const maskSecretFields = (record: any, fields: readonly string[]): Record<string, any> | null => {
  const plain = plainOf(record);
  if (!plain) return plain;
  const out: Record<string, any> = { ...plain };
  for (const field of fields) {
    out[field] = "";
    out[`${field}Configured`] = isFilled(plain[field]);
  }
  return out;
};

export const PROMPT_SECRET_FIELDS = ["apiKey", "voiceKey"] as const;
// session = estado de autenticação do Baileys (creds + keys, ver helpers/authState): credencial, sempre mascarado.
// qrcode NÃO é mascarado: o QR de pareamento é transmitido ao modal de conexão (ver docs/seguranca-credenciais.md).
export const WHATSAPP_SECRET_FIELDS = ["token", "session"] as const;

/** Parâmetros de query/userinfo cujo valor é segredo (token, key, secret, senha, assinatura, auth...). */
const SECRET_PARAM = /token|key|secret|pass|pwd|auth|sig|api|access|credential/i;
export const REDACTED = "***";

/**
 * Mascara segredos de uma URL (usuário:senha@ e parâmetros de query sensíveis). Caminho e demais
 * parâmetros seguem visíveis. URL que não parseia: mascara só os pares chave=valor sensíveis.
 */
export const redactUrlSecrets = (url: unknown): unknown => {
  if (typeof url !== "string" || url === "") return url;
  try {
    const parsed = new URL(url);
    if (parsed.username) parsed.username = REDACTED;
    if (parsed.password) parsed.password = REDACTED;
    for (const key of [...new Set([...parsed.searchParams.keys()])]) {
      if (SECRET_PARAM.test(key)) parsed.searchParams.set(key, REDACTED);
    }
    return parsed.toString();
  } catch {
    return url.replace(/([?&#][^=&#]*=)([^&#]*)/g, (match, head: string) =>
      SECRET_PARAM.test(head) ? `${head}${REDACTED}` : match
    );
  }
};

export const URL_SECRET_HOST_CHANGED = "ERR_QUEUE_URL_SECRET_HOST_CHANGED";
export const URL_SECRET_REQUIRED = "ERR_QUEUE_URL_SECRET_REQUIRED";

/**
 * Entrada de URL vinda do cliente. Se a URL trouxer "***" (valor mascarado pela leitura), o segredo
 * guardado só volta quando a nova URL tem a MESMA origem (esquema, host, porta) e o MESMO caminho
 * da guardada. Em qualquer outro caso: 400, e nunca grava "***" nem o token antigo para outro endereço.
 * Sem "***": a URL é gravada como veio (segredo explícito ou URL sem segredo).
 */
export const mergeUrlSecrets = (incoming: unknown, stored: unknown): unknown => {
  if (typeof incoming !== "string" || incoming === "") return incoming;

  let next: URL;
  try {
    next = new URL(incoming);
  } catch {
    if (incoming.includes(REDACTED)) throw new AppError(URL_SECRET_REQUIRED, 400);
    return incoming;
  }

  const placeholderKeys = [...new Set([...next.searchParams.keys()])].filter(k => next.searchParams.get(k) === REDACTED);
  const userPlaceholder = next.username === REDACTED;
  const passPlaceholder = next.password === REDACTED;

  if (placeholderKeys.length === 0 && !userPlaceholder && !passPlaceholder) {
    // "***" fora de query/userinfo (caminho, host) nunca é gravado
    if (incoming.includes(REDACTED)) throw new AppError(URL_SECRET_REQUIRED, 400);
    return incoming;
  }

  // há segredo a restaurar: precisa de URL guardada no MESMO endereço
  let old: URL;
  try {
    old = new URL(typeof stored === "string" ? stored : "");
  } catch {
    throw new AppError(URL_SECRET_REQUIRED, 400);
  }
  if (old.origin !== next.origin || old.pathname !== next.pathname) {
    throw new AppError(URL_SECRET_HOST_CHANGED, 400);
  }
  for (const key of placeholderKeys) {
    if (!old.searchParams.has(key)) throw new AppError(URL_SECRET_REQUIRED, 400);
    next.searchParams.set(key, old.searchParams.get(key) as string);
  }
  if (userPlaceholder) {
    if (!old.username) throw new AppError(URL_SECRET_REQUIRED, 400);
    next.username = old.username;
  }
  if (passPlaceholder) {
    if (!old.password) throw new AppError(URL_SECRET_REQUIRED, 400);
    next.password = old.password;
  }
  return next.toString();
};

export const toPublicPrompt = (prompt: any): Record<string, any> | null => maskSecretFields(prompt, PROMPT_SECRET_FIELDS);

/**
 * urlN8N pode levar token no path, então NÃO sai para quem não é admin: vai vazia + urlN8NConfigured.
 * Admin (reveal true, só via HTTP do próprio admin) recebe a URL completa para editar.
 * Socket e tickets usam reveal false (são broadcast/visão de atendente).
 */
export const toPublicQueueIntegration = (integration: any, { reveal = false }: { reveal?: boolean } = {}): Record<string, any> | null => {
  const plain = plainOf(integration);
  if (!plain) return plain;
  if (reveal) return { ...plain, urlN8NConfigured: isFilled(plain.urlN8N) };
  return { ...plain, urlN8N: "", urlN8NConfigured: isFilled(plain.urlN8N) };
};

const isPlainObject = (value: unknown): value is Record<string, any> => {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Última barreira dos emits de socket (aplicada pela fachada de getIO): percorre o payload e mascara
 * prompt (apiKey/voiceKey), integração (urlN8N) e conexão WhatsApp (token/session), em qualquer nível.
 * Não mexe em outros campos (ex.: JWT do evento de login é do próprio usuário e não tem essas chaves).
 */
export const scrubSocketPayload = <T>(value: T, depth = 0): T => {
  if (depth > 12 || value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(item => scrubSocketPayload(item, depth + 1)) as unknown as T;

  const source: any = typeof (value as any).toJSON === "function" ? (value as any).toJSON() : value;
  if (!isPlainObject(source)) return value;

  const out: Record<string, any> = {};
  for (const [key, item] of Object.entries(source)) out[key] = scrubSocketPayload(item, depth + 1);

  // quem já mascarou (serializador) deixou a flag certa: só recalcula quando o valor ainda existe
  const hide = (field: string) => {
    const flag = `${field}Configured`;
    out[flag] = flag in source ? source[flag] : isFilled(source[field]);
    out[field] = "";
  };
  if ("apiKey" in out || "voiceKey" in out) {
    for (const field of PROMPT_SECRET_FIELDS) if (field in out) hide(field);
  }
  if ("urlN8N" in out) hide("urlN8N");
  if ("token" in out && ("provider" in out || "session" in out)) {
    for (const field of WHATSAPP_SECRET_FIELDS) if (field in out) hide(field);
  }
  return out as T;
};

export const toPublicWhatsapp = (whatsapp: any): Record<string, any> | null => {
  const plain = maskSecretFields(whatsapp, WHATSAPP_SECRET_FIELDS);
  if (!plain) return plain;
  if (plain.prompt) plain.prompt = toPublicPrompt(plain.prompt);
  return plain;
};

/** Ticket com fila: prompt e integrações da fila saem mascarados (o bot usa o ticket interno, não isto). */
export const toPublicTicket = (ticket: any): Record<string, any> | null => {
  const plain = plainOf(ticket);
  if (!plain) return plain;
  if (plain.queue) {
    const queue: Record<string, any> = { ...plainOf(plain.queue) };
    if (queue.prompt) queue.prompt = toPublicPrompt(queue.prompt);
    if (Array.isArray(queue.queueIntegrations)) queue.queueIntegrations = queue.queueIntegrations.map((integration: any) => toPublicQueueIntegration(integration));
    else if (queue.queueIntegrations) queue.queueIntegrations = toPublicQueueIntegration(queue.queueIntegrations);
    plain.queue = queue;
  }
  return plain;
};
