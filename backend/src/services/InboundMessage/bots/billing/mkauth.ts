import { Budget } from "../budget";
import { BillingHttp, asaasTimeoutMs, isTransientHttpError, safeHttpError } from "./http";
import { formatBrl, FINISH_TEXT, NOT_FOUND_TEXT, OPSS_TEXT, PlanItem } from "./asaas";

/**
 * 2ª via pelo MK-Auth (porte do legado providers.ts, 78-279 e o desbloqueio de confiança). Mesmo modelo do
 * Asaas: consulta vira PLANO (texto, QR do Pix, desbloqueio, encerramento) gravado antes do envio.
 *
 * Desbloqueio (AÇÃO com efeito no ERP, o item "unlock"):
 *  - antes de agir, o marcador `mkauth_unlock` é checado; se existe, NÃO chama o ERP de novo;
 *  - a ação roda UMA vez: o resultado ("ok" | "failed") é gravado ANTES de enviar o texto de resultado;
 *  - erro no desbloqueio (inclusive rede/timeout, em que o efeito pode ter ocorrido) vira "failed" e NÃO
 *    é repetido automaticamente. O ticket fica aberto para o atendente.
 *
 * Token: obtido por Basic Auth (clientId/clientSecret) em GET {url}/api/ e usado como Bearer. Nunca gravado
 * em marcador nem em log. O desbloqueio refaz a autenticação (o token do plano não é guardado).
 */

export const UNLOCK_OK_TEXT_1 = "Pronto liberei! Vou precisar que você *retire* seu equipamento da tomada.\n\n*OBS: Somente retire da tomada.* \nAguarde 1 minuto e ligue novamente!";
export const UNLOCK_OK_TEXT_2 = "Veja se seu acesso voltou! Caso nao tenha voltado retorne o contato e fale com um atendente!";
export const UNLOCK_FAIL_TEXT = "Opss! Algo de errado aconteceu! Digite *#* para voltar ao menu anterior e fale com um atendente!";
export const HTTP_NOT_FOUND_TEXT = "Não consegui encontrar seu cadastro.\n\nPor favor tente novamente!\nOu digite *#* para voltar ao *Menu Anterior*";

export interface MkauthConfig {
  /** URL base sem barra final (setting ipmkauth) */
  url: string;
  clientId: string;
  clientSecret: string;
}

export interface MkauthDeps {
  http: BillingHttp;
  budget: Budget;
}

export const mkauthConfigFrom = (raw: { ip: string; clientId: string; clientSecret: string }): MkauthConfig => ({
  url: raw.ip.replace(/\/+$/, ""),
  clientId: raw.clientId,
  clientSecret: raw.clientSecret
});

/** Data dd/mm/aaaa a partir de aaaa-mm-dd (ou aaaa-mm-dd hh:mm:ss). Outro formato sai como veio. */
export const brDateMkauth = (value: unknown): string => {
  const s = String(value ?? "");
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};

const authToken = async (cfg: MkauthConfig, d: MkauthDeps): Promise<string> => {
  const res = await d.http.get(`${cfg.url}/api/`, {
    auth: { username: cfg.clientId, password: cfg.clientSecret },
    timeoutMs: d.budget.cap(asaasTimeoutMs())
  });
  if (typeof res.data !== "string" || res.data === "") throw new Error("MK-Auth não devolveu token");
  return res.data;
};

const authedGet = async (cfg: MkauthConfig, d: MkauthDeps, path: string, token: string): Promise<any> => {
  const res = await d.http.get(`${cfg.url}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    timeoutMs: d.budget.cap(asaasTimeoutMs())
  });
  return res.data;
};

/** Chamada ao ERP com erro sanitizado (sem URL, configuração ou cabeçalhos). */
const safely = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw safeHttpError(error);
  }
};

/**
 * Monta o plano da 2ª via MK-Auth. Erro transitório propaga (retry refaz a consulta, que é leitura).
 * 404 na consulta: mensagem de "não consegui encontrar seu cadastro" (legado). Outro erro não transitório: OPSS.
 */
export const buildMkauthPlan = async (cpf: string, cfg: MkauthConfig, d: MkauthDeps, fmt: (t: string) => string): Promise<PlanItem[]> => {
  const text = (t: string): PlanItem => ({ kind: "text", text: fmt(t) });
  let token: string;
  let data: any;
  try {
    token = await safely(() => authToken(cfg, d));
    data = await safely(() => authedGet(cfg, d, `/api/cliente/show/${cpf}`, token));
  } catch (error: any) {
    if (isTransientHttpError(error)) throw error;
    if (error?.response?.status === 404) return [text(HTTP_NOT_FOUND_TEXT)];
    return [text(OPSS_TEXT)];
  }

  if (data === "NULL") return [text(NOT_FOUND_TEXT)];
  const t = data?.dados_cliente?.titulos;
  if (!t) return [text(OPSS_TEXT)];

  const items: PlanItem[] = [text(`Localizei seu Cadastro! *${t.nome}* só mais um instante por favor!`)];
  items.push(
    text(
      `Segue a segunda-via da sua Fatura!\n\n*Nome:* ${t.nome}\n*Valor:* ${formatBrl(t.valor)}\n*Data Vencimento:* ${brDateMkauth(t.datavenc)}\n*Link:* ${cfg.url}/boleto/21boleto.php?titulo=${t.titulo}\n\nVou mandar o *código de barras* na próxima mensagem para ficar mais fácil para você copiar!`
    )
  );
  // linha digitável ausente/null: omite o item (sem "null"/"undefined") e avisa com um texto próprio
  if (t.linhadig !== null && t.linhadig !== undefined && String(t.linhadig).trim() !== "") {
    items.push(text(`${t.linhadig}`));
  } else {
    items.push(text("Não consegui gerar a linha digitável agora. Use o link do boleto acima para pagar."));
  }
  if (t.qrcode !== null && t.qrcode !== undefined && t.qrcode !== "") {
    items.push(text("Este é o *PIX COPIA E COLA*"), text(`${t.qrcode}`), { kind: "qr", payload: String(t.qrcode) });
  }

  if (String(t.bloqueado) === "sim") {
    items.push(
      text(`${t.nome} vi tambem que a sua conexão esta bloqueada! Vou desbloquear para você por *48 horas*.`),
      text("Estou liberando seu acesso. Por favor aguarde!"),
      { kind: "unlock", uuid: String(t.uuid_cliente) }
    );
  }
  items.push(text(FINISH_TEXT), { kind: "close" });
  return items;
};

/**
 * Desbloqueio de confiança no MK-Auth (AÇÃO no ERP). Autentica de novo e chama o endpoint de desbloqueio.
 * Qualquer erro propaga; quem chama decide (o desbloqueio não é repetido automaticamente).
 */
export const unlockMkauth = async (cfg: MkauthConfig, d: MkauthDeps, uuid: string): Promise<void> => {
  await safely(async () => {
    const token = await authToken(cfg, d);
    await authedGet(cfg, d, `/api/cliente/desbloqueio/${encodeURIComponent(uuid)}`, token);
  });
};
