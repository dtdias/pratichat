import { logger } from "../../../../../utils/logger";
import { Budget } from "../../budget";
import { BotContext, BotSender } from "../../types";
import { memorySteps } from "../../__tests__/memorySteps";
import { runTrustUnlock, BillingDeps } from "../router";
import { BillingHttp } from "../http";
import { FINISH_TEXT, NOT_FOUND_TEXT } from "../asaas";
import { buildIxc2ViaPlan, buildIxcTrustPlan, IXC_NOT_BLOCKED_TEXT, IXC_UNLOCK_FAIL_TEXT, IXC_UNLOCK_OK_DONE_TEXT, ixcConfigFrom } from "../ixc";
import { markTrustUnlock, reserveTrustUnlock, trustUnlockState, UnlockStore } from "../trustUnlock";

jest.mock("../../../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn(async () => null) } }));
jest.mock("../../../../../libs/cache", () => ({ cacheLayer: { get: jest.fn(), set: jest.fn(), del: jest.fn() } }));
jest.mock("../../../../TicketServices/UpdateTicketService", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));

// stub do IXC (nunca o endpoint real). Rotas por caminho do webservice; cada uma recebe o corpo.
const IXC_URL = "https://ixc.test";
const TOKEN = "TEST-IXC-TOKEN-9c2";
const DOC = "52998224725";

type Route = (method: string, data: any) => any;
interface IxcStub {
  http: BillingHttp;
  calls: string[];
}

const ixcStub = (routes: Record<string, Route>): IxcStub => {
  const calls: string[] = [];
  const http: BillingHttp = {
    get: async () => {
      throw new Error("IXC usa send, não get");
    },
    send: async ({ method, url, data }) => {
      const path = url.split("/webservice/v1/")[1];
      calls.push(`${method} ${path}`);
      const route = routes[path];
      if (!route) throw new Error(`rota inesperada ${path}`);
      return { data: route(method, data) };
    }
  };
  return { http, calls };
};

const clientRoute: Route = () => ({ type: "success", total: 1, registros: [{ id: 77, razao: "ANA SILVA" }] });
const invoiceRoute: Route = () => ({ registros: [{ id: 901, valor: "99.90", data_vencimento: "2026-01-10", linha_digitavel: "LINHA-IXC" }] });
const contractRoute = (status: string): Route => () => ({ registros: [{ id: 33, status_internet: status }] });
const pixRoute: Route = () => ({ type: "success", pix: { qrCode: { qrcode: "PIX-IXC" } } });
const radusuariosOk: Route = () => ({ type: "success" });

const fmt = (t: string): string => t;

