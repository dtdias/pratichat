import fs from "fs";
import path from "path";
import Setting from "../../../../models/Setting";
import UpdateTicketService from "../../../TicketServices/UpdateTicketService";
import formatBody from "../../../../helpers/Mustache";
import { logger } from "../../../../utils/logger";
import { sanitizeError } from "../../../WahaServices/safeError";
import { runStep } from "../../automation/steps";
import { asBotStage } from "../botStage";
import { Budget, createBudget } from "../budget";
import { BotContext } from "../types";
import { buildAsaasPlan, FINISH_TEXT, OPSS_TEXT, PlanItem } from "./asaas";
import { cleanDocument, isNumericText, isValidCpfCnpj } from "./cpf";
import { BillingHttp, defaultBillingHttp, isTransientHttpError } from "./http";
import { pixQrToPng } from "./qr";
import {
  markTrustUnlock,
  reserveTrustUnlock,
  trustUnlockLimitText,
  trustUnlockState,
  UnlockState
} from "./trustUnlock";
import {
  buildMkauthPlan,
  mkauthConfigFrom,
  MkauthConfig,
  UNLOCK_FAIL_TEXT,
  UNLOCK_OK_TEXT_1,
  UNLOCK_OK_TEXT_2,
  unlockMkauth
} from "./mkauth";
import {
  buildIxc2ViaPlan,
  buildIxcTrustPlan,
  ixcConfigFrom,
  IxcConfig,
  IxcHooks,
  ixcDesbloqueio,
  ixcRadusuariosOk,
  IXC_UNLOCK_CHECK_TEXT,
  IXC_UNLOCK_FAIL_TEXT,
  IXC_UNLOCK_OK_DONE_TEXT,
  IXC_UNLOCK_RETIRE_TEXT
} from "./ixc";

/**
 * 2ª via e desbloqueio no WAHA. Duas filas, cada uma com seu fluxo:
 *  - "2ª Via de Boleto" / "2 Via de Boleto": um provedor por mensagem, nesta ordem: Asaas (setting "asaas"),
 *    MK-Auth (ipmkauth + clientidmkauth + clientsecretmkauth), IXC (ipixc + tokenixc). Sem nenhum: log
 *    billing_not_configured e o fluxo normal segue.
 *  - "Religue de Confiança" / "Liberação em Confiança": só o desbloqueio do IXC (ipixc + tokenixc).
 *
 * Marcadores (retry seguro):
 *   billing_invalid       CPF/CNPJ inválido (1x)
 *   billing_wait          "Aguarde!" (1x)
 *   billing_plan          plano montado a partir das consultas ao ERP (consultas NÃO se repetem no retry)
 *   billing_sent:<i>      item i concluído (retry segue do próximo; no desbloqueio, o resultado)
 *   mkauth_unlock         resultado da AÇÃO de desbloqueio MK-Auth ("ok" | "failed" | "limited")
 *   ixc_unlock            resultado da AÇÃO de desbloqueio IXC (JSON: outcome e mensagem do ERP)
 */

export const BILLING_QUEUE_NAMES = ["2ª Via de Boleto", "2 Via de Boleto"];
export const TRUST_QUEUE_NAMES = ["Religue de Confiança", "Liberação em Confiança"];
export const isBillingQueue = (name: string | null | undefined): boolean => !!name && BILLING_QUEUE_NAMES.includes(name);
export const isTrustQueue = (name: string | null | undefined): boolean => !!name && TRUST_QUEUE_NAMES.includes(name);

export type UnlockOutcome = "ok" | "failed" | "limited";
type Provider = "mkauth" | "ixc";

export interface BillingDeps {
  http: BillingHttp;
  budget: Budget;
  /** valor do setting ("" se ausente) */
  readSetting(companyId: number, key: string): Promise<string>;
  sleep(ms: number): Promise<void>;
  /** intervalo entre mensagens (legado: 2 s). BILLING_SEND_DELAY_MS */
  sendDelayMs: number;
  makeQr(file: string, payload: string): Promise<void>;
  deleteFile(file: string): void;
  publicFolder: string;
  close(ticketId: number, companyId: number): Promise<void>;
  /** desbloqueio de confiança no MK-Auth (ação no ERP; chamada no máximo uma vez por mensagem) */
  unlock(companyId: number, uuid: string): Promise<void>;
  /** desbloqueio no IXC: contrato → resposta do ERP (ação) */
  ixcUnlock(companyId: number, contractId: number): Promise<{ tipo?: string; mensagem?: string }>;
  /** rádio do cliente no IXC (leitura): true = resposta de sucesso */
  ixcRadusuarios(companyId: number, clientId: number): Promise<boolean>;
  /** limite por cliente e provedor: true = pode agir (primeira vez na janela) */
  reserveUnlock(provider: Provider, companyId: number, clientId: string): Promise<boolean>;
  /** registra o resultado da ação na janela */
  markUnlock(provider: Provider, companyId: number, clientId: string, state: UnlockState): Promise<void>;
  /** estado da janela (para escolher o aviso certo) */
  unlockState(provider: Provider, companyId: number, clientId: string): Promise<UnlockState | null>;
}

