import { logger } from "../../../../../utils/logger";
import { Budget } from "../../budget";
import { isBotStageError } from "../../botStage";
import { BotContext, BotSender } from "../../types";
import { memorySteps } from "../../__tests__/memorySteps";
import { BillingDeps, isBillingQueue, runBilling } from "../router";
import { BillingHttp } from "../http";

jest.mock("../../../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn(async () => null) } }));
jest.mock("../../../../../libs/cache", () => ({ cacheLayer: { get: jest.fn(), set: jest.fn(), del: jest.fn() } }));
jest.mock("../../../../TicketServices/UpdateTicketService", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));

const TOKEN = "TEST-TOKEN-asaas-router-7d2";
const BASE = "https://asaas.test/api/v3";
// stub do ERP: nunca o endpoint real (a base é lida em tempo de chamada)
process.env.ASAAS_BASE_URL = BASE;

interface Env {
  ctx: BotContext;
  sent: string[];
  media: any[];
  sendFails: { text: number; media: number };
  erpCalls: string[];
  qrFiles: string[];
  deleted: string[];
  closes: number;
  deps: Partial<BillingDeps>;
  erp: { status?: number };
  settings: Record<string, string>;
  logs: () => string;
}

const makeEnv = (over: { body?: string; fromMe?: boolean; settings?: Record<string, string>; erp?: { status?: number } } = {}): Env => {
  const { steps } = memorySteps();
  const sent: string[] = [];
  const media: any[] = [];
  const erpCalls: string[] = [];
  const qrFiles: string[] = [];
  const deleted: string[] = [];
  const sendFails = { text: 0, media: 0 };
  let closes = 0;
  const erp: { status?: number } = over.erp ?? {};
  const settings = over.settings ?? { asaas: TOKEN };

  const sender: BotSender = {
    sendText: async body => {
      if (sendFails.text > 0) {
        sendFails.text -= 1;
        throw new Error("ERR_SENDING_WAPP_MSG");
      }
      sent.push(body);
    },
    sendMedia: async m => {
      if (sendFails.media > 0) {
        sendFails.media -= 1;
        throw new Error("ERR_SENDING_WAPP_MSG (mídia)");
      }
      media.push(m);
    },
    startTyping: async () => undefined,
    stopTyping: async () => undefined
  };
  const ticket: any = { id: 9, companyId: 4, queueId: 2 };
  const ctx: BotContext = {
    companyId: 4,
    whatsapp: { id: 12 } as any,
    ticket,
    contact: { id: 5, name: "Ana", number: "5511999990000", isGroup: false },
    msg: { id: "M1", chatId: "5511999990000@c.us", fromMe: over.fromMe ?? false, body: over.body ?? "52998224725", mediaType: null, hasMedia: false, quotedId: null, pushName: "Ana", participant: null, isGroup: false, timestamp: 1, ack: 0, raw: {} } as any,
    sender,
    steps
  };

  const http: BillingHttp = {
    get: async (url, opts) => {
      erpCalls.push(url);
      if (erp.status) {
        throw Object.assign(new Error(`Request failed for ${TOKEN}`), { response: { status: erp.status }, config: { headers: { access_token: TOKEN } } });
      }
      if (url === `${BASE}/customers`) return { data: { data: [{ id: "cus_1", name: "Ana" }], totalCount: 1 } };
      if (url === `${BASE}/payments` && opts.params?.status === "OVERDUE") return { data: { data: [], totalCount: 0 } };
      if (url === `${BASE}/payments`) return { data: { data: [{ id: "pay_1", value: 99, description: "d", invoiceUrl: "u", dueDate: "2026-01-10", invoiceNumber: "1" }], totalCount: 1 } };
      if (url.endsWith("/pixQrCode")) return { data: { success: true, payload: "PIX-FAKE" } };
      if (url.endsWith("/identificationField")) return { data: { identificationField: "CODIGO-FAKE" } };
      throw new Error(`rota inesperada ${url}`);
    }
  };

  const deps: Partial<BillingDeps> = {
    http,
    budget: new Budget(1_000_000),
    readSetting: async (_companyId, key) => settings[key] ?? "",
    sleep: async () => undefined,
    sendDelayMs: 0,
    makeQr: async file => void qrFiles.push(file),
    deleteFile: file => void deleted.push(file),
    publicFolder: "/tmp/public",
    close: async () => {
      closes += 1;
    }
  };

  return {
    ctx,
    sent,
    media,
    sendFails,
    erpCalls,
    qrFiles,
    deleted,
    get closes() {
      return closes;
    },
    deps,
    erp,
    settings,
    logs: () => JSON.stringify((logger.warn as unknown as jest.Mock).mock.calls)
  } as Env;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("gatilho", () => {
  it("só as duas filas do legado", () => {
    expect(isBillingQueue("2ª Via de Boleto")).toBe(true);
    expect(isBillingQueue("2 Via de Boleto")).toBe(true);
    expect(isBillingQueue("Vendas")).toBe(false);
    expect(isBillingQueue(null)).toBe(false);
  });

  it("mensagem do atendente (fromMe) é ignorada: nenhuma consulta, nada enviado", async () => {
    const e = makeEnv({ fromMe: true });
    expect(await runBilling(e.ctx, e.deps)).toBe("skipped");
    expect(e.erpCalls).toEqual([]);
    expect(e.sent).toEqual([]);
  });

  it("MK-Auth incompleto (sem clientId) e sem Asaas: skipped, sem mensagem, billing_not_configured", async () => {
    const e = makeEnv({ settings: { ipmkauth: "https://mk.test" } });
    expect(await runBilling(e.ctx, e.deps)).toBe("skipped");
    expect(e.sent).toEqual([]);
    expect(e.logs()).toContain("billing_not_configured");
  });

  it("IXC configurado (ainda não portado): billing_provider_pending com ixc, skipped", async () => {
    const e = makeEnv({ settings: { ipixc: "https://ixc.test", tokenixc: "TEST-IXC" } });
    expect(await runBilling(e.ctx, e.deps)).toBe("skipped");
    expect(e.logs()).toContain("billing_provider_pending");
    expect(e.logs()).toContain("ixc");
  });

  it("sem nenhum provedor: skipped e log billing_not_configured", async () => {
    const e = makeEnv({ settings: {} });
    expect(await runBilling(e.ctx, e.deps)).toBe("skipped");
    expect(e.logs()).toContain("billing_not_configured");
  });

  it("mensagem que não é documento (ou com 2 caracteres): skipped, silencioso", async () => {
    const e = makeEnv({ body: "oi" });
    expect(await runBilling(e.ctx, e.deps)).toBe("skipped");
    const e2 = makeEnv({ body: "12" });
    expect(await runBilling(e2.ctx, e2.deps)).toBe("skipped");
    expect(e.sent).toEqual([]);
    expect(e2.sent).toEqual([]);
  });
});

describe("fluxo completo", () => {
  it("CPF válido: 'Aguarde', plano (texto, QR como imagem temporária apagada) e fechamento", async () => {
    const e = makeEnv();
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.sent[0]).toBe("Aguarde! Estamos consultando na base de dados!");
    expect(e.sent.some(t => t.includes("*Fatura:* 1"))).toBe(true);
    expect(e.sent).toContain("PIX-FAKE");
    expect(e.sent).toContain("CODIGO-FAKE");
    expect(e.qrFiles).toHaveLength(1);
    expect(e.media).toEqual([{ type: "image", path: e.qrFiles[0], mimetype: "image/png" }]);
    expect(e.deleted).toEqual(e.qrFiles);
    expect(e.closes).toBe(1);
  });

  it("CPF inválido: uma mensagem de inválido, sem consultar o ERP", async () => {
    const e = makeEnv({ body: "12345678901" });
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.sent).toEqual(["Este CPF/CNPJ não é válido!\n\nPor favor tente novamente!\nOu digite *#* para voltar ao *Menu Anterior*"]);
    expect(e.erpCalls).toEqual([]);
  });

  it("cliente não encontrado: só a mensagem, sem fechar", async () => {
    const e = makeEnv();
    e.deps.http = { get: async url => (url.endsWith("/customers") ? { data: { data: [], totalCount: 0 } } : { data: {} }) } as BillingHttp;
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.sent.slice(-1)[0]).toBe("Cadastro não localizado! *CPF/CNPJ* incorreto ou inválido. Tenta novamente!");
    expect(e.closes).toBe(0);
  });
});

