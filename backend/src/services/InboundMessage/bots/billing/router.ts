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
import { buildAsaasPlan, OPSS_TEXT, PlanItem } from "./asaas";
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

/**
 * 2ª via de boleto/Pix no WAHA. Gatilho: ticket na fila "2ª Via de Boleto" (nomes do legado). Um provedor
 * responde por mensagem, nesta ordem: Asaas (setting "asaas"), MK-Auth (ipmkauth + clientidmkauth +
 * clientsecretmkauth). IXC/"Religue de Confiança" ainda não portados (log billing_provider_pending).
 * Sem nenhum provedor: log billing_not_configured e o fluxo normal segue.
 *
 * Marcadores (retry seguro):
 *   billing_invalid       CPF/CNPJ inválido (1x)
 *   billing_wait          "Aguarde!" (1x)
 *   billing_plan          plano montado a partir das consultas ao ERP (consultas NÃO se repetem no retry)
 *   billing_sent:<i>      item i do plano concluído (retry segue do próximo; "failed" no desbloqueio para o plano)
 *   mkauth_unlock         resultado da AÇÃO de desbloqueio ("ok" | "failed"): checado antes de agir
 */

export const BILLING_QUEUE_NAMES = ["2ª Via de Boleto", "2 Via de Boleto"];
export const isBillingQueue = (name: string | null | undefined): boolean => !!name && BILLING_QUEUE_NAMES.includes(name);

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
  /** limite por cliente: true = pode agir (primeira vez na janela) */
  reserveUnlock(companyId: number, clientId: string): Promise<boolean>;
  /** registra o resultado da ação na janela */
  markUnlock(companyId: number, clientId: string, state: UnlockState): Promise<void>;
  /** estado da janela (para escolher o aviso certo) */
  unlockState(companyId: number, clientId: string): Promise<UnlockState | null>;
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
    reserveUnlock: (companyId, clientId) => reserveTrustUnlock("mkauth", companyId, clientId),
    markUnlock: (companyId, clientId, state) => markTrustUnlock("mkauth", companyId, clientId, state),
    unlockState: (companyId, clientId) => trustUnlockState("mkauth", companyId, clientId)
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

type Provider = { kind: "asaas"; token: string } | { kind: "mkauth"; cfg: MkauthConfig };

/** Um provedor por mensagem: Asaas, depois MK-Auth. Loga o que não está atendido (IXC, ou nenhum). */
const chooseProvider = async (ctx: BotContext, deps: BillingDeps): Promise<Provider | null> => {
  const asaasToken = await deps.readSetting(ctx.companyId, "asaas");
  const mk = await mkauthConfigOf(ctx.companyId, deps.readSetting);
  const ixcConfigured =
    (await deps.readSetting(ctx.companyId, "ipixc")) !== "" && (await deps.readSetting(ctx.companyId, "tokenixc")) !== "";

  if (asaasToken !== "") {
    if (mk) logger.warn({ event: "billing_provider_pending", providers: ["mkauth"], ticketId: ctx.ticket.id, note: "respondeu o Asaas" }, "[2ª via] MK-Auth configurado, mas o Asaas responde nesta mensagem");
    return { kind: "asaas", token: asaasToken };
  }
  if (mk) return { kind: "mkauth", cfg: mk };
  if (ixcConfigured) {
    logger.warn({ event: "billing_provider_pending", providers: ["ixc"], ticketId: ctx.ticket.id }, "[2ª via] IXC ainda não portado para o WAHA");
  } else {
    logger.warn({ event: "billing_not_configured", ticketId: ctx.ticket.id, companyId: ctx.companyId }, "[2ª via] fila de 2ª via sem nenhum provedor configurado");
  }
  return null;
};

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
 * Desbloqueio: a AÇÃO roda no máximo uma vez (marcador mkauth_unlock, gravado logo após a chamada). Os
 * textos de resultado saem depois, a partir do marcador. Retorna o resultado.
 */
export type UnlockOutcome = "ok" | "failed" | "limited";