export const billingSendDelayMs = (): number =>
  process.env.BILLING_SEND_DELAY_MS !== undefined && process.env.BILLING_SEND_DELAY_MS !== ""
    ? Number(process.env.BILLING_SEND_DELAY_MS)
    : 2000;

const defaultDeps = (): BillingDeps => {
  const readSetting = async (companyId: number, key: string): Promise<string> => {
    const row = await Setting.findOne({ where: { key, companyId } });
    return String(row?.value ?? "").trim();
  };
  const http = defaultBillingHttp;
  return {
    http,
    budget: createBudget(),
    readSetting,
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    sendDelayMs: billingSendDelayMs(),
    makeQr: pixQrToPng,
    deleteFile: file => {
      try {
        fs.unlinkSync(file);
      } catch (_) {
        // já removido
      }
    },
    publicFolder: path.resolve(__dirname, "..", "..", "..", "..", "..", "public"),
    close: (ticketId, companyId) =>
      UpdateTicketService({ ticketData: { status: "closed" }, ticketId, companyId }).then(() => undefined),
    unlock: async (companyId, uuid) => {
      const cfg = await mkauthConfigOf(companyId, readSetting);
      if (!cfg) throw new Error("MK-Auth não configurado no momento do desbloqueio");
      await unlockMkauth(cfg, { http, budget: createBudget() }, uuid);
    },
    ixcUnlock: async (companyId, contractId) => {
      const cfg = await ixcConfigOf(companyId, readSetting);
      if (!cfg) throw new Error("IXC não configurado no momento do desbloqueio");
      return ixcDesbloqueio(cfg, { http, budget: createBudget() }, contractId);
    },
    ixcRadusuarios: async (companyId, clientId) => {
      const cfg = await ixcConfigOf(companyId, readSetting);
      if (!cfg) return false;
      return ixcRadusuariosOk(cfg, { http, budget: createBudget() }, clientId);
    },
    reserveUnlock: (provider, companyId, clientId) => reserveTrustUnlock(provider, companyId, clientId),
    markUnlock: (provider, companyId, clientId, state) => markTrustUnlock(provider, companyId, clientId, state),
    unlockState: (provider, companyId, clientId) => trustUnlockState(provider, companyId, clientId)
  };
};

const mkauthConfigOf = async (
  companyId: number,
  readSetting: (companyId: number, key: string) => Promise<string>
): Promise<MkauthConfig | null> => {
  const ip = await readSetting(companyId, "ipmkauth");
  const clientId = await readSetting(companyId, "clientidmkauth");
  const clientSecret = await readSetting(companyId, "clientsecretmkauth");
  if (ip === "" || clientId === "" || clientSecret === "") return null;
  return mkauthConfigFrom({ ip, clientId, clientSecret });
};

const ixcConfigOf = async (
  companyId: number,
  readSetting: (companyId: number, key: string) => Promise<string>
): Promise<IxcConfig | null> => {
  const ip = await readSetting(companyId, "ipixc");
  const token = await readSetting(companyId, "tokenixc");
  if (ip === "" || token === "") return null;
  return ixcConfigFrom({ ip, token });
};

type Chosen =
  | { kind: "asaas"; token: string }
  | { kind: "mkauth"; cfg: MkauthConfig }
  | { kind: "ixc"; cfg: IxcConfig };

/** 2ª via: um provedor por mensagem (Asaas → MK-Auth → IXC). Loga o que não está configurado. */
const chooseBillingProvider = async (ctx: BotContext, deps: BillingDeps): Promise<Chosen | null> => {
  const asaasToken = await deps.readSetting(ctx.companyId, "asaas");
  const mk = await mkauthConfigOf(ctx.companyId, deps.readSetting);
  const ixc = await ixcConfigOf(ctx.companyId, deps.readSetting);

  if (asaasToken !== "") {
    if (mk || ixc) logger.warn({ event: "billing_provider_ignored", ticketId: ctx.ticket.id, ignored: [mk ? "mkauth" : null, ixc ? "ixc" : null].filter(Boolean), note: "respondeu o Asaas" }, "[2ª via] mais de um provedor configurado; o Asaas responde nesta mensagem");
    return { kind: "asaas", token: asaasToken };
  }
  if (mk) return { kind: "mkauth", cfg: mk };
  if (ixc) return { kind: "ixc", cfg: ixc };
  logger.warn({ event: "billing_not_configured", ticketId: ctx.ticket.id, companyId: ctx.companyId }, "[2ª via] fila de 2ª via sem nenhum provedor configurado");
  return null;
};

