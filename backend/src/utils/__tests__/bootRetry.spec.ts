import { bootWithRetry, BootDeps, BOOT_RETRY_DELAYS_MS } from "../bootRetry";

const API_KEY_TEST = "TEST-KEY-nao-vazar-boot-4410";

const deps = () => {
  const sleep = jest.fn(async (_ms: number) => undefined);
  const log = jest.fn();
  const exit = jest.fn();
  return { sleep, log, exit, all: { sleep, log, exit } as BootDeps };
};

const pgDown = () => Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" });

describe("bootWithRetry: falha de infraestrutura no boot", () => {
  it("esgotamento: 1 tentativa + 5 esperas (2/4/8/16/32 s), fatal e exit(1) uma vez", async () => {
    const d = deps();
    const work = jest.fn(async () => { throw pgDown(); });
    const out = await bootWithRetry("listar empresas", work, d.all);

    expect(out).toBeUndefined();
    expect(work).toHaveBeenCalledTimes(6);
    expect(d.sleep.mock.calls.map(c => c[0])).toEqual([2000, 4000, 8000, 16000, 32000]);
    expect(BOOT_RETRY_DELAYS_MS).toEqual([2000, 4000, 8000, 16000, 32000]);
    expect(d.exit).toHaveBeenCalledTimes(1);
    expect(d.exit).toHaveBeenCalledWith(1);
    const fatal = d.log.mock.calls.filter(c => c[0] === "fatal");
    expect(fatal).toHaveLength(1);
    expect(fatal[0][1]).toMatchObject({ event: "boot_failed", step: "listar empresas", attempts: 6, code: "ECONNREFUSED" });
  });

  it("sucesso depois de falhas: devolve o valor, sem exit e sem fatal", async () => {
    const d = deps();
    const work = jest
      .fn()
      .mockRejectedValueOnce(pgDown())
      .mockRejectedValueOnce(pgDown())
      .mockResolvedValueOnce(["empresa-1"]);
    const out = await bootWithRetry("listar empresas", work, d.all);

    expect(out).toEqual(["empresa-1"]);
    expect(work).toHaveBeenCalledTimes(3);
    expect(d.sleep.mock.calls.map(c => c[0])).toEqual([2000, 4000]);
    expect(d.exit).not.toHaveBeenCalled();
    expect(d.log.mock.calls.some(c => c[0] === "fatal")).toBe(false);
    expect(d.log.mock.calls.filter(c => c[0] === "warn")).toHaveLength(2);
  });

  it("sucesso na 1ª tentativa: nenhuma espera", async () => {
    const d = deps();
    await expect(bootWithRetry("iniciar filas", async () => "ok", d.all)).resolves.toBe("ok");
    expect(d.sleep).not.toHaveBeenCalled();
    expect(d.exit).not.toHaveBeenCalled();
  });

  it("o log de falha não contém a chave do erro (resumo sanitizado)", async () => {
    const d = deps();
    const leaky = Object.assign(new Error("falha"), { config: { headers: { "X-Api-Key": API_KEY_TEST } } });
    await bootWithRetry("sessões", async () => { throw leaky; }, { ...d.all, sleep: async () => undefined });
    expect(JSON.stringify(d.log.mock.calls)).not.toContain(API_KEY_TEST);
  });
});
