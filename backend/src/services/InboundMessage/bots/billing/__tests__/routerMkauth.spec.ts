import { logger } from "../../../../../utils/logger";
import { Budget } from "../../budget";
import { isBotStageError } from "../../botStage";
import { BotContext, BotSender } from "../../types";
import { memorySteps } from "../../__tests__/memorySteps";
import { BillingDeps, runBilling } from "../router";
import { BillingHttp } from "../http";
import { FINISH_TEXT } from "../asaas";
import { HTTP_NOT_FOUND_TEXT, UNLOCK_FAIL_TEXT, UNLOCK_OK_TEXT_1, UNLOCK_OK_TEXT_2, unlockMkauth } from "../mkauth";
import {
  markTrustUnlock,
  reserveTrustUnlock,
  trustUnlockKey,
  trustUnlockState,
  TRUST_UNLOCK_LIMIT_TEXT,
  TRUST_UNLOCK_UNAVAILABLE_TEXT,
  UnlockStore
} from "../trustUnlock";

jest.mock("../../../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn(async () => null) } }));
jest.mock("../../../../../libs/cache", () => ({ cacheLayer: { get: jest.fn(), set: jest.fn(), del: jest.fn() } }));
jest.mock("../../../../TicketServices/UpdateTicketService", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));

// stub do MK-Auth (nunca o endpoint real)
const BASE = "https://mkauth.test";
const CLIENT_SECRET = "TEST-MK-SECRET-router-7f1";
const SETTINGS_MK = { ipmkauth: BASE, clientidmkauth: "TEST-MK-ID", clientsecretmkauth: CLIENT_SECRET };

interface Env {
  ctx: BotContext;
  sent: string[];
  media: any[];
  erp: { unlockCalls: number; unlockFailLeft: number; authCalls: number; showCalls: number };
  logs: () => string;
  closes: number;
  sendFailText: { on: number; count: number };
  deps: Partial<BillingDeps>;
}