/** Religue de confiança: só IXC. */
const chooseTrustProvider = async (ctx: BotContext, deps: BillingDeps): Promise<IxcConfig | null> => {
  const ixc = await ixcConfigOf(ctx.companyId, deps.readSetting);
  if (!ixc) {
    logger.warn({ event: "billing_not_configured", ticketId: ctx.ticket.id, companyId: ctx.companyId, queue: "religue" }, "[religue] IXC não configurado para liberação em confiança");
  }
  return ixc;
};

/**
 * Ganchos do IXC para o plano: janela de 48 h (leitura, antes do texto "vou desbloquear") e marcador
 * ixc_printed:<fatura> (get_boleto não se repete no retry). Marcadores com TTL de marcador comum (7 dias).
 */
const ixcHooksOf = (ctx: BotContext, deps: BillingDeps, steps: BotContext["steps"]): IxcHooks => ({
  unlockState: clientId => deps.unlockState("ixc", ctx.companyId, String(clientId)),
  printed: {
    get: invoiceId => steps.done(`ixc_printed:${invoiceId}`),
    set: async invoiceId => {
      await steps.mark(`ixc_printed:${invoiceId}`, "ok");
    }
  }
});

const safeId = (id: string): string => String(id).replace(/[^a-zA-Z0-9_-]/g, "") || "msg";

const sendItem = async (item: Exclude<PlanItem, { kind: "unlock" }>, index: number, ctx: BotContext, deps: BillingDeps): Promise<void> => {
  if (item.kind === "text") {
    await ctx.sender.sendText(item.text);
    return;
  }
  if (item.kind === "close") {
    await deps.close(ctx.ticket.id, ctx.companyId);
    return;
  }
  // QR do Pix: PNG temporário, apagado em qualquer caminho
  const file = path.join(deps.publicFolder, `billing-${ctx.ticket.id}-${safeId(ctx.msg.id)}-${index}.png`);
  try {
    fs.mkdirSync(deps.publicFolder, { recursive: true });
    await deps.makeQr(file, item.payload);
    await ctx.sender.sendMedia({ type: "image", path: file, mimetype: "image/png" });
  } finally {
    deps.deleteFile(file);
  }
};

/**
 * Desbloqueio MK-Auth: a AÇÃO roda no máximo uma vez (marcador mkauth_unlock, gravado logo após a chamada).
 * Limite por cliente ANTES da ação. O resultado vai para a janela e para o marcador.
 */
const runMkauthUnlock = async (clientId: string, ctx: BotContext, deps: BillingDeps): Promise<UnlockOutcome> => {
  let outcome = (await ctx.steps.done("mkauth_unlock")) as UnlockOutcome | null;
  if (outcome === null) {
    if (!(await deps.reserveUnlock("mkauth", ctx.companyId, clientId))) {
      outcome = "limited";
    } else {
      try {
        await deps.unlock(ctx.companyId, clientId);
        outcome = "ok";
      } catch (error) {
        logger.warn({ event: "billing_unlock_failed", ticketId: ctx.ticket.id, provider: "mkauth", error: sanitizeError(error) }, "[2ª via] desbloqueio falhou; não será repetido");
        outcome = "failed";
      }
      await deps.markUnlock("mkauth", ctx.companyId, clientId, outcome === "ok" ? "ok" : "failed");
    }
    await ctx.steps.mark("mkauth_unlock", outcome);
  }
  if (outcome === "ok") {
    await ctx.sender.sendText(formatBody(UNLOCK_OK_TEXT_1, ctx.contact as any));
    await ctx.sender.sendText(formatBody(UNLOCK_OK_TEXT_2, ctx.contact as any));
    return "ok";
  }
  if (outcome === "limited") {
    const state = await deps.unlockState("mkauth", ctx.companyId, clientId);
    logger.warn({ event: "billing_unlock_limited", ticketId: ctx.ticket.id, provider: "mkauth", state }, "[2ª via] janela de desbloqueio já usada; ERP não chamado");
    await ctx.sender.sendText(formatBody(trustUnlockLimitText(state), ctx.contact as any));
    return "limited";
  }
  await ctx.sender.sendText(formatBody(UNLOCK_FAIL_TEXT, ctx.contact as any));
  return "failed";
};

