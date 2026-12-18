import { Budget } from "../../budget";
import { brDate, buildAsaasPlan, FINISH_TEXT, formatBrl, NOT_FOUND_TEXT, OPSS_TEXT } from "../asaas";
import { BillingHttp } from "../http";

const TOKEN = "TEST-TOKEN-asaas-nao-vazar-91c";
const BASE = "https://asaas.test/api/v3";
// stub do ERP: nunca o endpoint real (a base é lida em tempo de chamada)
process.env.ASAAS_BASE_URL = BASE;
const fmt = (t: string) => t; // formatação de contato fora do escopo do plano

type Route = (url: string, params: any) => { data: any } | Error;

/** HTTP fake: a rota decide a resposta; registra todas as chamadas (URL e params, sem token). */
const fakeHttp = (route: Route) => {
  const calls: Array<{ url: string; params: any; headers: any }> = [];
  const http: BillingHttp = {
    get: async (url, opts) => {
      calls.push({ url, params: opts.params, headers: opts.headers });
      const out = route(url, opts.params);
      if (out instanceof Error) throw out;
      return out;
    }
  };
  return { http, calls };
};

const customers = (list: any[], total?: number) => ({ data: { data: list, totalCount: total ?? list.length } });
const payments = (list: any[], total?: number) => ({ data: { data: list, totalCount: total ?? list.length } });
const invoice = (over: Partial<Record<string, any>> = {}) => ({
  id: "pay_1",
  value: 150.5,
  description: "Mensalidade",
  invoiceUrl: "https://asaas.test/i/1",
  dueDate: "2026-01-10",
  invoiceNumber: "123",
  ...over
});

const happy = (over: { overdue?: any[]; pending?: any[]; pix?: any; barcode?: any } = {}): Route => (url, params) => {
  if (url === `${BASE}/customers`) return customers([{ id: "cus_1", name: "Ana Maria" }]);
  if (url === `${BASE}/payments` && params.status === "OVERDUE") return payments(over.overdue ?? []);
  if (url === `${BASE}/payments` && params.status === "PENDING") return payments(over.pending ?? [invoice()]);
  if (url.endsWith("/pixQrCode")) return { data: over.pix ?? { success: true, payload: "00020126PIX-FAKE" } };
  if (url.endsWith("/identificationField")) return { data: over.barcode ?? { identificationField: "23790.00000 FAKE" } };
  return new Error(`rota inesperada ${url}`);
};

const deps = (http: BillingHttp) => ({ http, token: TOKEN, budget: new Budget(1_000_000) });
const texts = (items: any[]) => items.filter(i => i.kind === "text").map(i => i.text);

// o ICU põe espaço não separável entre "R$" e o número: comparamos com espaço comum
const plain = (s: string) => s.replace(/ /g, " ");

describe("formatação", () => {
  it("valor em reais sem o prefixo duplicado", () => {
    expect(plain(formatBrl(150.5))).toBe("R$ 150,50");
    expect(plain(formatBrl("1234.5"))).toBe("R$ 1.234,50");
  });
  it("data dd/mm/aaaa a partir de aaaa-mm-dd", () => {
    expect(brDate("2026-01-10")).toBe("10/01/2026");
    expect(brDate(null)).toBe("");
  });
});

describe("Asaas: cliente", () => {
  it("cliente não encontrado: só a mensagem, sem consultar faturas", async () => {
    const { http, calls } = fakeHttp(url => (url.endsWith("/customers") ? customers([], 0) : new Error("não devia")));
    const items = await buildAsaasPlan("52998224725", deps(http), fmt);
    expect(texts(items)).toEqual([NOT_FOUND_TEXT]);
    expect(calls.map(c => c.url)).toEqual([`${BASE}/customers`]);
  });

  it("consulta pelo CPF e envia o token só no header access_token", async () => {
    const { http, calls } = fakeHttp(happy());
    await buildAsaasPlan("52998224725", deps(http), fmt);
    expect(calls[0].params).toEqual({ cpfCnpj: "52998224725" });
    expect(calls[0].headers.access_token).toBe(TOKEN);
    expect(JSON.stringify(calls[0].params)).not.toContain(TOKEN);
  });
});

