import fs from "fs";
import WahaClient, { WahaMessageInput } from "../WahaServices/WahaClient";
import { getWahaChatId, getWahaSessionName } from "../WahaServices/WahaUtils";
import { isWahaProvider } from "../WahaServices/WahaSessionService";
import { logger } from "../../utils/logger";

/**
 * Camada única de envio/consulta do WhatsApp. Só WAHA.
 * Conexões com provider diferente de "waha" são recusadas (WAHA_PROVIDER_NOT_WAHA):
 * o ramo legado (Baileys) fica nos chamadores, atrás de isWahaProvider.
 */

export interface GatewayConnection {
  id: number;
  companyId: number;
  provider?: string | null;
}

export type WhatsAppGatewayErrorCode =
  | "WAHA_PROVIDER_NOT_WAHA"
  | "WAHA_SESSION_NOT_FOUND"
  | "WAHA_SESSION_NOT_WORKING"
  | "WAHA_NOT_FOUND"
  | "WAHA_TIMEOUT"
  | "WAHA_UNREACHABLE"
  | "WAHA_HTTP_ERROR"
  | "WAHA_INVALID_INPUT";

export class WhatsAppGatewayError extends Error {
  readonly code: WhatsAppGatewayErrorCode;
  readonly status?: number;

  constructor(code: WhatsAppGatewayErrorCode, message: string, status?: number) {
    super(message);
    Object.setPrototypeOf(this, WhatsAppGatewayError.prototype);
    this.name = "WhatsAppGatewayError";
    this.code = code;
    this.status = status;
  }
}

/**
 * interactive: caminho de request do usuário. Usa WAHA_INTERACTIVE_TIMEOUT_MS e,
 * antes da consulta, checa o status da sessão (resposta rápida se não estiver WORKING).
 * timeoutMs: sobrescreve o timeout desta chamada.
 */
export interface GatewayCallOptions {
  interactive?: boolean;
  timeoutMs?: number;
}

const envNumber = (name: string, fallback: number): number => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const queryTimeoutMs = (): number => envNumber("WAHA_QUERY_TIMEOUT_MS", 20000);
export const interactiveTimeoutMs = (): number => envNumber("WAHA_INTERACTIVE_TIMEOUT_MS", 8000);
export const contactsImportMax = (): number => envNumber("WAHA_CONTACTS_IMPORT_MAX", 20000);

export interface GatewayMediaInput {
  type: "image" | "video" | "audio" | "voice" | "document";
  url?: string;
  path?: string;
  base64?: string;
  mimetype: string;
  filename?: string;
  caption?: string;
  replyTo?: string;
}

export interface GatewaySendResult {
  id: string | null;
  raw: any;
}

export interface GatewayCheckResult {
  exists: boolean;
  chatId: string | null;
}

export interface GatewayContact {
  id: string;
  name: string | null;
}

