import { Budget } from "../budget";
import { BillingHttp, asaasBaseUrl, asaasTimeoutMs, isTransientHttpError, safeHttpError } from "./http";

/**
 * 2ª via pelo Asaas (porte do legado providers.ts, 281-632). A consulta vira um PLANO: lista de itens
 * (texto, QR do Pix, fim da conversa). O plano é gravado como marcador (billing_plan) ANTES de enviar, e
 * cada item tem marcador próprio. Retry: não consulta o Asaas de novo e segue do item seguinte.
 * Só consultas GET: nenhuma ação de escrita no ERP.
 */

export type PlanItem =
  | { kind: "text"; text: string }
  | { kind: "qr"; payload: string }
  /**
   * desbloqueio de confiança (MK-Auth ou IXC): AÇÃO no ERP, executada no máximo uma vez.
   * uuid: id do cliente na janela de desbloqueio. IXC: contractId (o desbloqueio) e clientId (o rádio).
   */
  | { kind: "unlock"; uuid: string; provider?: "mkauth" | "ixc"; contractId?: number; clientId?: number }
  | { kind: "close" };

export const NOT_FOUND_TEXT =
  "Cadastro não localizado! *CPF/CNPJ* incorreto ou inválido. Tenta novamente!";
export const OPSS_TEXT =
  "*Opss!!!!*\nOcorreu um erro! Digite *#* e fale com um *Atendente*!";
export const FINISH_TEXT =
  "Estamos finalizando esta conversa! Caso precise entre em contato conosco!";

export interface AsaasDeps {
  http: BillingHttp;
  budget: Budget;
  token: string;
  base?: string;
}

/** Valor em reais, como o legado (sem o prefixo duplicado "R$ R$" do legado). */
export const formatBrl = (value: unknown): string => {
  const n = Number(value);
  if (!Number.isFinite(n)) return "R$ 0,00";
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

/** dd/mm/aaaa a partir de aaaa-mm-dd (o legado só inverte a ordem). */
export const brDate = (iso: unknown): string => (typeof iso === "string" ? iso.split("-").reverse().join("/") : "");

const get = async (d: AsaasDeps, path: string, params?: Record<string, unknown>): Promise<any> => {
  try {
    const res = await d.http.get(`${d.base ?? asaasBaseUrl()}${path}`, {
      params,
      headers: { "Content-Type": "application/json", access_token: d.token },
      timeoutMs: d.budget.cap(asaasTimeoutMs())
    });
    return res.data;
  } catch (error) {
    throw safeHttpError(error);
  }
};

/**
 * Monta o plano da 2ª via. `fmt` aplica o template (mesma formatação do legado, com o contato).
 * Erro transitório (rede, timeout, 5xx, 429) PROPAGA: o retry refaz a consulta (é só leitura).
 * Erro não transitório no meio (ex.: resposta sem campo) vira a mensagem de erro, com o que já foi montado.
 */
export const buildAsaasPlan = async (cpf: string, d: AsaasDeps, fmt: (t: string) => string): Promise<PlanItem[]> => {
  const text = (t: string): PlanItem => ({ kind: "text", text: fmt(t) });

  const customers = await get(d, "/customers", { cpfCnpj: cpf });
  const customer = customers?.data?.[0];
  if (!customer || customers?.totalCount === 0) return [text(NOT_FOUND_TEXT)];

  const nome: string = customer.name;
  const items: PlanItem[] = [text(`Localizei seu Cadastro! \n*${nome}* só mais um instante por favor!`)];

  const overdue = await get(d, "/payments", { customer: customer.id, status: "OVERDUE" });
  const overdueTotal: number = overdue?.totalCount ?? (overdue?.data?.length ?? 0);
  let invoice: any;
  if (overdueTotal === 0) {
    items.push(text("Você não tem nenhuma fatura vencidada! \nVou te enviar a proxima fatura. Por favor aguarde!"));
    const pending = await get(d, "/payments", { customer: customer.id, status: "PENDING" });
    const list = [...(pending?.data ?? [])].sort((a: any, b: any) => String(a.dueDate).localeCompare(String(b.dueDate)));
    if (list.length === 0) return [...items, text(OPSS_TEXT)];
    invoice = list[0];
  } else {
    items.push(text(`Você tem *${overdueTotal}* fatura(s) vencidada(s)! \nVou te enviar. Por favor aguarde!`));
    invoice = overdue.data[0];
  }

  items.push(
    text(
      `Segue a segunda-via da sua Fatura!\n\n*Fatura:* ${invoice.invoiceNumber}\n*Nome:* ${nome}\n*Valor:* ${formatBrl(invoice.value)}\n*Data Vencimento:* ${brDate(invoice.dueDate)}\n*Descrição:*\n${invoice.description}\n*Link:* ${invoice.invoiceUrl}`
    )
  );

  // Pix e código de barras: erro não transitório aqui vira a mensagem de erro (o boleto já saiu no plano)
  try {
    const pix = await get(d, `/payments/${invoice.id}/pixQrCode`);
    if (pix?.success !== true) return items; // legado: sem Pix, nada mais; o ticket segue aberto
    items.push(text("Este é o *PIX Copia e Cola*"), text(`${pix.payload}`), { kind: "qr", payload: String(pix.payload) });

    const barcode = await get(d, `/payments/${invoice.id}/identificationField`);
    if (barcode?.errors?.code !== "invalid_action" && barcode?.identificationField) {
      items.push(text("Este é o *Código de Barras*!"), text(`${barcode.identificationField}`));
    }
    items.push(text(FINISH_TEXT), { kind: "close" });
    return items;
  } catch (error) {
    if (isTransientHttpError(error)) throw error;
    return [...items, text(OPSS_TEXT)];
  }
};