describe("Asaas: faturas", () => {
  it("sem vencidas: avisa, busca a PENDENTE mais antiga e envia boleto, Pix e código de barras; fecha", async () => {
    const pending = [invoice({ id: "pay_B", dueDate: "2026-03-01", invoiceNumber: "B" }), invoice({ id: "pay_A", dueDate: "2026-02-01", invoiceNumber: "A" })];
    const { http } = fakeHttp(happy({ overdue: [], pending }));
    const items = await buildAsaasPlan("52998224725", deps(http), fmt);
    const all = texts(items);
    expect(all).toContain("Você não tem nenhuma fatura vencidada! \nVou te enviar a proxima fatura. Por favor aguarde!");
    expect(all.some(t => t.includes("*Fatura:* A"))).toBe(true); // a mais antiga (dueDate menor)
    expect(all.some(t => plain(t).includes("*Valor:* R$ 150,50"))).toBe(true);
    expect(all).toContain("Este é o *PIX Copia e Cola*");
    expect(all).toContain("00020126PIX-FAKE");
    expect(all).toContain("Este é o *Código de Barras*!");
    expect(items.some(i => i.kind === "qr" && i.payload === "00020126PIX-FAKE")).toBe(true);
    expect(items[items.length - 2]).toEqual({ kind: "text", text: FINISH_TEXT });
    expect(items[items.length - 1]).toEqual({ kind: "close" });
  });

  it("com vencidas: avisa a quantidade e usa a primeira vencida", async () => {
    const { http } = fakeHttp(happy({ overdue: [invoice({ invoiceNumber: "V1" }), invoice({ invoiceNumber: "V2" })] }));
    const items = await buildAsaasPlan("52998224725", deps(http), fmt);
    expect(texts(items)).toContain("Você tem *2* fatura(s) vencidada(s)! \nVou te enviar. Por favor aguarde!");
    expect(texts(items).some(t => t.includes("*Fatura:* V1"))).toBe(true);
    expect(texts(items).some(t => t.includes("*Fatura:* V2"))).toBe(false);
  });

  it("sem pendentes nem vencidas: mensagem de erro, sem fechar", async () => {
    const { http } = fakeHttp(happy({ overdue: [], pending: [] }));
    const items = await buildAsaasPlan("52998224725", deps(http), fmt);
    expect(texts(items).slice(-1)).toEqual([OPSS_TEXT]);
    expect(items.some(i => i.kind === "close")).toBe(false);
  });

  it("Pix não disponível (success falso): fica no boleto, sem fechar", async () => {
    const { http } = fakeHttp(happy({ pix: { success: false } }));
    const items = await buildAsaasPlan("52998224725", deps(http), fmt);
    expect(texts(items).some(t => t.includes("*Fatura:*"))).toBe(true);
    expect(items.some(i => i.kind === "close")).toBe(false);
    expect(items.some(i => i.kind === "qr")).toBe(false);
  });

  it("código de barras 'invalid_action': pula o código e fecha", async () => {
    const { http } = fakeHttp(happy({ barcode: { errors: { code: "invalid_action" } } }));
    const items = await buildAsaasPlan("52998224725", deps(http), fmt);
    expect(texts(items)).not.toContain("Este é o *Código de Barras*!");
    expect(items[items.length - 1]).toEqual({ kind: "close" });
  });
});

describe("Asaas: erros", () => {
  it("erro transitório (5xx) PROPAGA para o retry, com status e sem token", async () => {
    const err = Object.assign(new Error(`Request failed for ${TOKEN}`), { response: { status: 503 }, config: { headers: { access_token: TOKEN } } });
    const { http } = fakeHttp(() => err);
    const thrown: any = await buildAsaasPlan("52998224725", deps(http), fmt).catch(e => e);
    expect(thrown.response).toEqual({ status: 503 });
    expect(JSON.stringify(thrown)).not.toContain(TOKEN);
    expect(thrown.config).toBeUndefined();
  });

  it("erro não transitório no Pix: mantém o boleto e manda a mensagem de erro, sem fechar", async () => {
    const { http } = fakeHttp((url, params) => {
      if (url.endsWith("/pixQrCode")) return Object.assign(new Error("bad request"), { response: { status: 400 } });
      return happy()(url, params);
    });
    const items = await buildAsaasPlan("52998224725", deps(http), fmt);
    expect(texts(items).some(t => t.includes("*Fatura:*"))).toBe(true);
    expect(texts(items).slice(-1)).toEqual([OPSS_TEXT]);
    expect(items.some(i => i.kind === "close")).toBe(false);
  });

  it("orçamento do bot esgotado: falha transitória (ETIMEDOUT) e nenhuma consulta", async () => {
    let now = 0;
    const b = new Budget(10, () => now);
    now = 20;
    const { http, calls } = fakeHttp(happy());
    const err: any = await buildAsaasPlan("52998224725", { http, token: TOKEN, budget: b }, fmt).catch(e => e);
    expect(err.code).toBe("ETIMEDOUT");
    expect(calls).toEqual([]);
  });
});