export interface GatewayContactsPage {
  contacts: GatewayContact[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface GatewayGroup {
  id: string;
  subject: string;
  participants?: Array<{ id: string; role: string }>;
}

const CONTACTS_PAGE_MAX = 500;

const assertWaha = (whatsapp: GatewayConnection): void => {
  if (!isWahaProvider(whatsapp as any)) {
    throw new WhatsAppGatewayError(
      "WAHA_PROVIDER_NOT_WAHA",
      `Conexão ${whatsapp.id} não usa WAHA (provider=${whatsapp.provider}); use o ramo legado`
    );
  }
};

const resolveTimeout = (opts: GatewayCallOptions = {}): number => {
  if (opts.timeoutMs) return opts.timeoutMs;
  return opts.interactive ? interactiveTimeoutMs() : queryTimeoutMs();
};

const toGatewayError = (error: any, session: string, op: string): WhatsAppGatewayError => {
  if (error instanceof WhatsAppGatewayError) return error;

  const code = error?.code;
  if (code === "ECONNABORTED" || code === "ETIMEDOUT") {
    return new WhatsAppGatewayError(
      "WAHA_TIMEOUT",
      `WAHA não respondeu a ${op} (sessão ${session}) dentro do tempo limite`
    );
  }

  const status: number | undefined = error?.response?.status;
  if (!status) {
    return new WhatsAppGatewayError(
      "WAHA_UNREACHABLE",
      `WAHA inacessível em ${op}${code ? ` (${code})` : ""}`
    );
  }

  const body = error?.response?.data;
  const bodyError = typeof body?.error === "string" ? body.error : "";

  if (status === 422 && bodyError.includes("does not exist")) {
    return new WhatsAppGatewayError(
      "WAHA_SESSION_NOT_FOUND",
      `Sessão WAHA ${session} não existe; reinicie a conexão do WhatsApp`,
      status
    );
  }
  if (status === 422 && (body?.expected || bodyError.includes("Session status"))) {
    return new WhatsAppGatewayError(
      "WAHA_SESSION_NOT_WORKING",
      `Sessão ${session} não está conectada (status ${body?.status ?? "desconhecido"}) em ${op}`,
      status
    );
  }
  if (status === 404) {
    return new WhatsAppGatewayError("WAHA_NOT_FOUND", `WAHA: recurso não encontrado em ${op}`, status);
  }
  return new WhatsAppGatewayError(
    "WAHA_HTTP_ERROR",
    `WAHA respondeu ${status} em ${op}${bodyError ? `: ${bodyError}` : ""}`,
    status
  );
};

const run = async <T>(session: string, op: string, fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (error) {
    throw toGatewayError(error, session, op);
  }
};

/** Checagem rápida de status: falha antes da consulta se a sessão não estiver WORKING. */
const ensureWorking = async (session: string, timeout: number): Promise<void> => {
  let info: any;
  try {
    info = await run(session, "getSessionStatus", () =>
      new WahaClient().getSessionStatus(session, timeout)
    );
  } catch (error) {
    if (error instanceof WhatsAppGatewayError && error.status === 404) {
      throw new WhatsAppGatewayError(
        "WAHA_SESSION_NOT_FOUND",
        `Sessão WAHA ${session} não existe; reinicie a conexão do WhatsApp`,
        404
      );
    }
    throw error;
  }
  if (info?.status !== "WORKING") {
    throw new WhatsAppGatewayError(
      "WAHA_SESSION_NOT_WORKING",
      `Sessão ${session} não está conectada (status ${info?.status ?? "desconhecido"})`
    );
  }
};

const digitsOf = (value: string): string => String(value ?? "").replace(/\D/g, "");

const resolveFile = async (media: GatewayMediaInput): Promise<Record<string, unknown>> => {
  const sources = [media.url, media.path, media.base64].filter(Boolean).length;
  if (sources !== 1) {
    throw new WhatsAppGatewayError(
      "WAHA_INVALID_INPUT",
      "Mídia exige exatamente uma fonte: url, path ou base64"
    );
  }
  if (!media.mimetype) {
    throw new WhatsAppGatewayError("WAHA_INVALID_INPUT", "Mídia exige mimetype");
  }
  const file: Record<string, unknown> = { mimetype: media.mimetype };
  if (media.filename) file.filename = media.filename;
  if (media.url) {
    file.url = media.url;
  } else if (media.path) {
    file.data = (await fs.promises.readFile(media.path)).toString("base64");
  } else {
    file.data = media.base64;
  }
  return file;
};

const pickId = (raw: any): string | null => {
  if (typeof raw?.id === "string") return raw.id;
  if (typeof raw?.id?._serialized === "string") return raw.id._serialized;
  return null;
};

const sendText = async (
  whatsapp: GatewayConnection,
  chatId: string,
  text: string,
  opts: { replyTo?: string } = {}
): Promise<GatewaySendResult> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  const target = getWahaChatId(String(chatId));
  const raw = await run(session, "sendText", () =>
    new WahaClient().sendText({
      session,
      chatId: target,
      text,
      ...(opts.replyTo ? { reply_to: opts.replyTo } : {})
    })
  );
  return { id: pickId(raw), raw };
};

const sendMedia = async (
  whatsapp: GatewayConnection,
  chatId: string,
  media: GatewayMediaInput
): Promise<GatewaySendResult> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  const target = getWahaChatId(String(chatId));
  const file = await resolveFile(media);
  const client = new WahaClient();