describe("retry: consulta não se repete e envio segue do ponto", () => {
  it("falha no envio de um item: o retry não consulta o ERP de novo, não repete o 'Aguarde' e segue do item que falhou", async () => {
    const e = makeEnv();
    // as mensagens de texto: 1 'Aguarde' (ok), depois a 2ª mensagem do plano falha
    e.sendFails.text = 0;
    let textCount = 0;
    const real = e.ctx.sender.sendText;
    e.ctx.sender.sendText = async body => {
      textCount += 1;
      if (textCount === 3) throw new Error("ERR_SENDING_WAPP_MSG");
      return real(body);
    };
    await expect(runBilling(e.ctx, e.deps)).rejects.toThrow("ERR_SENDING_WAPP_MSG");
    const erpAfterFirst = e.erpCalls.length;
    const sentAfterFirst = e.sent.length;

    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.erpCalls.length).toBe(erpAfterFirst); // nenhuma consulta nova
    expect(e.sent.filter(t => t.startsWith("Aguarde")).length).toBe(1);
    expect(e.sent.length).toBeGreaterThan(sentAfterFirst);
    expect(e.closes).toBe(1);
  });

  it("falha no envio do QR: o temporário é apagado e o retry gera de novo", async () => {
    const e = makeEnv();
    e.sendFails.media = 1;
    await expect(runBilling(e.ctx, e.deps)).rejects.toThrow("mídia");
    expect(e.deleted).toHaveLength(1);
    expect(e.deleted[0]).toBe(e.qrFiles[0]);
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.qrFiles).toHaveLength(2);
    expect(e.media).toHaveLength(1);
    expect(e.closes).toBe(1);
  });

  it("erro transitório do ERP (503): propaga para o retry, sem mensagem de erro, e a consulta refaz no retry", async () => {
    const e = makeEnv({ erp: { status: 503 } });
    await expect(runBilling(e.ctx, e.deps)).rejects.toThrow();
    expect(e.sent).toEqual(["Aguarde! Estamos consultando na base de dados!"]);
    e.erp.status = undefined;
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.sent.filter(t => t.startsWith("Aguarde")).length).toBe(1);
    expect(e.closes).toBe(1);
  });

  it("erro transitório é etapa de bot (limite de tentativas menor)", async () => {
    const e = makeEnv({ erp: { status: 503 } });
    const err = await runBilling(e.ctx, e.deps).catch(x => x);
    expect(isBotStageError(err)).toBe(true);
  });
});

describe("erro sanitizado", () => {
  it("erro do ERP não leva o token para o log nem para a mensagem", async () => {
    const e = makeEnv({ erp: { status: 400 } });
    expect(await runBilling(e.ctx, e.deps)).toBe("handled");
    expect(e.sent.slice(-1)[0]).toContain("Opss");
    expect(e.logs()).toContain("billing_failed");
    expect(e.logs()).not.toContain(TOKEN);
    expect(JSON.stringify(e.sent)).not.toContain(TOKEN);
    expect(e.closes).toBe(0);
  });

  it("erro transitório: o log também não leva o token", async () => {
    const e = makeEnv({ erp: { status: 503 } });
    await expect(runBilling(e.ctx, e.deps)).rejects.toThrow();
    expect(e.logs()).not.toContain(TOKEN);
  });
});
