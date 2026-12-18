import { Budget } from "../../budget";
import { OPSS_TEXT, FINISH_TEXT, NOT_FOUND_TEXT } from "../asaas";
import { BillingHttp } from "../http";
import { brDateMkauth, buildMkauthPlan, HTTP_NOT_FOUND_TEXT, mkauthConfigFrom, unlockMkauth, UNLOCK_OK_TEXT_1 } from "../mkauth";

// stub do MK-Auth: nunca o endpoint real
const BASE = "https://mkauth.test";
const CLIENT_ID = "TEST-MK-CLIENTID-nao-vazar";
const CLIENT_SECRET = "TEST-MK-SECRET-nao-vazar-5b2";
const TOKEN = "JWT-FAKE-mkauth";
const cfg = mkauthConfigFrom({ ip: `${BASE}/`, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
const fmt = (t: string) => t;

/** resposta do `cliente/show` do MK-Auth: dados_cliente.titulos */
const titulos = (over: Partial<Record<string, any>> = {}) => ({
  dados_cliente: {
    titulos: {
      nome: "Ana Cliente MK",
      cpf_cnpj: "52998224725",
      valor: "150.50",
      bloqueado: "nao",
      uuid_cliente: "uuid-ana",
      qrcode: "00020126MKAUTH-PIX-FAKE",
      linhadig: "23790.MKAUTH-LINHA-FAKE",
      referencia: "ref",
      status: "vencido",
      datavenc: "2026-01-10",
      descricao: "Mensalidade",
      titulo: "T-MK-1",
      ...over
    }
  }
});

interface Fake {
  http: BillingHttp;
  calls: Array<{ url: string; auth?: any; headers?: any }>;
  unlockFail: { left: number; status: number; network: boolean };
}

/** `show` devolve `showData`; `unlockFail` injeta falha no desbloqueio (quantas vezes). */
const fake = (showData: any, opts: { authFail?: boolean; showStatus?: number } = {}): Fake => {
  const calls: Fake["calls"] = [];
  const unlockFail = { left: 0, status: 500, network: false };
  const http: BillingHttp = {
    get: async (url, o) => {
      calls.push({ url, auth: o.auth, headers: o.headers });
      if (url === `${BASE}/api/`) {
        if (opts.authFail) throw Object.assign(new Error("401"), { response: { status: 401 } });
        return { data: TOKEN };
      }
      if (o.headers?.Authorization !== `Bearer ${TOKEN}`) throw Object.assign(new Error("sem token"), { response: { status: 401 } });
      if (url.includes("/cliente/show/")) {
        if (opts.showStatus) throw Object.assign(new Error("show"), { response: { status: opts.showStatus } });
        return { data: showData };
      }
      if (url.includes("/cliente/desbloqueio/")) {
        if (unlockFail.left > 0) {
          unlockFail.left -= 1;
          if (unlockFail.network) throw Object.assign(new Error("socket"), { code: "ECONNRESET" });
          throw Object.assign(new Error("boom"), { response: { status: unlockFail.status } });
        }
        return { data: { ok: true } };
      }
      throw new Error(`rota inesperada ${url}`);
    }
  };
  return { http, calls, unlockFail };
};

const deps = (http: BillingHttp) => ({ http, budget: new Budget(1_000_000) });
const texts = (items: any[]) => items.filter(i => i.kind === "text").map(i => i.text);
const unlockCalls = (f: Fake) => f.calls.filter(c => c.url.includes("/cliente/desbloqueio/")).length;

describe("MK-Auth: configuração e formatos", () => {
  it("URL sem barra final; data dd/mm/aaaa a partir de aaaa-mm-dd (com hora também)", () => {
    expect(cfg.url).toBe(BASE);
    expect(brDateMkauth("2026-01-10")).toBe("10/01/2026");
    expect(brDateMkauth("2026-01-10 00:00:00")).toBe("10/01/2026");
    expect(brDateMkauth("10/01/2026")).toBe("10/01/2026");
  });

  it("autenticação: Basic com clientId/clientSecret em GET {url}/api/", async () => {
    const f = fake(titulos());
    await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt);
    expect(f.calls[0].url).toBe(`${BASE}/api/`);
    expect(f.calls[0].auth).toEqual({ username: CLIENT_ID, password: CLIENT_SECRET });
  });
});

describe("MK-Auth: consulta e plano", () => {
  it("cadastro não localizado ('NULL'): só a mensagem", async () => {
    const f = fake("NULL");
    const items = await buildMkauthPlan("39053344705", cfg, deps(f.http), fmt);
    expect(texts(items)).toEqual([NOT_FOUND_TEXT]);
  });

  it("404 na consulta: mensagem de 'não consegui encontrar seu cadastro' (legado)", async () => {
    const f = fake(null, { showStatus: 404 });
    const items = await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt);
    expect(texts(items)).toEqual([HTTP_NOT_FOUND_TEXT]);
  });

  it("cliente normal: boleto (valor sem R$ duplicado), linha digitável, Pix e QR; encerra; SEM desbloqueio", async () => {
    const f = fake(titulos());
    const items = await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt);
    const all = texts(items).join("\n");
    expect(all).toContain("Localizei seu Cadastro! *Ana Cliente MK*");
    expect(all).toContain("*Data Vencimento:* 10/01/2026");
    expect(all).toContain(`*Link:* ${BASE}/boleto/21boleto.php?titulo=T-MK-1`);
    expect(all).toContain("23790.MKAUTH-LINHA-FAKE");
    expect(all).toContain("PIX COPIA E COLA");
    expect(all).toContain("00020126MKAUTH-PIX-FAKE");
    expect(all.match(/R\$ R\$/)).toBeNull();
    expect(items.some(i => i.kind === "qr" && i.payload === "00020126MKAUTH-PIX-FAKE")).toBe(true);
    expect(items.some(i => i.kind === "unlock")).toBe(false);
    expect(items[items.length - 2]).toEqual({ kind: "text", text: FINISH_TEXT });
    expect(items[items.length - 1]).toEqual({ kind: "close" });
  });

  it("sem qrcode (null): sem bloco de Pix e sem QR", async () => {
    const f = fake(titulos({ qrcode: null }));
    const items = await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt);
    expect(items.some(i => i.kind === "qr")).toBe(false);
    expect(texts(items).some(t => t.includes("PIX COPIA E COLA"))).toBe(false);
  });

  it("linha digitável ausente ou null: sem 'null'/'undefined' no texto; aviso próprio no lugar", async () => {
    for (const linhadig of [null, undefined, ""]) {
      const f = fake(titulos({ linhadig }));
      const items = await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt);
      const all = texts(items).join("\n");
      expect(all).not.toContain("null");
      expect(all).not.toContain("undefined");
      expect(all).toContain("Não consegui gerar a linha digitável agora");
      expect(all).toContain("PIX COPIA E COLA"); // o resto do plano segue
    }
  });

  it("cliente bloqueado: plano tem a AÇÃO de desbloqueio (uuid) antes do encerramento", async () => {
    const f = fake(titulos({ bloqueado: "sim" }));
    const items = await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt);
    const idx = items.findIndex(i => i.kind === "unlock");
    expect(idx).toBeGreaterThan(0);
    expect(items[idx]).toEqual({ kind: "unlock", uuid: "uuid-ana" });
    expect(items[items.length - 1]).toEqual({ kind: "close" });
    // a consulta em si NÃO desbloqueia: só o plano pede a ação
    expect(unlockCalls(f)).toBe(0);
  });

  it("resposta sem titulos: mensagem de erro (sem exceção)", async () => {
    const f = fake({ dados_cliente: {} });
    const items = await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt);
    expect(texts(items)).toEqual([OPSS_TEXT]);
  });
});

