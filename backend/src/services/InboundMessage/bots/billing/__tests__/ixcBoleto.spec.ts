import { Budget } from "../../budget";
import { BillingHttp } from "../http";
import { buildIxc2ViaPlan, buildIxcTrustPlan, IXC_NO_LINE_TEXT, ixcConfigFrom, IxcHooks } from "../ixc";
import { trustUnlockLimitText, UnlockState } from "../trustUnlock";

jest.mock("../../../../../libs/cache", () => ({ cacheLayer: { get: jest.fn(), set: jest.fn(), del: jest.fn() } }));

// stub IXC (só rotas usadas no plano). Fatura com impresso 'N' até o get_boleto; linha só depois de impressa.
const DOC = "52998224725";
const cfg = ixcConfigFrom({ ip: "https://ixc.test", token: "TEST-IXC-BOLETO" });
const fmt = (t: string): string => t;

interface Stub {
  http: BillingHttp;
  calls: string[];
  boletoCalls: () => number;
  areceberCalls: () => number;
}

const stubFor = (opts: { lineAfterPrint?: string | null; boletoError?: any; contractStatus?: string; printedInitially?: boolean } = {}): Stub => {
  const calls: string[] = [];
  let printed = !!opts.printedInitially;
  const lineAfter = opts.lineAfterPrint === undefined ? "LINHA-PRINTED-901" : opts.lineAfterPrint;
  const routes: Record<string, (data: any) => any> = {
    cliente: () => ({ type: "success", total: 1, registros: [{ id: 77, razao: "ANA SILVA" }] }),
    fn_areceber: () => ({
      registros: [
        {
          id: 901,
          valor: "99.90",
          data_vencimento: "2026-01-10",
          impresso: printed ? "S" : "N",
          linha_digitavel: printed && lineAfter ? lineAfter : ""
        }
      ]
    }),
    get_boleto: () => {
      if (opts.boletoError) throw opts.boletoError;
      printed = true;
      return { type: "success", base64: "PDF-DESCARTADO" };
    },
    get_pix: () => ({ type: "error" }),
    cliente_contrato: () => ({ registros: [{ id: 33, status_internet: opts.contractStatus ?? "A" }] })
  };
  const http: BillingHttp = {
    get: async () => {
      throw new Error("IXC usa send");
    },
    send: async ({ method, url, data }) => {
      const path = url.split("/webservice/v1/")[1];
      calls.push(`${method} ${path}`);
      const r = routes[path];
      if (!r) throw new Error(`rota inesperada ${path}`);
      return { data: r(data) };
    }
  };
  return {
    http,
    calls,
    boletoCalls: () => calls.filter(c => c.includes("get_boleto")).length,
    areceberCalls: () => calls.filter(c => c.includes("fn_areceber")).length
  };
};

const memoryHooks = (state: UnlockState | null = null) => {
  const printed = new Map<number, string>();
  const hooks: IxcHooks = {
    unlockState: async () => state,
    printed: {
      get: async id => printed.get(id) ?? null,
      set: async id => {
        printed.set(id, "ok");
      }
    }
  };
  return { hooks, printed };
};

const texts = (items: any[]): string[] => items.filter(i => i.kind === "text").map(i => i.text);

describe("get_boleto (2ª via, fatura não impressa)", () => {
  it("impresso 'N' → get_boleto 1x, reconsulta da fatura e linha digitável no plano", async () => {
    const s = stubFor();
    const { hooks, printed } = memoryHooks();
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    expect(s.boletoCalls()).toBe(1);
    expect(s.areceberCalls()).toBe(2); // antes e depois do get_boleto
    expect(texts(items)).toContain("LINHA-PRINTED-901");
    expect(texts(items)).not.toContain(IXC_NO_LINE_TEXT);
    expect(printed.get(901)).toBe("ok");
  });

  it("marcador ixc_printed já gravado → get_boleto NÃO repete (só reconsulta)", async () => {
    // o ERP já está impresso (o marcador só existe depois da escrita no ERP)
    const s = stubFor({ printedInitially: true });
    const { hooks, printed } = memoryHooks();
    printed.set(901, "ok");
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    expect(s.boletoCalls()).toBe(0);
    expect(texts(items)).toContain("LINHA-PRINTED-901");
  });

  it("erro transitório no get_boleto: relança e NÃO marca (o retry refaz a etapa)", async () => {
    const s = stubFor({ boletoError: Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }) });
    const { hooks, printed } = memoryHooks();
    await expect(buildIxc2ViaPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt)).rejects.toBeTruthy();
    expect(printed.has(901)).toBe(false);
  });

  it("erro definitivo no get_boleto (400): marca como feita e segue com a fatura", async () => {
    const s = stubFor({ boletoError: Object.assign(new Error("bad"), { response: { status: 400 } }) });
    const { hooks, printed } = memoryHooks();
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    expect(printed.get(901)).toBe("ok");
    expect(texts(items).some(t => t.includes("Segue a segunda-via"))).toBe(true);
  });

  it("sem linha digitável mesmo depois do get_boleto → texto alternativo, sem 'Código de Barras'", async () => {
    const s = stubFor({ lineAfterPrint: null });
    const { hooks } = memoryHooks();
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    expect(texts(items)).toContain(IXC_NO_LINE_TEXT);
    expect(texts(items).some(t => t.includes("Código de Barras"))).toBe(false);
  });
});

describe("ordem: janela de 48 h antes do texto 'vou desbloquear'", () => {
  const blockedStub = () => stubFor({ contractStatus: "D" });

  it("janela sem uso: 'vi tambem … Vou desbloquear' e item de AÇÃO (contrato 33)", async () => {
    const s = blockedStub();
    const { hooks } = memoryHooks(null);
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    const unlock = items.find(i => i.kind === "unlock") as any;
    expect(unlock).toMatchObject({ provider: "ixc", contractId: 33, clientId: 77 });
    expect(texts(items).some(t => t.includes("vi tambem que a sua conexão esta bloqueada"))).toBe(true);
  });

  it("janela já usada com sucesso ('ok'): só o texto de limite, sem prometer ação e sem item de unlock", async () => {
    const s = blockedStub();
    const { hooks } = memoryHooks("ok");
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    expect(items.some(i => i.kind === "unlock")).toBe(false);
    expect(texts(items).some(t => t.includes("vi tambem"))).toBe(false);
    expect(texts(items)).toContain(trustUnlockLimitText("ok"));
  });

  it("janela com falha ('failed'): texto neutro, sem 'Vou desbloquear'", async () => {
    const s = blockedStub();
    const { hooks } = memoryHooks("failed");
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    expect(items.some(i => i.kind === "unlock")).toBe(false);
    expect(texts(items).some(t => t.includes("vi tambem"))).toBe(false);
    expect(texts(items)).toContain(trustUnlockLimitText("failed"));
    expect(items[items.length - 1].kind).toBe("text");
  });

  it("religue com janela já usada: só o texto de limite (sem 'Vou desbloquear' e sem ação)", async () => {
    const s = blockedStub();
    const { hooks } = memoryHooks("failed");
    const items = await buildIxcTrustPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    expect(items).toEqual([{ kind: "text", text: trustUnlockLimitText("failed") }]);
  });

  it("religue sem janela usada: 'a sua conexão esta bloqueada … Vou desbloquear' e ação", async () => {
    const s = blockedStub();
    const { hooks } = memoryHooks(null);
    const items = await buildIxcTrustPlan(DOC, cfg, { http: s.http, budget: new Budget(1_000_000), hooks }, fmt);
    expect(items.some(i => i.kind === "unlock")).toBe(true);
  });
});