  const base: WahaMessageInput & { reply_to?: string } = {
    session,
    chatId: target,
    file: file as WahaMessageInput["file"],
    ...(media.replyTo ? { reply_to: media.replyTo } : {})
  };
  const withCaption = media.caption ? { caption: media.caption } : {};

  let raw: any;
  switch (media.type) {
    case "image":
      raw = await run(session, "sendImage", () =>
        client.sendImage({ ...base, ...withCaption })
      );
      break;
    case "video":
      raw = await run(session, "sendVideo", () =>
        client.sendVideo({ ...base, ...withCaption, convert: false })
      );
      break;
    case "voice":
      raw = await run(session, "sendVoice", () =>
        client.sendVoice({ ...base, convert: true })
      );
      break;
    case "audio":
    case "document":
      raw = await run(session, "sendFile", () =>
        client.sendFile({ ...base, ...withCaption })
      );
      break;
    default:
      throw new WhatsAppGatewayError(
        "WAHA_INVALID_INPUT",
        `Tipo de mídia não suportado: ${(media as any).type}`
      );
  }
  return { id: pickId(raw), raw };
};

const sendSeen = async (whatsapp: GatewayConnection, chatId: string): Promise<void> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  await run(session, "sendSeen", () =>
    new WahaClient().sendSeen(session, getWahaChatId(String(chatId)))
  );
};

const startTyping = async (whatsapp: GatewayConnection, chatId: string): Promise<void> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  await run(session, "startTyping", () =>
    new WahaClient().startTyping(session, getWahaChatId(String(chatId)))
  );
};

const stopTyping = async (whatsapp: GatewayConnection, chatId: string): Promise<void> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  await run(session, "stopTyping", () =>
    new WahaClient().stopTyping(session, getWahaChatId(String(chatId)))
  );
};

const checkExists = async (
  whatsapp: GatewayConnection,
  number: string,
  opts: GatewayCallOptions = {}
): Promise<GatewayCheckResult> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  const phone = digitsOf(number);
  if (!phone) {
    throw new WhatsAppGatewayError("WAHA_INVALID_INPUT", "Número vazio em checkExists");
  }
  const timeout = resolveTimeout(opts);
  if (opts.interactive) await ensureWorking(session, timeout);

  const res = await run(session, "checkExists", () =>
    new WahaClient().checkExists(session, phone, timeout)
  );
  const exists = res?.numberExists === true;
  return {
    exists,
    chatId: exists ? res.chatId || getWahaChatId(phone) : null
  };
};

/** Retorna a URL da foto ou null (sem foto, privacidade ou 404). Outros erros são lançados. */
const getProfilePicture = async (
  whatsapp: GatewayConnection,
  contactId: string,
  opts: GatewayCallOptions = {}
): Promise<string | null> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  const timeout = resolveTimeout(opts);
  try {
    if (opts.interactive) await ensureWorking(session, timeout);
    const res = await run(session, "getProfilePicture", () =>
      new WahaClient().getProfilePicture(session, getWahaChatId(String(contactId)), false, timeout)
    );
    const url = res?.profilePictureURL ?? res?.url ?? null;
    return typeof url === "string" && url.length > 0 ? url : null;
  } catch (error) {
    if (error instanceof WhatsAppGatewayError && error.status === 404) return null;
    throw error;
  }
};

