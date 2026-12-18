import axios from "axios";
import { isNil } from "lodash";
import { logger } from "../../../utils/logger";
import { sanitizeError } from "../../WahaServices/safeError";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import { BotContext } from "./types";
import { Budget, createBudget } from "./budget";

/**
 * Typebot (etapa 3a). Contrato da API v1: POST {url}/api/v1/typebots/{slug}/startChat e
 * POST {url}/api/v1/sessions/{id}/continueChat. Retry seguro por marcadores:
 *   typebot_reply      resposta da API (sessionId, mensagens, escolha): não chama a API de novo
 *   typebot_sent:<i>   item i enviado: o retry continua do item seguinte ao último enviado
 * Só erro DA API (4xx/5xx/timeout/rede) zera a sessão. Falha de envio ao WhatsApp não zera.
 */

export interface TypebotIntegration {
  id?: number;
  urlN8N?: string | null;
  typebotSlug?: string | null;
  typebotExpires?: number | null;
  typebotKeywordFinish?: string | null;
  typebotKeywordRestart?: string | null;
  typebotUnknownMessage?: string | null;
  typebotDelayMessage?: number | null;
  typebotRestartMessage?: string | null;
}

export interface TypebotHttp {
  post(url: string, data: unknown, timeoutMs: number): Promise<{ data: any }>;
}

export const typebotTimeoutMs = (): number => Number(process.env.TYPEBOT_TIMEOUT_MS) || 15000;

const defaultHttp: TypebotHttp = {
  post: (url, data, timeoutMs) =>
    axios.post(url, data, {
      timeout: timeoutMs,
      headers: { "Content-Type": "application/json", Accept: "application/json" }
    })
};

// ---- rich text -> texto do WhatsApp

interface RichNode {
  text?: string;
  type?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  url?: string;
  children?: RichNode[];
}

/** Renderiza um nó do rich text: filhos primeiro, depois link, negrito, itálico e sublinhado. */
const renderNode = (node: RichNode): string => {
  let text = typeof node.text === "string" ? node.text : "";
  if (Array.isArray(node.children)) text += node.children.map(renderNode).join("");
  if (node.url) return `[${text}](${node.url})`;
  if (node.bold) text = `*${text}*`;
  if (node.italic) text = `_${text}_`;
  if (node.underline) text = `~${text}~`;
  return text;
};

/** Texto do rich text do Typebot: blocos separados por quebra de linha. */
export const richTextToText = (content: { richText?: RichNode[] } | undefined): string => {
  const blocks = content?.richText ?? [];
  return blocks.map(block => (block.children ?? []).map(renderNode).join("")).join("\n");
};

export interface TypebotDeps {
  http: TypebotHttp;
  sleep: (ms: number) => Promise<void>;
  budget: Budget;
}

const defaultDeps = (): TypebotDeps => ({
  http: defaultHttp,
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  budget: createBudget()
});

interface FlowReply {
  sessionId: string;
  messages: any[];
  input?: any;
}

/** Resposta da API guardada no marcador (o que o retry reaproveita). */
const fromApi = (sessionId: string, data: any): FlowReply => ({
  sessionId,
  messages: Array.isArray(data?.messages) ? data.messages : [],
  input: data?.input
});

/**
 * Executa um turno do Typebot. Retorna "skipped" quando a sessão está inativa (typebotStatus falso).
 * Retry: reaproveita a resposta da API e continua do item seguinte ao último enviado.
 */
