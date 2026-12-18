jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));

const mockInstances: any[] = [];
const mockAddBehavior: { mode: "ok" | "hang" | "reject" } = { mode: "ok" };

jest.mock("bull", () => {
  class FakeQueue {
    name: string;
    opts: any;
    add: jest.Mock;
    process: jest.Mock;
    client: { lpush: jest.Mock; ltrim: jest.Mock; lrange: jest.Mock };
    constructor(name: string, _connection: string, opts: any) {
      this.name = name;
      this.opts = opts;
      this.add = jest.fn(() => {
        if (mockAddBehavior.mode === "hang") return new Promise(() => undefined);
        if (mockAddBehavior.mode === "reject") return Promise.reject(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }));
        return Promise.resolve({});
      });
      this.process = jest.fn();
      this.client = { lpush: jest.fn(async () => 1), ltrim: jest.fn(async () => "OK"), lrange: jest.fn(async () => []) };
      mockInstances.push(this);
    }
  }
  return { __esModule: true, default: FakeQueue, Queue: FakeQueue };
});

import {
  enqueueWahaInbound,
  InboundEnqueueError,
  lockDurationMs,
  maxStalledCount,
  INBOUND_FAILED_KEY,
  listInboundFailures,
  recordInboundFailure,
  shardForChat,
  startWahaInboundWorkers,
  WAHA_INBOUND_SHARDS,
  wahaInboundJobId
} from "../wahaInboundQueue";

beforeEach(() => {
  mockAddBehavior.mode = "ok";
  process.env.WAHA_INBOUND_ENQUEUE_TIMEOUT_MS = "50";
});

describe("ordem por chat: shard por hash", () => {
  it("o mesmo chat sempre cai no mesmo shard, dentro do intervalo", () => {
    const chat = "5511999990000@c.us";
    expect(shardForChat(chat)).toBe(shardForChat(chat));
    expect(shardForChat(chat)).toBeGreaterThanOrEqual(0);
    expect(shardForChat(chat)).toBeLessThan(WAHA_INBOUND_SHARDS);
  });

  it("chats diferentes se espalham entre os shards", () => {
    const used = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      used.add(shardForChat(`55119${String(i).padStart(7, "0")}@c.us`));
    }
    expect(used.size).toBeGreaterThan(WAHA_INBOUND_SHARDS / 2);
  });
});

describe("enqueueWahaInbound: dedup por jobId, roteamento e timeout", () => {
  it("envia para o shard do chat com jobId = conexão-kind-evento", async () => {
    const chat = "5511999990000@c.us";
    const job = { whatsappId: 12, kind: "message" as const, payload: { id: "M1" } };

    const result = await enqueueWahaInbound(chat, "EV-1", job);

    const shard = shardForChat(chat);
    expect(result).toEqual({ jobId: "12-message-EV-1", shard });
    expect(mockInstances[shard].add).toHaveBeenCalledWith(job, { jobId: "12-message-EV-1" });
  });

  it("mesmo evento duas vezes usa o mesmo jobId (o Bull ignora o segundo add)", async () => {
    const job = { whatsappId: 12, kind: "message" as const, payload: {} };
    const a = await enqueueWahaInbound("5511999990000@c.us", "EV-DUP", job);
    const b = await enqueueWahaInbound("5511999990000@c.us", "EV-DUP", job);
    expect(a.jobId).toBe(b.jobId);
  });

  it("add pendurado (Redis parado): rejeita com InboundEnqueueError após o timeout", async () => {
    mockAddBehavior.mode = "hang";
    const started = Date.now();
    await expect(
      enqueueWahaInbound("5511999990000@c.us", "EV-HANG", { whatsappId: 1, kind: "message", payload: {} })
    ).rejects.toBeInstanceOf(InboundEnqueueError);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("add que falha: rejeita com InboundEnqueueError contendo só o código do erro", async () => {
    mockAddBehavior.mode = "reject";
    await expect(
      enqueueWahaInbound("5511999990000@c.us", "EV-REJ", { whatsappId: 1, kind: "message", payload: {} })
    ).rejects.toThrow("falha ao enfileirar: ECONNREFUSED");
  });

  it("jobId é sanitizado (sem caracteres fora de [a-zA-Z0-9_-])", () => {
    expect(wahaInboundJobId(3, "edited", "a:b/c")).toBe("3-edited-a_b_c");
  });

  it("filas sem retry do Bull (attempts=1): o retry é em linha no processador", () => {
    const first = mockInstances[0];
    expect(first.name).toBe("WahaInbound0");
    expect(first.opts.defaultJobOptions.attempts).toBe(1);
  });

  it("lock de 120 s e maxStalledCount 1 por padrão (configuráveis por env)", () => {
    const first = mockInstances[0];
    expect(first.opts.settings).toEqual({ lockDuration: 120000, maxStalledCount: 1 });
    expect(lockDurationMs()).toBe(120000);
    process.env.WAHA_INBOUND_LOCK_MS = "45000";
    process.env.WAHA_INBOUND_MAX_STALLED = "3";
    expect(lockDurationMs()).toBe(45000);
    expect(maxStalledCount()).toBe(3);
    delete process.env.WAHA_INBOUND_LOCK_MS;
    delete process.env.WAHA_INBOUND_MAX_STALLED;
  });
});

describe("workers e registro de falhas", () => {
  it("liga process(1, ...) em todos os shards e repassa o data ao processador", async () => {
    const processor = jest.fn(async () => ({ status: "processed" }));
    startWahaInboundWorkers(processor);
    await enqueueWahaInbound("5511999990000@c.us", "EV-W", { whatsappId: 1, kind: "call", payload: {} });

    mockInstances.forEach(queue => {
      expect(queue.process).toHaveBeenCalledWith(1, expect.any(Function));
    });
    const handler = mockInstances[0].process.mock.calls[0][1];
    const data = { whatsappId: 1, kind: "call", payload: { x: 1 } };
    await handler({ data });
    expect(processor).toHaveBeenCalledWith(data);
  });

  it("falha definitiva vai para a lista waha:inbound:failed (LPUSH + LTRIM)", async () => {
    await recordInboundFailure({ kind: "message", messageId: "M9", chatId: "5511@c.us", error: "boom" });
    const client = mockInstances[0].client;
    expect(client.lpush).toHaveBeenCalledWith(INBOUND_FAILED_KEY, expect.stringContaining('"messageId":"M9"'));
    expect(client.ltrim).toHaveBeenCalledWith(INBOUND_FAILED_KEY, 0, 999);
  });

  it("listInboundFailures devolve as entradas em JSON", async () => {
    mockInstances[0].client.lrange.mockResolvedValueOnce([JSON.stringify({ messageId: "M9" })]);
    await expect(listInboundFailures(5)).resolves.toEqual([{ messageId: "M9" }]);
  });
});
