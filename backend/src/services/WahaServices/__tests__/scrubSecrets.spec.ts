import { scrubSentryEvent, secretValues, SECRET_ENV_KEYS } from "../safeError";

describe("lista de segredos: senhas do banco, Redis e provedores, mínimo de 6 caracteres", () => {
  it("pega cada variável do .env (quando preenchida) e a senha do REDIS_URI", () => {
    const env = {
      DB_PASS: "pg-senha-teste-1",
      REDIS_PASSWORD: "redis-senha-teste-2",
      REDIS_URI: "redis://:redis-uri-senha-3@redis:6379",
      MAIL_PASS: "mail-senha-teste-4",
      GERENCIANET_CLIENT_SECRET: "gn-secret-teste-5",
      GERENCIANET_PIX_KEY: "pix-chave-teste-6",
      WAHA_API_KEY: "waha-key-teste-7",
      ENV_TOKEN: "env-token-teste-8"
    } as NodeJS.ProcessEnv;
    const values = secretValues(env);
    for (const v of ["pg-senha-teste-1", "redis-senha-teste-2", "redis-uri-senha-3", "mail-senha-teste-4", "gn-secret-teste-5", "pix-chave-teste-6", "waha-key-teste-7", "env-token-teste-8"]) {
      expect(values).toContain(v);
    }
    expect(SECRET_ENV_KEYS).toEqual(expect.arrayContaining(["DB_PASS", "REDIS_PASSWORD", "MAIL_PASS", "GERENCIANET_CLIENT_SECRET"]));
  });

  it("valor com menos de 6 caracteres não entra (evita trocar trechos comuns)", () => {
    expect(secretValues({ DB_PASS: "abc", REDIS_URI: "redis://:xy@h:1" } as NodeJS.ProcessEnv)).toEqual([]);
  });

  it("REDIS_URI sem senha não gera valor", () => {
    expect(secretValues({ REDIS_URI: "redis://redis:6379" } as NodeJS.ProcessEnv)).toEqual([]);
  });
});

describe("beforeSend: request.data e request.cookies saem; senhas do banco e do Redis são redigidas", () => {
  const DB = "pg-senha-beforesend-9";
  const RED = "redis-senha-beforesend-8";

  it("remove request.data (corpo) e request.cookies, mantém a URL", () => {
    const event: any = {
      request: {
        url: "http://backend/api/x",
        method: "POST",
        data: { password: "corpo-com-senha-123", email: "a@b.c" },
        cookies: { sid: "cookie-secreto-123" },
        headers: { "X-Api-Key": "k-123456" }
      }
    };
    const out: any = scrubSentryEvent(event, [DB, RED]);
    expect(out.request).toEqual({ url: "http://backend/api/x", method: "POST" });
    const json = JSON.stringify(out);
    expect(json).not.toContain("corpo-com-senha-123");
    expect(json).not.toContain("cookie-secreto-123");
  });

  it("redige a senha do banco e do Redis em qualquer texto do evento", () => {
    const event: any = {
      message: `falha ao conectar com senha ${DB}`,
      breadcrumbs: [{ message: `redis ${RED}` }],
      exception: { values: [{ value: `pg ${DB} e redis ${RED}` }] }
    };
    const json = JSON.stringify(scrubSentryEvent(event, [DB, RED]));
    expect(json).not.toContain(DB);
    expect(json).not.toContain(RED);
    expect(json).toContain("[redacted]");
  });

  it("controle: sem a redação, o texto vaza a senha", () => {
    expect(JSON.stringify({ message: `senha ${DB}` })).toContain(DB);
  });
});
