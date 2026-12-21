import { Budget } from "../budget";
import { FINISH_TEXT, NOT_FOUND_TEXT, OPSS_TEXT, PlanItem, formatBrl } from "./asaas";
import { BillingHttp, isTransientHttpError, safeHttpError, asaasTimeoutMs } from "./http";
import { brDateMkauth } from "./mkauth";
import { trustUnlockLimitText, UnlockState } from "./trustUnlock";

/**
 * IXC (porte do legado providers.ts, 634-1185 "2ª via" e 1188-1527 "Religue de Confiança"). Todas as
 * chamadas são do webservice v1 do IXC, com Basic auth (token) e o header `ixcsoft: listar` nas listagens.
 * Consultas (cliente, fn_areceber, get_pix, cliente_contrato, radusuarios) são leituras. Ações no ERP:
 *  - get_boleto (2ª via, só se a fatura não estiver impressa): marca o boleto como impresso no ERP. Como no
 *    legado, o linha digitável pode só existir depois. Etapa com marcador por fatura (`ixc_printed:<id>`):
 *    não repete no retry. O PDF retornado é descartado (o bot não envia PDF).
 *  - desbloqueio_confianca (POST): executado pelo router no máximo uma vez (marcador + limite de 48 h).
 *
 * Mudanças em relação ao legado:
 *  - cliente_contrato sem contrato: não há como saber se está bloqueado → mensagem de erro (o legado tratava
 *    como bloqueado e tentava desbloquear com id indefinido).
 *  - radusuarios com erro: tratado como "não confirmou" (texto para retirar o equipamento), não silencioso.
 *  - Janela de 48 h já usada: o texto de limite sai ANTES do "vi também … Vou desbloquear" (sem prometer ação).
 */

export interface IxcConfig {
  /** URL base do IXC (setting ipixc), sem barra final */
  url: string;
  /** token da API (setting tokenixc) */
  token: string;
}

export const ixcConfigFrom = (raw: { ip: string; token: string }): IxcConfig => ({
  url: raw.ip.replace(/\/+$/, ""),
  token: raw.token
});

/** Ganchos do router: janela de desbloqueio (leitura) e marcador de get_boleto por fatura. */
export interface IxcHooks {
  /** estado da janela de 48 h do cliente (null = não usada) */
  unlockState?(clientId: number): Promise<UnlockState | null>;
  /** marcador da etapa get_boleto (retry não repete a escrita no ERP) */
  printed?: {
    get(invoiceId: number): Promise<string | null>;
    set(invoiceId: number): Promise<void>;
  };
}

export interface IxcDeps {
  http: BillingHttp;
  budget: Budget;
  hooks?: IxcHooks;
}

const ixcTimeoutMs = (): number => asaasTimeoutMs();

/** Basic auth com o token (o legado usa btoa do token). */
const basic = (token: string): string => `Basic ${Buffer.from(token, "utf8").toString("base64")}`;

/** Chamada ao webservice do IXC. Erro sai sanitizado (sem URL, cabeçalho ou corpo). */
const call = async (cfg: IxcConfig, d: IxcDeps, method: "GET" | "POST", path: string, data: unknown, listing: boolean): Promise<any> => {
  if (!d.http.send) throw new Error("HTTP sem suporte a corpo para o IXC");
  try {
    const res = await d.http.send({
      method,
      url: `${cfg.url}/webservice/v1/${path}`,
      headers: listing ? { ixcsoft: "listar", Authorization: basic(cfg.token) } : { Authorization: basic(cfg.token) },
      data,
      timeoutMs: d.budget.cap(ixcTimeoutMs())
    });
    return res.data;
  } catch (error) {
    throw safeHttpError(error);
  }
};

/** CPF/CNPJ com pontuação, como o legado envia na consulta do cliente. */
export const formatCpfCnpjIxc = (digits: string): string => {
  let n = digits;
  if (n.length <= 11) {
    n = n.replace(/(\d{3})(\d)/, "$1.$2");
    n = n.replace(/(\d{3})(\d)/, "$1.$2");
    n = n.replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  } else {
    n = n.replace(/^(\d{2})(\d)/, "$1.$2");
    n = n.replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3");
    n = n.replace(/\.(\d{3})(\d)/, ".$1/$2");
    n = n.replace(/(\d{4})(\d)/, "$1-$2");
  }
  return n;
};

export type ClientLookup = { kind: "found"; id: number; razao: string } | { kind: "notfound" } | { kind: "error" };

export const findIxcClient = async (cfg: IxcConfig, d: IxcDeps, doc: string): Promise<ClientLookup> => {
  const data = await call(cfg, d, "GET", "cliente", {
    qtype: "cliente.cnpj_cpf",
    query: formatCpfCnpjIxc(doc),
    oper: "=",
    page: "1",
    rp: "1",
    sortname: "cliente.cnpj_cpf",
    sortorder: "asc"
  }, true);
  if (data?.type === "error") return { kind: "error" };
  if (Number(data?.total) === 0 || !data?.registros?.[0]) return { kind: "notfound" };
  const r = data.registros[0];
  return { kind: "found", id: Number(r.id), razao: String(r.razao ?? "") };
};