export const runTypebot = async (
  ctx: BotContext,
  integration: TypebotIntegration,
  depsOverride: Partial<TypebotDeps> = {}
): Promise<"handled" | "skipped"> => {
  const deps: TypebotDeps = { ...defaultDeps(), ...depsOverride };
  const ticket = ctx.ticket;
  const steps = ctx.steps;
  const url = String(integration.urlN8N || "");
  const body = ctx.msg.body;
  const delayMs = Number(integration.typebotDelayMessage) || 0;
  const finish = integration.typebotKeywordFinish;
  const restart = integration.typebotKeywordRestart;
  const unknown = String(integration.typebotUnknownMessage || "");

  /** Chamada à API do Typebot: erro dela zera a sessão (e só ele). */
  const api = async (fn: (timeoutMs: number) => Promise<any>): Promise<any> => {
    try {
      return await fn(deps.budget.cap(typebotTimeoutMs()));
    } catch (error) {
      await ticket.update({ typebotSessionId: null });
      logger.warn({ event: "typebot_api_failed", ticketId: ticket.id, error: sanitizeError(error) }, "[Typebot] API falhou; sessão zerada");
      throw error;
    }
  };

  try {
    // ---- 1. resposta do fluxo (uma vez; o retry reaproveita)
    let rawReply = await steps.done("typebot_reply");
    if (rawReply === null && body !== restart && body !== finish) {
      const expires = Number(integration.typebotExpires) || 0;
      const limite = new Date();
      limite.setMinutes(limite.getMinutes() - expires);
      if (expires > 0 && ticket.updatedAt < limite) {
        await ticket.update({ typebotSessionId: null });
        await ticket.reload();
      }

      let reply: FlowReply;
      if (isNil(ticket.typebotSessionId)) {
        const data = await api(timeoutMs =>
          deps.http.post(`${url}/api/v1/typebots/${integration.typebotSlug}/startChat`, {
            isStreamEnabled: true,
            message: "string",
            resultId: "string",
            isOnlyRegistering: false,
            prefilledVariables: { number: ctx.contact.number, pushName: ctx.msg.pushName || "" }
          }, timeoutMs).then(r => r.data)
        );
        reply = fromApi(data.sessionId, data);
        if (reply.messages.length === 0) {
          // legado: sem mensagens na abertura, a mensagem do cliente vai ao fluxo
          const cont = await api(timeoutMs =>
            deps.http.post(`${url}/api/v1/sessions/${reply.sessionId}/continueChat`, { message: body }, timeoutMs).then(r => r.data)
          );
          reply = fromApi(reply.sessionId, cont);
        }
      } else {
        if (!ticket.typebotStatus) return "skipped";
        const sessionId = String(ticket.typebotSessionId);
        const cont = await api(timeoutMs =>
          deps.http.post(`${url}/api/v1/sessions/${sessionId}/continueChat`, { message: body }, timeoutMs).then(r => r.data)
        );
        reply = fromApi(sessionId, cont);
      }
      // resposta gravada ANTES de persistir a sessão no ticket: se cair entre as duas, o retry não refaz o startChat
      rawReply = JSON.stringify(reply);
      await steps.mark("typebot_reply", rawReply);
    }

    // persiste a sessão (idempotente: só grava se o ticket ainda não tem essa sessão)
    if (rawReply !== null) {
      const saved: FlowReply = JSON.parse(rawReply);
      if (saved.sessionId && String(ticket.typebotSessionId) !== saved.sessionId) {
        await ticket.update({
          typebotSessionId: saved.sessionId,
          typebotStatus: true,
          useIntegration: true,
          integrationId: integration.id
        });
      }
    }

    // ---- 2. palavras de reinício e encerramento
    if (body === restart) {
      await steps.done("typebot_restart").then(async done => {
        if (done !== null) return;
        await ticket.update({ typebotSessionId: null });
        await ticket.reload();
        await ctx.sender.sendText(String(integration.typebotRestartMessage || ""));
        await steps.mark("typebot_restart");
      });
      return "handled";
    }
    if (body === finish) {
      if ((await steps.done("typebot_finish")) === null) {
        await UpdateTicketService({
          ticketData: { status: "closed", useIntegration: false, integrationId: null },
          ticketId: ticket.id,
          companyId: ticket.companyId
        });
        await steps.mark("typebot_finish");
      }
      return "handled";
    }

    // ---- 3. itens da resposta, um por vez, cada um com marcador
    const reply: FlowReply = rawReply ? JSON.parse(rawReply) : { sessionId: "", messages: [] };
    const actions = buildActions(reply, unknown);
    for (let i = 0; i < actions.length; i += 1) {
      if ((await steps.done(`typebot_sent:${i}`)) !== null) continue;
      const outcome = await performAction(actions[i], ctx, { delayMs, deps, integration, ticket });
      await steps.mark(`typebot_sent:${i}`);
      if (outcome === "stop") break;
    }
    return "handled";
  } catch (error) {
    // falha de envio (WhatsApp) não zera a sessão; erro da API já zerou em api()
    logger.warn({ event: "typebot_failed", ticketId: ticket.id, error: sanitizeError(error) }, "[Typebot] turno falhou; o retry continua do ponto");
    throw error;
  }
};