describe("MK-Auth: erros", () => {
  it("falha de autenticação (401): mensagem de erro, sem token no plano", async () => {
    const f = fake(titulos(), { authFail: true });
    const items = await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt);
    expect(texts(items)).toEqual([OPSS_TEXT]);
    expect(JSON.stringify(items)).not.toContain(TOKEN);
    expect(JSON.stringify(items)).not.toContain(CLIENT_SECRET);
  });

  it("5xx na consulta: propaga para o retry (leitura), com status e sem segredos", async () => {
    const f = fake(titulos(), { showStatus: 503 });
    const err: any = await buildMkauthPlan("52998224725", cfg, deps(f.http), fmt).catch(e => e);
    expect(err.response).toEqual({ status: 503 });
    expect(JSON.stringify(err)).not.toContain(CLIENT_SECRET);
    expect(JSON.stringify(err)).not.toContain(TOKEN);
  });
});

describe("MK-Auth: desbloqueio (ação no ERP)", () => {
  it("unlockMkauth: autentica e chama o desbloqueio uma vez com o uuid", async () => {
    const f = fake(titulos());
    await unlockMkauth(cfg, deps(f.http), "uuid-ana");
    expect(unlockCalls(f)).toBe(1);
    expect(f.calls.find(c => c.url.includes("/cliente/desbloqueio/"))?.url).toBe(`${BASE}/api/cliente/desbloqueio/uuid-ana`);
  });

  it("unlockMkauth: erro do ERP propaga sanitizado (sem segredos)", async () => {
    const f = fake(titulos());
    f.unlockFail.left = 1;
    const err: any = await unlockMkauth(cfg, deps(f.http), "uuid-ana").catch(e => e);
    expect(err.response).toEqual({ status: 500 });
    expect(JSON.stringify(err)).not.toContain(CLIENT_SECRET);
  });

  it("texto de sucesso é o do legado", () => {
    expect(UNLOCK_OK_TEXT_1).toContain("Pronto liberei!");
  });
});