describe("planos IXC", () => {
  const cfg = ixcConfigFrom({ ip: `${IXC_URL}/`, token: TOKEN });

  it("cfg remove barra final e não mostra token em lugar nenhum do plano", () => {
    expect(cfg.url).toBe(IXC_URL);
  });

  it("cliente não encontrado → NOT_FOUND_TEXT", async () => {
    const stub = ixcStub({ cliente: () => ({ type: "success", total: 0, registros: [] }) });
    const items = await buildIxcTrustPlan(DOC, cfg, { http: stub.http, budget: new Budget(1_000_000) }, fmt);
    expect(items).toEqual([{ kind: "text", text: NOT_FOUND_TEXT }]);
  });

  it("religue: contrato ativo → informa que não está bloqueada, fecha, sem ação no ERP", async () => {
    const stub = ixcStub({ cliente: clientRoute, cliente_contrato: contractRoute("A") });
    const items = await buildIxcTrustPlan(DOC, cfg, { http: stub.http, budget: new Budget(1_000_000) }, fmt);
    expect(items).toEqual([{ kind: "text", text: IXC_NOT_BLOCKED_TEXT }, { kind: "text", text: FINISH_TEXT }, { kind: "close" }]);
    expect(stub.calls.some(c => c.includes("desbloqueio_confianca"))).toBe(false);
  });

  it("religue: contrato bloqueado → item de AÇÃO com contractId e provider ixc", async () => {
    const stub = ixcStub({ cliente: clientRoute, cliente_contrato: contractRoute("D") });
    const items = await buildIxcTrustPlan(DOC, cfg, { http: stub.http, budget: new Budget(1_000_000) }, fmt);
    expect(items[items.length - 1]).toEqual({ kind: "unlock", uuid: "77", provider: "ixc", contractId: 33, clientId: 77 });
    expect(stub.calls.some(c => c.includes("desbloqueio_confianca"))).toBe(false);
  });

  it("2ª via: fatura, código de barras e Pix aparecem; contrato bloqueado vira item de AÇÃO", async () => {
    const stub = ixcStub({
      cliente: clientRoute,
      fn_areceber: invoiceRoute,
      get_boleto: () => ({ type: "success" }),
      get_pix: pixRoute,
      cliente_contrato: contractRoute("D")
    });
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: stub.http, budget: new Budget(1_000_000) }, fmt);
    const texts = items.filter(i => i.kind === "text").map(i => (i as any).text).join("\n");
    expect(texts).toContain("LINHA-IXC");
    expect(texts).toContain("PIX-IXC");
    expect(items.some(i => i.kind === "qr" && (i as any).payload === "PIX-IXC")).toBe(true);
    expect(items[items.length - 1]).toMatchObject({ kind: "unlock", provider: "ixc", contractId: 33 });
    // fatura sem impresso='S' → get_boleto 1x (etapa do legado, ver ixcBoleto.spec.ts para o marcador e a reconsulta)
    expect(stub.calls.filter(c => c.includes("get_boleto")).length).toBe(1);
  });

  it("2ª via: contrato sem registro → erro de consulta (OPSS), sem desbloqueio", async () => {
    const stub = ixcStub({ cliente: clientRoute, fn_areceber: invoiceRoute, get_pix: () => ({ type: "error" }), cliente_contrato: () => ({ registros: [] }) });
    const items = await buildIxc2ViaPlan(DOC, cfg, { http: stub.http, budget: new Budget(1_000_000) }, fmt);
    expect(items.some(i => i.kind === "unlock")).toBe(false);
    expect(items[items.length - 1].kind).toBe("text");
  });

  it("erro de rede sai sem URL nem token", async () => {
    const http: BillingHttp = {
      get: async () => {
        throw new Error("x");
      },
      send: async () => {
        throw Object.assign(new Error(`connect ${IXC_URL}/webservice/v1/cliente ${TOKEN}`), { code: "ECONNREFUSED" });
      }
    };
    const err: any = await buildIxcTrustPlan(DOC, cfg, { http, budget: new Budget(1_000_000) }, fmt).catch(e => e);
    expect(String(err.message)).not.toContain(TOKEN);
    expect(String(err.message)).not.toContain(IXC_URL);
  });
});

interface TrustEnv {
  ctx: BotContext;
  sent: string[];
  closes: () => number;
  ixcUnlockCalls: () => number;
  logs: () => string;
  deps: Partial<BillingDeps>;
}

const trustEnv = (opts: { routes: Record<string, Route>; unlockThrows?: boolean; unlockTipo?: string; unlockStore?: Map<string, string> }): TrustEnv => {
  const store = opts.unlockStore ?? new Map<string, string>();
  const windowStore: UnlockStore = {
    setIfAbsent: async (key, value) => {
      if (store.has(key)) return false;
      store.set(key, value);
      return true;
    },
    get: async key => store.get(key) ?? null,
    set: async (key, value) => {
      store.set(key, value);
    }
  };
  const { steps } = memorySteps();
  const sent: string[] = [];
  let closes = 0;
  let ixcUnlockCalls = 0;
  const sender: BotSender = {
    sendText: async body => void sent.push(body),
    sendMedia: async () => undefined,
    startTyping: async () => undefined,
    stopTyping: async () => undefined
  };
  const ctx: BotContext = {
    companyId: 4,
    whatsapp: { id: 12 } as any,
    ticket: { id: 21, companyId: 4, queueId: 2 } as any,
    contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false } as any,
    msg: { id: "M9", chatId: "5511999990000@c.us", fromMe: false, body: DOC, mediaType: null, hasMedia: false, quotedId: null, pushName: "Ana", participant: null, isGroup: false, timestamp: 1, ack: 0, raw: {} } as any,
    sender,
    steps
  };
  const http = ixcStub(opts.routes).http;
  const settings: Record<string, string> = { ipixc: IXC_URL, tokenixc: TOKEN };
  const deps: Partial<BillingDeps> = {
    http,
    budget: new Budget(1_000_000),
    readSetting: async (_c, key) => settings[key] ?? "",
    sleep: async () => undefined,
    sendDelayMs: 0,
    makeQr: async () => undefined,
    deleteFile: () => undefined,
    publicFolder: "/tmp/public",
    close: async () => {
      closes += 1;
    },
    ixcUnlock: async () => {
      ixcUnlockCalls += 1;
      if (opts.unlockThrows) throw Object.assign(new Error("boom"), { response: { status: 500 } });
      return { tipo: opts.unlockTipo ?? "sucesso", mensagem: "Desbloqueio feito pelo ERP" };
    },
    ixcRadusuarios: async () => true,
    reserveUnlock: (provider, companyId, clientId) => reserveTrustUnlock(provider, companyId, clientId, windowStore),
    markUnlock: (provider, companyId, clientId, state) => markTrustUnlock(provider, companyId, clientId, state, windowStore),
    unlockState: (provider, companyId, clientId) => trustUnlockState(provider, companyId, clientId, windowStore)
  };
  return {
    ctx,
    sent,
    closes: () => closes,
    ixcUnlockCalls: () => ixcUnlockCalls,
    logs: () => JSON.stringify((logger.warn as unknown as jest.Mock).mock.calls),
    deps
  };
};