const makeEnv = (over: { body?: string; settings?: Record<string, string>; cpfNumber?: string; blocked?: boolean; msgId?: string; unlockStore?: Map<string, string> } = {}): Env => {
  // janela de desbloqueio por cliente: store compartilhado entre mensagens quando o teste passa um Map
  const unlockStore = over.unlockStore ?? new Map<string, string>();
  const windowStore: UnlockStore = {
    setIfAbsent: async (key, value) => {
      if (unlockStore.has(key)) return false;
      unlockStore.set(key, value);
      return true;
    },
    get: async key => unlockStore.get(key) ?? null,
    set: async (key, value) => {
      unlockStore.set(key, value);
    }
  };
  const { steps } = memorySteps();
  const sent: string[] = [];
  const media: any[] = [];
  const erp = { unlockCalls: 0, unlockFailLeft: 0, authCalls: 0, showCalls: 0 };
  const sendFailText = { on: 0, count: 0 };
  let closes = 0;
  const settings = over.settings ?? SETTINGS_MK;
  const sender: BotSender = {
    sendText: async body => {
      sendFailText.count += 1;
      if (sendFailText.on > 0 && sendFailText.count === sendFailText.on) throw new Error("ERR_SENDING_WAPP_MSG");
      sent.push(body);
    },
    sendMedia: async m => void media.push(m),
    startTyping: async () => undefined,
    stopTyping: async () => undefined
  };
  const ticket: any = { id: 11, companyId: 4, queueId: 2 };
  const ctx: BotContext = {
    companyId: 4,
    whatsapp: { id: 12 } as any,
    ticket,
    contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false },
    msg: { id: over.msgId ?? "M1", chatId: "5511999990000@c.us", fromMe: false, body: over.body ?? "52998224725", mediaType: null, hasMedia: false, quotedId: null, pushName: "Ana", participant: null, isGroup: false, timestamp: 1, ack: 0, raw: {} } as any,
    sender,
    steps
  };
  const http: BillingHttp = {
    get: async (url, o) => {
      if (url === `${BASE}/api/`) {
        erp.authCalls += 1;
        return { data: "JWT-FAKE-router" };
      }
      if (url.includes("/cliente/show/")) {
        erp.showCalls += 1;
        return {
          data: {
            dados_cliente: {
              titulos: {
                nome: "Ana", valor: "99", datavenc: "2026-01-10", titulo: "T1", linhadig: "LINHA-MK",
                qrcode: "PIX-MK", bloqueado: over.blocked ? "sim" : "nao", uuid_cliente: "uuid-x"
              }
            }
          }
        };
      }
      if (url.includes("/cliente/desbloqueio/")) {
        erp.unlockCalls += 1;
        if (erp.unlockFailLeft > 0) {
          erp.unlockFailLeft -= 1;
          throw Object.assign(new Error("boom"), { response: { status: 500 } });
        }
        return { data: {} };
      }
      throw new Error(`rota inesperada ${url} ${o.params ?? ""}`);
    }
  };
  const deps: Partial<BillingDeps> = {
    http,
    budget: new Budget(1_000_000),
    // o desbloqueio usa o MESMO fake de ERP (conta as chamadas e injeta falhas)
    unlock: async (_companyId, uuid) => {
      await unlockMkauth({ url: BASE, clientId: "TEST-MK-ID", clientSecret: CLIENT_SECRET }, { http, budget: new Budget(1_000_000) }, uuid);
    },
    // limite por cliente (mesma função de produção, com store em memória)
    reserveUnlock: (provider, companyId, clientId) => reserveTrustUnlock(provider, companyId, clientId, windowStore),
    markUnlock: (provider, companyId, clientId, state) => markTrustUnlock(provider, companyId, clientId, state, windowStore),
    unlockState: (provider, companyId, clientId) => trustUnlockState(provider, companyId, clientId, windowStore),
    readSetting: async (_c, key) => settings[key as keyof typeof settings] ?? "",
    sleep: async () => undefined,
    sendDelayMs: 0,
    makeQr: async () => undefined,
    deleteFile: () => undefined,
    publicFolder: "/tmp/public",
    close: async () => {
      closes += 1;
    }
  };
  return {
    ctx,
    sent,
    media,
    erp,
    sendFailText,
    deps,
    get closes() {
      return closes;
    },
    logs: () => JSON.stringify((logger.warn as unknown as jest.Mock).mock.calls)
  } as Env;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("escolha do provedor", () => {
  it("só MK-Auth configurado: responde pelo MK-Auth (boleto e encerramento)", async () => {
    const e = makeEnv();
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.sent.some(t => t.includes("Localizei seu Cadastro! *Ana*"))).toBe(true);
    expect(e.sent).toContain("LINHA-MK");
    expect(e.sent).toContain(FINISH_TEXT);
    expect(e.closes).toBe(1);
  });

  it("Asaas configurado: ele responde, mesmo com MK-Auth (um provedor por mensagem)", async () => {
    const e = makeEnv({ settings: { ...SETTINGS_MK, asaas: "TEST-ASAAS" } });
    e.deps.http = { get: async () => ({ data: { data: [], totalCount: 0 } }) } as BillingHttp;
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.erp.authCalls).toBe(0);
    expect(e.sent).toEqual(["Aguarde! Estamos consultando na base de dados!", "Cadastro não localizado! *CPF/CNPJ* incorreto ou inválido. Tenta novamente!"]);
  });

  it("nenhum provedor: billing_not_configured (log) e o fluxo normal segue (skipped)", async () => {
    const e = makeEnv({ settings: {} });
    expect(await runBilling(e.ctx, e.deps)).toBe("skipped");
    expect(e.logs()).toContain("billing_not_configured");
    expect(e.sent).toEqual([]);
  });

  it("só IXC configurado sem suporte a corpo no HTTP do teste: billing_failed, OPSS e handled", async () => {
    const e = makeEnv({ settings: { ipixc: "https://ixc.test", tokenixc: "TEST-IXC" } });
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.logs()).toContain("billing_failed");
  });

  it("MK-Auth com clientId vazio: não é configuração completa (billing_not_configured)", async () => {
    const e = makeEnv({ settings: { ipmkauth: BASE, clientidmkauth: "", clientsecretmkauth: CLIENT_SECRET } });
    expect(await runBilling(e.ctx, e.deps)).toBe("skipped");
    expect(e.logs()).toContain("billing_not_configured");
  });

  it("mensagem que não é documento: silêncio (sem log de configuração)", async () => {
    const e = makeEnv({ settings: {}, body: "oi" });
    expect(await runBilling(e.ctx, e.deps)).toBe("skipped");
    expect(e.logs()).not.toContain("billing_not_configured");
  });
});