/** Contrato do cliente: id e status da internet ('A' = ativo). Sem contrato → null. */
export const ixcContract = async (cfg: IxcConfig, d: IxcDeps, clientId: number): Promise<{ id: number; statusInternet: string } | null> => {
  const data = await call(cfg, d, "POST", "cliente_contrato", {
    qtype: "cliente_contrato.id_cliente",
    query: clientId,
    oper: "=",
    page: "1",
    rp: "1",
    sortname: "cliente_contrato.id",
    sortorder: "asc"
  }, true);
  const r = data?.registros?.[0];
  if (!r) return null;
  return { id: Number(r.id), statusInternet: String(r.status_internet ?? "") };
};

/** Desbloqueio de confiança: AÇÃO no ERP. Retorna o que o IXC respondeu (tipo, mensagem). */
export const ixcDesbloqueio = async (cfg: IxcConfig, d: IxcDeps, contractId: number): Promise<{ tipo?: string; mensagem?: string }> => {
  const data = await call(cfg, d, "POST", "desbloqueio_confianca", { id: contractId }, false);
  return { tipo: data?.tipo, mensagem: data?.mensagem };
};

/** Rádio: lista as sessões do cliente (leitura, como no legado). true = resposta de sucesso. */
export const ixcRadusuariosOk = async (cfg: IxcConfig, d: IxcDeps, clientId: number): Promise<boolean> => {
  const data = await call(cfg, d, "GET", "radusuarios", {
    qtype: "radusuarios.id_cliente",
    query: clientId,
    oper: "=",
    page: "1",
    rp: "1",
    sortname: "radusuarios.id",
    sortorder: "asc"
  }, true);
  return data?.type === "success";
};

/** Texto de falha do desbloqueio (pt-BR, ticket aberto para o atendente). */
export const IXC_UNLOCK_FAIL_TEXT = "Ops! Ocorreu um erro e nao consegui desbloquear! Digite *#* e fale com um atendente!";
export const IXC_UNLOCK_OK_DONE_TEXT = "Fiz os procedimentos de liberação! Agora aguarde até 5 minutos e veja se sua conexão irá retornar!\n\nCaso não tenha voltado, retorne o contato e fale com um atendente!";
export const IXC_UNLOCK_RETIRE_TEXT = "Vou precisar que você *retire* seu equipamento da tomada.\n\n*OBS: Somente retire da tomada.* \nAguarde 1 minuto e ligue novamente!";
export const IXC_UNLOCK_CHECK_TEXT = "Veja se seu acesso voltou! Caso não tenha voltado retorne o contato e fale com um atendente!";
export const IXC_NOT_BLOCKED_TEXT = "Sua Conexão não está bloqueada! Caso esteja com dificuldades de navegação, retorne o contato e fale com um atendente!";
/** Fatura sem linha digitável mesmo depois do get_boleto (o cliente não fica sem resposta). */
export const IXC_NO_LINE_TEXT = "Não consegui gerar a linha digitável agora. Digite *#* e fale com um atendente para receber o boleto.";

/** Mensagem de erro no caminho do IXC (lookup, contrato ou fatura). */
const errorItem = (fmt: (t: string) => string): PlanItem => ({ kind: "text", text: fmt(OPSS_TEXT) });

/**
 * Pix da fatura (get_pix): só quando o IXC responde sucesso com o código. Leitura.
 */
const pixOf = async (cfg: IxcConfig, d: IxcDeps, invoiceId: number): Promise<string | null> => {
  const data = await call(cfg, d, "GET", "get_pix", { id_areceber: invoiceId }, true);
  const code = data?.pix?.qrCode?.qrcode;
  return data?.type === "success" && code ? String(code) : null;
};

/** Fatura em aberto mais antiga do cliente (leitura). */
const openInvoice = async (cfg: IxcConfig, d: IxcDeps, clientId: number): Promise<any | null> => {
  const invoices = await call(cfg, d, "GET", "fn_areceber", {
    qtype: "fn_areceber.id_cliente",
    query: clientId,
    oper: "=",
    page: "1",
    rp: "1",
    sortname: "fn_areceber.data_vencimento",
    sortorder: "asc",
    grid_param: '[{"TB":"fn_areceber.status", "OP" : "=", "P" : "A"}]'
  }, true);
  return invoices?.registros?.[0] ?? null;
};

/**
 * Etapa get_boleto (como o legado, só se impresso !== "S"). Marcador por fatura: se já foi feita, não repete.
 * Erro transitório: relança (o retry refaz a etapa, pois o marcador ainda não foi gravado). Erro definitivo:
 * registra como feita e segue (o linha digitável pode vir mesmo assim; senão, texto alternativo).
 */
