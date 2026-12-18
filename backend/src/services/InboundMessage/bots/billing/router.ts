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

/**
 * 2ª via de boleto/Pix no WAHA (etapa 3b-A: Asaas). Gatilho: ticket na fila "2ª Via de Boleto" (nomes do
 * legado). Fluxo, com marcadores (retry seguro):
 *   billing_invalid       CPF/CNPJ inválido (1x)
 *   billing_wait          "Aguarde!" (1x)
 *   billing_plan          plano montado a partir das consultas ao ERP (consultas NÃO se repetem no retry)
 *   billing_sent:<i>      item i do plano enviado (retry segue do próximo)
 * O item de fechamento (close) encerra o ticket e é o último do plano.
 *
 * MK-Auth e IXC não estão portados nesta etapa: se a empresa só tem esses provedores configurados, nada é
 * enviado (log billing_provider_pending) e a mensagem segue o fluxo normal.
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
}

export const billingSendDelayMs = (): number =>
  process.env.BILLING_SEND_DELAY_MS !== undefined && process.env.BILLING_SEND_DELAY_MS !== ""
    ? Number(process.env.BILLING_SEND_DELAY_MS)
    : 2000;

const defaultDeps = (): BillingDeps => ({
  http: defaultBillingHttp,
  budget: createBudget(),
  readSetting: async (companyId, key) => {
    const row = await Setting.findOne({ where: { key, companyId } });
    return String(row?.value ?? "").trim();
  },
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
    UpdateTicketService({ ticketData: { status: "closed" }, ticketId, companyId }).then(() => undefined)
});

const safeId = (id: string): string => String(id).replace(/[^a-zA-Z0-9_-]/g, "") || "msg";

const sendItem = async (item: PlanItem, index: number, ctx: BotContext, deps: BillingDeps): Promise<void> => {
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
 * Trata a mensagem na fila de 2ª via. "handled": o turno foi tratado (o fluxo para aqui). "skipped": nada
 * a fazer (sem provedor, mensagem sem documento, mensagem do atendente): o fluxo normal segue.
 */
export const runBilling = (ctx: BotContext, overrides: Partial<BillingDeps> = {}): Promise<"handled" | "skipped"> =>
  asBotStage(async () => {
    if (ctx.msg.fromMe) return "skipped";
    const deps: BillingDeps = { ...defaultDeps(), ...overrides };
    const { steps, sender, ticket } = ctx;
    const fmt = (t: string): string => formatBody(t, ctx.contact as any);

    const asaasToken = await deps.readSetting(ctx.companyId, "asaas");
    if (asaasToken === "") {
      const pending: string[] = [];
      if ((await deps.readSetting(ctx.companyId, "ipmkauth")) !== "") pending.push("mkauth");
      if ((await deps.readSetting(ctx.companyId, "ipixc")) !== "" && (await deps.readSetting(ctx.companyId, "tokenixc")) !== "") pending.push("ixc");
      if (pending.length > 0) {
        logger.warn({ event: "billing_provider_pending", providers: pending, ticketId: ticket.id }, "[2ª via] provedor ainda não portado para o WAHA");
      }
      return "skipped";
    }

    // legado: entrada que não é documento (ou com 2 caracteres ou menos) não responde
    const doc = cleanDocument(ctx.msg.body);
    if (!isNumericText(doc) || doc.length <= 2) return "skipped";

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
        items = await buildAsaasPlan(doc, { http: deps.http, budget: deps.budget, token: asaasToken }, fmt);
      } catch (error) {
        if (isTransientHttpError(error)) {
          logger.warn({ event: "billing_failed", ticketId: ticket.id, transient: true, error: sanitizeError(error) }, "[2ª via] consulta falhou; o retry consulta de novo");
          throw error;
        }
        logger.warn({ event: "billing_failed", ticketId: ticket.id, transient: false, error: sanitizeError(error) }, "[2ª via] consulta falhou");
        items = [{ kind: "text", text: fmt(OPSS_TEXT) }];
      }
      raw = JSON.stringify(items);
      await steps.mark("billing_plan", raw);
    }

    const items: PlanItem[] = JSON.parse(raw);
    for (let i = 0; i < items.length; i += 1) {
      if ((await steps.done(`billing_sent:${i}`)) !== null) continue;
      if (deps.sendDelayMs > 0) await deps.sleep(deps.sendDelayMs);
      await sendItem(items[i], i, ctx, deps);
      await steps.mark(`billing_sent:${i}`);
    }
    return "handled";
  });