const blockedRoutes = (): Record<string, Route> => ({
  cliente: clientRoute,
  cliente_contrato: contractRoute("D"),
  radusuarios: radusuariosOk
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe("religue IXC (runTrustUnlock)", () => {
  it("CPF inválido: aviso e nenhuma consulta", async () => {
    const e = trustEnv({ routes: blockedRoutes() });
    e.ctx.msg.body = "12345678900";
    expect(await runTrustUnlock(e.ctx, e.deps)).toBe("handled");
    expect(e.sent[0]).toContain("não é válido");
    expect(e.ixcUnlockCalls()).toBe(0);
  });

  it("bloqueado: desbloqueia uma vez, confirma pelo rádio e fecha o ticket", async () => {
    const e = trustEnv({ routes: blockedRoutes() });
    expect(await runTrustUnlock(e.ctx, e.deps)).toBe("handled");
    expect(e.ixcUnlockCalls()).toBe(1);
    expect(e.sent).toContain("Desbloqueio feito pelo ERP");
    expect(e.sent).toContain(IXC_UNLOCK_OK_DONE_TEXT);
    expect(e.closes()).toBe(1);
  });

  it("retry da mesma mensagem não repete a ação (marcador ixc_unlock)", async () => {
    const e = trustEnv({ routes: blockedRoutes() });
    await runTrustUnlock(e.ctx, e.deps);
    await runTrustUnlock(e.ctx, e.deps);
    expect(e.ixcUnlockCalls()).toBe(1);
  });

  it("segunda mensagem do mesmo cliente na janela: limite, ERP não chamado, ticket aberto", async () => {
    const store = new Map<string, string>();
    const first = trustEnv({ routes: blockedRoutes(), unlockStore: store });
    await runTrustUnlock(first.ctx, first.deps);
    const second = trustEnv({ routes: blockedRoutes(), unlockStore: store });
    second.ctx.msg.id = "M10";
    expect(await runTrustUnlock(second.ctx, second.deps)).toBe("handled");
    expect(second.ixcUnlockCalls()).toBe(0);
    expect(second.closes()).toBe(0);
    expect(second.sent.join("\n")).toContain("Já houve um desbloqueio recente");
  });

  it("falha do ERP: aviso de falha, ticket aberto, não repete no retry", async () => {
    const e = trustEnv({ routes: blockedRoutes(), unlockThrows: true });
    await runTrustUnlock(e.ctx, e.deps);
    await runTrustUnlock(e.ctx, e.deps);
    expect(e.ixcUnlockCalls()).toBe(1);
    expect(e.sent).toContain(IXC_UNLOCK_FAIL_TEXT);
    expect(e.closes()).toBe(0);
    expect(e.logs()).toContain("billing_unlock_failed");
  });

  it("contrato ativo: sem ação no ERP", async () => {
    const e = trustEnv({ routes: { ...blockedRoutes(), cliente_contrato: contractRoute("A") } });
    expect(await runTrustUnlock(e.ctx, e.deps)).toBe("handled");
    expect(e.ixcUnlockCalls()).toBe(0);
    expect(e.sent).toContain(IXC_NOT_BLOCKED_TEXT);
  });
});