const getGroup = async (
  whatsapp: GatewayConnection,
  groupId: string,
  opts: { withParticipants?: boolean } & GatewayCallOptions = {}
): Promise<GatewayGroup> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  const id = getWahaChatId(String(groupId), true);
  const timeout = resolveTimeout(opts);
  const client = new WahaClient();
  const info = await run(session, "getGroup", () => client.getGroup(session, id, timeout));
  const group: GatewayGroup = {
    id: info?.id || id,
    subject: info?.subject || ""
  };
  if (opts.withParticipants) {
    const participants = await run(session, "getGroupParticipants", () =>
      client.getGroupParticipants(session, id, timeout)
    );
    group.participants = participants.map((p: any) => ({
      id: p.id,
      role: p.role
    }));
  }
  return group;
};

const normalizeContactId = (raw: any): string | null => {
  if (typeof raw?.id === "string") return raw.id;
  if (typeof raw?.id?._serialized === "string") return raw.id._serialized;
  return null;
};

/** Uma página de contatos (WAHA não devolve total; hasMore = página cheia). */
const getContacts = async (
  whatsapp: GatewayConnection,
  opts: { limit?: number; offset?: number } & GatewayCallOptions = {}
): Promise<GatewayContactsPage> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  const limit = Math.max(1, Math.min(opts.limit ?? 100, 1000));
  const offset = Math.max(0, opts.offset ?? 0);
  const timeout = resolveTimeout(opts);
  const rows = await run(session, "getContacts", () =>
    new WahaClient().getContactsPage(session, limit, offset, timeout)
  );
  const contacts: GatewayContact[] = [];
  for (const raw of rows) {
    const id = normalizeContactId(raw);
    if (!id) continue;
    contacts.push({ id, name: raw?.name || raw?.pushname || raw?.shortName || null });
  }
  return { contacts, limit, offset, hasMore: rows.length >= limit };
};

/**
 * Percorre as páginas de getContacts com proteções:
 * - deduplica por id;
 * - para quando uma página não traz id novo (WAHA que ignora offset não gera laço);
 * - limite total (WAHA_CONTACTS_IMPORT_MAX, padrão 20000) com aviso no log.
 */
const getAllContacts = async (
  whatsapp: GatewayConnection,
  opts: { pageSize?: number; maxContacts?: number } = {}
): Promise<GatewayContact[]> => {
  const pageSize = opts.pageSize ?? 200;
  const maxContacts = opts.maxContacts ?? contactsImportMax();
  const byId = new Map<string, GatewayContact>();
  let offset = 0;

  for (let page = 0; page < CONTACTS_PAGE_MAX; page += 1) {
    const result = await getContacts(whatsapp, { limit: pageSize, offset });
    let added = 0;
    let capped = false;

    for (const contact of result.contacts) {
      if (byId.has(contact.id)) continue;
      if (byId.size >= maxContacts) {
        capped = true;
        break;
      }
      byId.set(contact.id, contact);
      added += 1;
    }

    if (capped || (byId.size >= maxContacts && result.hasMore)) {
      logger.warn(
        `WAHA getAllContacts: limite de ${maxContacts} contatos atingido (WAHA_CONTACTS_IMPORT_MAX); importação parcial`
      );
      break;
    }
    if (!result.hasMore) break;
    if (added === 0) {
      logger.warn(
        `WAHA getAllContacts: página sem id novo no offset ${offset}; paginação interrompida`
      );
      break;
    }
    offset += pageSize;
  }

  return [...byId.values()];
};

const rejectCall = async (
  whatsapp: GatewayConnection,
  from: string,
  callId: string
): Promise<void> => {
  assertWaha(whatsapp);
  const session = getWahaSessionName(whatsapp);
  await run(session, "rejectCall", () =>
    new WahaClient().rejectCall(session, getWahaChatId(String(from)), callId)
  );
};

export const WhatsAppGateway = {
  sendText,
  sendMedia,
  sendSeen,
  startTyping,
  stopTyping,
  checkExists,
  getProfilePicture,
  getGroup,
  getContacts,
  getAllContacts,
  rejectCall
};

export default WhatsAppGateway;