const printInvoice = async (cfg: IxcConfig, d: IxcDeps, invoiceId: number): Promise<void> => {
  if (d.hooks?.printed && (await d.hooks.printed.get(invoiceId)) !== null) return;
  try {
    await call(cfg, d, "GET", "get_boleto", { boletos: invoiceId, juro: "N", multa: "N", atualiza_boleto: "N", tipo_boleto: "arquivo", base64: "S" }, true);
  } catch (error) {
    if (isTransientHttpError(error)) throw error;
  }
  await d.hooks?.printed?.set(invoiceId);
};

/**
 * 2ª via IXC: cadastro, fatura em aberto (a mais antiga), código de barras (linha digitável), Pix (se houver)
 * e, se o contrato estiver bloqueado, o desbloqueio (item de AÇÃO, tratado pelo router). Sem bloqueio: fecha.
 * Janela de 48 h já usada: texto de limite, sem o "vou desbloquear" e sem item de ação.
 */
export const buildIxc2ViaPlan = async (doc: string, cfg: IxcConfig, d: IxcDeps, fmt: (t: string) => string): Promise<PlanItem[]> => {
  const text = (t: string): PlanItem => ({ kind: "text", text: fmt(t) });
  const client = await findIxcClient(cfg, d, doc);
  if (client.kind === "error") return [errorItem(fmt)];
  if (client.kind === "notfound") return [text(NOT_FOUND_TEXT)];

  const items: PlanItem[] = [text(`Localizei seu Cadastro! \n*${client.razao}* só mais um instante por favor!`)];
  let inv = await openInvoice(cfg, d, client.id);
  if (!inv) return [...items, errorItem(fmt)];

  if (inv.impresso !== "S") {
    await printInvoice(cfg, d, Number(inv.id));
    // reconsulta: o linha digitável pode só existir depois do get_boleto
    inv = (await openInvoice(cfg, d, client.id)) ?? inv;
  }

  items.push(
    text(
      `Segue a segunda-via da sua Fatura!\n\n*Fatura:* ${inv.id}\n*Nome:* ${client.razao}\n*Valor:* ${formatBrl(inv.valor)}\n*Data Vencimento:* ${brDateMkauth(inv.data_vencimento)}`
    )
  );
  if (inv.linha_digitavel) {
    items.push(text("Este é o *Código de Barras*"), text(`${inv.linha_digitavel}`));
  } else {
    items.push(text(IXC_NO_LINE_TEXT));
  }
  const pix = await pixOf(cfg, d, Number(inv.id));
  if (pix) {
    items.push(text("Este é o *PIX Copia e Cola*"), text(pix), { kind: "qr", payload: pix });
  }

  const contract = await ixcContract(cfg, d, client.id);
  if (!contract) return [...items, errorItem(fmt)];
  if (contract.statusInternet !== "A") {
    const state = d.hooks?.unlockState ? await d.hooks.unlockState(client.id) : null;
    if (state !== null) {
      // janela já usada: sem prometer desbloqueio; o atendente segue
      items.push(text(trustUnlockLimitText(state)));
      return items;
    }
    items.push(
      text(`*${client.razao}* vi tambem que a sua conexão esta bloqueada! Vou desbloquear para você.`),
      text("Estou liberando seu acesso. Por favor aguarde!"),
      { kind: "unlock", uuid: String(client.id), provider: "ixc", contractId: contract.id, clientId: client.id }
    );
    return items;
  }
  items.push(text(FINISH_TEXT), { kind: "close" });
  return items;
};

/**
 * "Religue de Confiança" / "Liberação em Confiança": só o desbloqueio. Sem bloqueio: informa e fecha.
 * Janela já usada: texto de limite, sem o "vou desbloquear" e sem ação.
 */
export const buildIxcTrustPlan = async (doc: string, cfg: IxcConfig, d: IxcDeps, fmt: (t: string) => string): Promise<PlanItem[]> => {
  const text = (t: string): PlanItem => ({ kind: "text", text: fmt(t) });
  const client = await findIxcClient(cfg, d, doc);
  if (client.kind === "error") return [errorItem(fmt)];
  if (client.kind === "notfound") return [text(NOT_FOUND_TEXT)];

  const contract = await ixcContract(cfg, d, client.id);
  if (!contract) return [errorItem(fmt)];
  if (contract.statusInternet === "A") {
    return [text(IXC_NOT_BLOCKED_TEXT), text(FINISH_TEXT), { kind: "close" }];
  }
  const state = d.hooks?.unlockState ? await d.hooks.unlockState(client.id) : null;
  if (state !== null) return [text(trustUnlockLimitText(state))];
  return [
    text(`*${client.razao}*  a sua conexão esta bloqueada! Vou desbloquear para você.`),
    text("Estou liberando seu acesso. Por favor aguarde!"),
    { kind: "unlock", uuid: String(client.id), provider: "ixc", contractId: contract.id, clientId: client.id }
  ];
};