interface IxcRecord {
  outcome: UnlockOutcome;
  mensagem?: string;
}

/**
 * Desbloqueio IXC (2ª via ou religue). A AÇÃO (desbloqueio_confianca) roda no máximo uma vez: o resultado vai
 * para o marcador ixc_unlock logo após a chamada. Depois, as mensagens e o encerramento saem a partir do marcador.
 * Mensagens: a do ERP (quando vem) → rádio (leitura): confirmou → "Fiz os procedimentos"; senão → "retire o
 * equipamento" + "veja se voltou". Falha: mensagem do ERP (se houver) + erro, ticket aberto.
 */
const runIxcUnlock = async (item: Extract<PlanItem, { kind: "unlock" }>, ctx: BotContext, deps: BillingDeps): Promise<UnlockOutcome> => {
  const { steps, sender, contact } = ctx;
  const send = async (text: string) => {
    await deps.sleep(deps.sendDelayMs);
    await sender.sendText(formatBody(text, contact as any));
  };
  const clientId = Number(item.clientId);
  let rec: IxcRecord | null = null;
  const stored = await steps.done("ixc_unlock");
  if (stored !== null) rec = JSON.parse(stored) as IxcRecord;

  if (rec === null) {
    if (!(await deps.reserveUnlock("ixc", ctx.companyId, String(clientId)))) {
      rec = { outcome: "limited" };
    } else {
      try {
        const res = await deps.ixcUnlock(ctx.companyId, Number(item.contractId));
        rec = { outcome: res.tipo === "sucesso" ? "ok" : "failed", mensagem: res.mensagem ? String(res.mensagem) : undefined };
      } catch (error) {
        logger.warn({ event: "billing_unlock_failed", ticketId: ctx.ticket.id, provider: "ixc", error: sanitizeError(error) }, "[religue] desbloqueio falhou; não será repetido");
        rec = { outcome: "failed" };
      }
      await deps.markUnlock("ixc", ctx.companyId, String(clientId), rec.outcome === "ok" ? "ok" : "failed");
    }
    await steps.mark("ixc_unlock", JSON.stringify(rec));
  }

  if (rec.outcome === "limited") {
    const state = await deps.unlockState("ixc", ctx.companyId, String(clientId));
    logger.warn({ event: "billing_unlock_limited", ticketId: ctx.ticket.id, provider: "ixc", state }, "[religue] janela de desbloqueio já usada; ERP não chamado");
    await send(trustUnlockLimitText(state));
    return "limited";
  }
  if (rec.outcome === "failed") {
    if (rec.mensagem) await send(rec.mensagem);
    await send(IXC_UNLOCK_FAIL_TEXT);
    return "failed";
  }
  if (rec.mensagem) await send(rec.mensagem);
  const confirmed = await deps.ixcRadusuarios(ctx.companyId, clientId).catch(() => false);
  if (confirmed) {
    await send(IXC_UNLOCK_OK_DONE_TEXT);
  } else {
    await send(IXC_UNLOCK_RETIRE_TEXT);
    await send(IXC_UNLOCK_CHECK_TEXT);
  }
  await send(FINISH_TEXT);
  await deps.close(ctx.ticket.id, ctx.companyId);
  return "ok";
};

const runUnlockItem = (item: Extract<PlanItem, { kind: "unlock" }>, ctx: BotContext, deps: BillingDeps): Promise<UnlockOutcome> =>
  item.provider === "ixc" ? runIxcUnlock(item, ctx, deps) : runMkauthUnlock(item.uuid, ctx, deps);

/** Resultado já guardado de um desbloqueio (para o retry decidir se segue). */
const unlockOutcomeStored = async (item: Extract<PlanItem, { kind: "unlock" }>, ctx: BotContext): Promise<string | null> => {
  if (item.provider === "ixc") {
    const raw = await ctx.steps.done("ixc_unlock");
    return raw === null ? null : (JSON.parse(raw) as IxcRecord).outcome;
  }
  return ctx.steps.done("mkauth_unlock");
};