describe("desbloqueio de confiança: a AÇÃO acontece no máximo 1x", () => {
  it("cliente bloqueado: desbloqueia 1x, avisa, encerra", async () => {
    const e = makeEnv({ blocked: true });
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.erp.unlockCalls).toBe(1);
    expect(e.sent).toContain(UNLOCK_OK_TEXT_1);
    expect(e.sent).toContain(UNLOCK_OK_TEXT_2);
    expect(e.sent).toContain(FINISH_TEXT);
    expect(e.closes).toBe(1);
  });

  it("falha no envio DEPOIS do desbloqueio: o retry NÃO desbloqueia de novo e envia o resultado 1x", async () => {
    const e = makeEnv({ blocked: true });
    // sendText na ordem: 1 Aguarde, 2 Localizei, 3 Segue, 4 linha, 5 'PIX COPIA E COLA', 6 código Pix,
    // 7 'vi tambem bloqueada', 8 'Estou liberando', 9 'Pronto liberei' (resultado do desbloqueio)
    e.sendFailText.on = 9;
    const err = await runBilling(e.ctx, e.deps).catch(x => x);
    expect(err).toBeTruthy();
    expect(isBotStageError(err)).toBe(true);
    expect(e.erp.unlockCalls).toBe(1);

    e.sendFailText.on = 0;
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.erp.unlockCalls).toBe(1); // NÃO repetiu
    expect(e.sent.filter(t => t === UNLOCK_OK_TEXT_1).length).toBe(1);
    expect(e.sent.filter(t => t === FINISH_TEXT).length).toBe(1);
    expect(e.closes).toBe(1);
  });

  it("desbloqueio falha (500): mensagem de erro, NÃO repete, NÃO encerra (ticket fica aberto)", async () => {
    const e = makeEnv({ blocked: true });
    e.erp.unlockFailLeft = 5;
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.erp.unlockCalls).toBe(1);
    expect(e.sent).toContain(UNLOCK_FAIL_TEXT);
    expect(e.sent).not.toContain(FINISH_TEXT);
    expect(e.closes).toBe(0);

    // retry: nenhuma nova ação no ERP, nenhuma mensagem nova de resultado
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.erp.unlockCalls).toBe(1);
    expect(e.sent.filter(t => t === UNLOCK_FAIL_TEXT).length).toBe(1);
    expect(e.closes).toBe(0);
  });

  it("não cadastrado no MK-Auth: mensagem de cadastro não localizado (sem desbloqueio)", async () => {
    const e = makeEnv();
    e.deps.http = {
      get: async url => {
        if (url === `${BASE}/api/`) return { data: "JWT" };
        return { data: "NULL" };
      }
    } as BillingHttp;
    await runBilling(e.ctx, e.deps);
    expect(e.sent.slice(-1)[0]).toBe("Cadastro não localizado! *CPF/CNPJ* incorreto ou inválido. Tenta novamente!");
    expect(e.erp.unlockCalls).toBe(0);
    expect(HTTP_NOT_FOUND_TEXT).toContain("Não consegui encontrar");
  });
});