type Action =
  | { kind: "text"; text: string }
  | { kind: "audio"; url: string }
  | { kind: "image"; url: string };

/** Lista de ações do turno: mensagens do fluxo e a escolha (se houver). Sem mensagens: a de não entendi. */
const buildActions = (reply: FlowReply, unknown: string): Action[] => {
  if (reply.messages.length === 0) return [{ kind: "text", text: unknown }];
  const actions: Action[] = [];
  for (const message of reply.messages) {
    if (message.type === "text") {
      let text = richTextToText(message.content);
      if (text === "Invalid message. Please, try again.") text = unknown;
      actions.push({ kind: "text", text });
    } else if (message.type === "audio") {
      actions.push({ kind: "audio", url: message.content.url });
    } else if (message.type === "image") {
      actions.push({ kind: "image", url: message.content.url });
    }
  }
  if (reply.input?.type === "choice input") {
    const lines = (reply.input.items ?? []).map((item: any) => `▶️ ${item.content}`).join("\n");
    actions.push({ kind: "text", text: lines });
  }
  return actions;
};

/** Executa uma ação. "stop": o comando do fluxo encerra o turno (ex.: transferir). */
const performAction = async (
  action: Action,
  ctx: BotContext,
  p: { delayMs: number; deps: TypebotDeps; integration: TypebotIntegration; ticket: any }
): Promise<"done" | "stop"> => {
  if (action.kind === "text" && action.text.startsWith("#")) {
    let cmd: any = null;
    try {
      cmd = JSON.parse(action.text.replace("#", ""));
    } catch (_) {
      cmd = null; // "#" sem JSON válido é texto comum
    }
    if (cmd) {
      if (cmd.stopBot && isNil(cmd.userId) && isNil(cmd.queueId)) {
        await p.ticket.update({ useIntegration: false });
        return "stop";
      }
      if (!isNil(cmd.queueId) && cmd.queueId > 0) {
        await UpdateTicketService({
          ticketData: {
            queueId: cmd.queueId,
            ...(isNil(cmd.userId) || cmd.userId <= 0 ? {} : { userId: cmd.userId }),
            chatbot: false,
            useIntegration: false,
            integrationId: null
          },
          ticketId: p.ticket.id,
          companyId: p.ticket.companyId
        });
        // UpdateTicketService (legado) ignora useIntegration/integrationId: aplica direto no ticket
        await p.ticket.update({ useIntegration: false, integrationId: null });
        return "stop";
      }
    }
  }
  await typed(ctx, p.delayMs, p.deps, async () => {
    if (action.kind === "text") await ctx.sender.sendText(action.text);
    if (action.kind === "audio") await ctx.sender.sendMedia({ type: "voice", url: action.url, mimetype: "audio/mp4" });
    if (action.kind === "image") await ctx.sender.sendMedia({ type: "image", url: action.url, mimetype: "image/png" });
  });
  return "done";
};

/** Presença "digitando" + atraso (typebotDelayMessage) + envio. O "parar de digitar" roda sempre. */
const typed = async (ctx: BotContext, delayMs: number, deps: TypebotDeps, send: () => Promise<void>) => {
  await ctx.sender.startTyping();
  try {
    await deps.sleep(delayMs);
    await send();
  } finally {
    await ctx.sender.stopTyping();
  }
};