/** Executa o plano: cada item uma vez (marcadores). Desbloqueio que não deu "ok" para o plano. */
const runPlan = async (ctx: BotContext, items: PlanItem[], deps: BillingDeps): Promise<void> => {
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.kind === "unlock") {
      if ((await ctx.steps.done(`billing_sent:${i}`)) !== null) {
        if ((await unlockOutcomeStored(item, ctx)) !== "ok") break;
        continue;
      }
      if (deps.sendDelayMs > 0) await deps.sleep(deps.sendDelayMs);
      const outcome = await runUnlockItem(item, ctx, deps);
      await ctx.steps.mark(`billing_sent:${i}`, outcome);
      if (outcome !== "ok") break; // falha ou limite: ticket fica aberto para o atendente
      continue;
    }
    if ((await ctx.steps.done(`billing_sent:${i}`)) !== null) continue;
    if (deps.sendDelayMs > 0) await deps.sleep(deps.sendDelayMs);
    await sendItem(item, i, ctx, deps);
    await ctx.steps.mark(`billing_sent:${i}`);
  }
};

type Flow = "billing" | "trust";

/** Fluxo comum às duas filas: documento, aviso de inválido, "Aguarde", plano (marcado) e execução. */
const runFlow = (flow: Flow, ctx: BotContext, overrides: Partial<BillingDeps>): Promise<"handled" | "skipped"> =>
  asBotStage(async () => {
    if (ctx.msg.fromMe) return "skipped";
    const deps: BillingDeps = { ...defaultDeps(), ...overrides };
    const { steps, sender, ticket } = ctx;
    const fmt = (t: string): string => formatBody(t, ctx.contact as any);

    // legado: entrada que não é documento (ou com 2 caracteres ou menos) não responde (sem log)
    const doc = cleanDocument(ctx.msg.body);
    if (!isNumericText(doc) || doc.length <= 2) return "skipped";

    const chosen = flow === "billing" ? await chooseBillingProvider(ctx, deps) : null;
    const trustCfg = flow === "trust" ? await chooseTrustProvider(ctx, deps) : null;
    if (flow === "billing" && !chosen) return "skipped";
    if (flow === "trust" && !trustCfg) return "skipped";

    if (!isValidCpfCnpj(doc)) {
      await runStep(steps, "billing_invalid", async () => {
        await sender.sendText(fmt("Este CPF/CNPJ não é válido!\n\nPor favor tente novamente!\nOu digite *#* para voltar ao *Menu Anterior*"));
      });
      return "handled";
    }

    await runStep(steps, "billing_wait", async () => {
      await sender.sendText(fmt("Aguarde! Estamos consultando na base de dados!"));
    });

    let raw = await steps.done("billing_plan");
    if (raw === null) {
      const provider = chosen ? chosen.kind : "ixc";
      let items: PlanItem[];
      try {
        if (flow === "trust") {
          items = await buildIxcTrustPlan(doc, trustCfg as IxcConfig, { http: deps.http, budget: deps.budget, hooks: ixcHooksOf(ctx, deps, steps) }, fmt);
        } else if (chosen!.kind === "asaas") {
          items = await buildAsaasPlan(doc, { http: deps.http, budget: deps.budget, token: chosen!.token }, fmt);
        } else if (chosen!.kind === "mkauth") {
          items = await buildMkauthPlan(doc, chosen!.cfg, { http: deps.http, budget: deps.budget }, fmt);
        } else {
          items = await buildIxc2ViaPlan(doc, chosen!.cfg, { http: deps.http, budget: deps.budget, hooks: ixcHooksOf(ctx, deps, steps) }, fmt);
        }
      } catch (error) {
        if (isTransientHttpError(error)) {
          logger.warn({ event: "billing_failed", ticketId: ticket.id, provider, transient: true, error: sanitizeError(error) }, "[2ª via] consulta falhou; o retry consulta de novo");
          throw error;
        }
        logger.warn({ event: "billing_failed", ticketId: ticket.id, provider, transient: false, error: sanitizeError(error) }, "[2ª via] consulta falhou");
        items = [{ kind: "text", text: fmt(OPSS_TEXT) }];
      }
      raw = JSON.stringify(items);
      await steps.mark("billing_plan", raw);
    }

    await runPlan(ctx, JSON.parse(raw) as PlanItem[], deps);
    return "handled";
  });

/**
 * Trata a mensagem na fila de 2ª via. "handled": o turno foi tratado (o fluxo para aqui). "skipped": nada
 * a fazer (sem provedor, mensagem sem documento, mensagem do atendente): o fluxo normal segue.
 */
export const runBilling = (ctx: BotContext, overrides: Partial<BillingDeps> = {}): Promise<"handled" | "skipped"> =>
  runFlow("billing", ctx, overrides);

/** Fila de religue / liberação em confiança (IXC). Mesmos marcadores e limite de 48 h do desbloqueio. */
export const runTrustUnlock = (ctx: BotContext, overrides: Partial<BillingDeps> = {}): Promise<"handled" | "skipped"> =>
  runFlow("trust", ctx, overrides);