describe("limite de desbloqueio por cliente (proteção nova, janela de WAHA_TRUST_UNLOCK_WINDOW_S)", () => {
  it("chave e TTL: <provedor>:unlock:<companyId>:<cliente>, janela padrão de 48 h em ms", async () => {
    expect(trustUnlockKey("mkauth", 4, "uuid-ana")).toBe("mkauth:unlock:4:uuid-ana");
    const ttls = new Map<string, number>();
    const store: UnlockStore = {
      setIfAbsent: async (k, v, ttl) => {
        ttls.set(k, ttl);
        return true;
      },
      get: async () => null,
      set: async () => undefined
    };
    expect(await reserveTrustUnlock("mkauth", 4, "uuid-ana", store)).toBe(true);
    expect(ttls.get("mkauth:unlock:4:uuid-ana")).toBe(172800 * 1000);
  });

  it("2º desbloqueio em OUTRA mensagem dentro da janela (1º feito): NÃO chama o ERP; aviso 'já houve um desbloqueio'", async () => {
    const store = new Map<string, string>();
    const first = makeEnv({ blocked: true, msgId: "M-1", unlockStore: store });
    expect(await runBilling(first.ctx, first.deps)).toBe("handled");
    expect(first.erp.unlockCalls).toBe(1);
    expect(first.sent).toContain(UNLOCK_OK_TEXT_1);
    expect(first.closes).toBe(1);
    expect(store.get("mkauth:unlock:4:uuid-x")).toBe("ok"); // resultado guardado na reserva

    const second = makeEnv({ blocked: true, msgId: "M-2", unlockStore: store });
    expect(await runBilling(second.ctx, second.deps)).toBe("handled");
    expect(second.erp.unlockCalls).toBe(0); // sem chamada ao ERP
    expect(second.erp.showCalls).toBe(1); // a consulta (leitura) segue
    expect(second.sent).toContain(TRUST_UNLOCK_LIMIT_TEXT);
    expect(second.sent).not.toContain(UNLOCK_OK_TEXT_1);
    expect(second.sent).not.toContain(FINISH_TEXT);
    expect(second.closes).toBe(0); // ticket fica aberto para o atendente
    expect(second.logs()).toContain("billing_unlock_limited");
  });

  it("tentativa que FALHOU: reserva a janela (sem repetir a ação) e o aviso é NEUTRO (não diz que houve desbloqueio)", async () => {
    const store = new Map<string, string>();
    const first = makeEnv({ blocked: true, msgId: "M-3", unlockStore: store });
    first.erp.unlockFailLeft = 1;
    await runBilling(first.ctx, first.deps);
    expect(first.erp.unlockCalls).toBe(1);
    expect(store.get("mkauth:unlock:4:uuid-x")).toBe("failed");

    const second = makeEnv({ blocked: true, msgId: "M-4", unlockStore: store });
    await runBilling(second.ctx, second.deps);
    expect(second.erp.unlockCalls).toBe(0);
    expect(second.sent).toContain(TRUST_UNLOCK_UNAVAILABLE_TEXT);
    expect(second.sent).not.toContain(TRUST_UNLOCK_LIMIT_TEXT);
    expect(second.sent.join("\n")).not.toContain("Já houve um desbloqueio");
  });

  it("reserva sem resultado (concorrente/crash, estado pending): aviso neutro, sem ERP", async () => {
    const store = new Map<string, string>([["mkauth:unlock:4:uuid-x", "pending"]]);
    const e = makeEnv({ blocked: true, msgId: "M-5", unlockStore: store });
    await runBilling(e.ctx, e.deps);
    expect(e.erp.unlockCalls).toBe(0);
    expect(e.sent).toContain(TRUST_UNLOCK_UNAVAILABLE_TEXT);
  });

  it("janelas independentes por cliente, por empresa e por provedor (o IXC usa o mesmo mecanismo)", async () => {
    const memory = new Map<string, string>();
    const store: UnlockStore = {
      setIfAbsent: async (k, v) => {
        if (memory.has(k)) return false;
        memory.set(k, v);
        return true;
      },
      get: async k => memory.get(k) ?? null,
      set: async (k, v) => {
        memory.set(k, v);
      }
    };
    expect(await reserveTrustUnlock("mkauth", 4, "uuid-A", store)).toBe(true);
    expect(await reserveTrustUnlock("mkauth", 4, "uuid-A", store)).toBe(false);
    expect(await reserveTrustUnlock("mkauth", 4, "uuid-B", store)).toBe(true);
    expect(await reserveTrustUnlock("mkauth", 5, "uuid-A", store)).toBe(true);
    expect(await reserveTrustUnlock("ixc", 4, "uuid-A", store)).toBe(true);
    expect(await trustUnlockState("mkauth", 4, "uuid-A", store)).toBe("pending");
    expect(await trustUnlockState("mkauth", 4, "uuid-Z", store)).toBeNull();
  });
});