const runUnlock = async (clientId: string, ctx: BotContext, deps: BillingDeps): Promise<UnlockOutcome> => {
  let outcome = (await ctx.steps.done("mkauth_unlock")) as UnlockOutcome | null;
  if (outcome === null) {
    // limite por cliente ANTES da ação: já há reserva na janela → não chama o ERP
    if (!(await deps.reserveUnlock(ctx.companyId, clientId))) {
      outcome = "limited";
    } else {
      try {
        await deps.unlock(ctx.companyId, clientId);
        outcome = "ok";
      } catch (error) {
        logger.warn({ event: "billing_unlock_failed", ticketId: ctx.ticket.id, error: sanitizeError(error) }, "[2ª via] desbloqueio falhou; não será repetido");
        outcome = "failed";
      }
      // o resultado fica na reserva: decide o aviso de uma mensagem seguinte dentro da janela
      await deps.markUnlock(ctx.companyId, clientId, outcome === "ok" ? "ok" : "failed");
    }
    await ctx.steps.mark("mkauth_unlock", outcome);
  }
  if (outcome === "ok") {
    await ctx.sender.sendText(formatBody(UNLOCK_OK_TEXT_1, ctx.contact as any));
    await ctx.sender.sendText(formatBody(UNLOCK_OK_TEXT_2, ctx.contact as any));
    return "ok";
  }
  if (outcome === "limited") {
    // aviso conforme o resultado guardado na reserva: "já houve" só se o desbloqueio FOI feito
    const state = await deps.unlockState(ctx.companyId, clientId);
    logger.warn({ event: "billing_unlock_limited", ticketId: ctx.ticket.id, state }, "[2ª via] janela de desbloqueio já usada; ERP não chamado");
    await ctx.sender.sendText(formatBody(trustUnlockLimitText(state), ctx.contact as any));
    return "limited";
  }
  await ctx.sender.sendText(formatBody(UNLOCK_FAIL_TEXT, ctx.contact as any));
  return "failed";
};

/**
 * Trata a mensagem na fila de 2ª via. "handled": o turno foi tratado (o fluxo para aqui). "skipped": nada
 * a fazer (sem provedor, mensagem sem documento, mensagem do atendente): o fluxo normal segue.
 */
export const runBilling = (ctx: BotContext, overrides: Partial<BillingDeps> = {}): Promise<"handled" | "skipped"> =>
  asBotStage(async () => {
    if (ctx.msg.fromMe) return "skipped";
    const deps: BillingDeps = { ...defaultDeps(), ...overrides };
    const { steps, sender, ticket } = ctx;
    const fmt = (t: string): string => formatBody(t, ctx.contact as any);

    // legado: entrada que não é documento (ou com 2 caracteres ou menos) não responde (sem log)
    const doc = cleanDocument(ctx.msg.body);
    if (!isNumericText(doc) || doc.length <= 2) return "skipped";

    const provider = await chooseProvider(ctx, deps);
    if (!provider) return "skipped";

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
      let items: PlanItem[];
      try {
        items =
          provider.kind === "asaas"
            ? await buildAsaasPlan(doc, { http: deps.http, budget: deps.budget, token: provider.token }, fmt)
            : await buildMkauthPlan(doc, provider.cfg, { http: deps.http, budget: deps.budget }, fmt);
      } catch (error) {
        if (isTransientHttpError(error)) {
          logger.warn({ event: "billing_failed", ticketId: ticket.id, provider: provider.kind, transient: true, error: sanitizeError(error) }, "[2ª via] consulta falhou; o retry consulta de novo");
          throw error;
        }
        logger.warn({ event: "billing_failed", ticketId: ticket.id, provider: provider.kind, transient: false, error: sanitizeError(error) }, "[2ª via] consulta falhou");
        items = [{ kind: "text", text: fmt(OPSS_TEXT) }];
      }
      raw = JSON.stringify(items);
      await steps.mark("billing_plan", raw);
    }

    const items: PlanItem[] = JSON.parse(raw);
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === "unlock") {
        if ((await steps.done(`billing_sent:${i}`)) !== null) {
          // resultado já conhecido: só segue se o desbloqueio deu certo
          if ((await steps.done("mkauth_unlock")) !== "ok") break;
          continue;
        }
        if (deps.sendDelayMs > 0) await deps.sleep(deps.sendDelayMs);
        const outcome = await runUnlock(item.uuid, ctx, deps);
        await steps.mark(`billing_sent:${i}`, outcome);
        if (outcome !== "ok") break; // falha ou limite: ticket fica aberto para o atendente
        continue;
      }
      if ((await steps.done(`billing_sent:${i}`)) !== null) continue;
      if (deps.sendDelayMs > 0) await deps.sleep(deps.sendDelayMs);
      await sendItem(item, i, ctx, deps);
      await steps.mark(`billing_sent:${i}`);
    }
    return "handled";
  });
