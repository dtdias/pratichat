import { errorLogFields, redactText, sanitizeError, scrubSentryEvent, secretValues, toSentryError } from "../safeError";

const API_KEY_TEST = "TEST-KEY-nao-vazar-hard-6604";
const SECRET_TEST = "TEST-SECRET-nao-vazar-hard-6605";

const axiosError = () =>
  Object.assign(new Error("Request failed with status code 401"), {
    code: "ERR_BAD_REQUEST",
    response: { status: 401, data: { error: "x" } },
    config: { headers: { "X-Api-Key": API_KEY_TEST }, url: "http://waha/api/sendText" }
  });

describe("toSentryError: Error novo só com o resumo sanitizado", () => {
  it("é Error, mantém name/code/status e não carrega config nem headers", () => {
    const out = toSentryError(axiosError());
    expect(out).toBeInstanceOf(Error);
    expect(out.name).toBe("Error");
    expect((out as any).code).toBe("ERR_BAD_REQUEST");
    expect((out as any).status).toBe(401);
    expect(out).not.toHaveProperty("config");
    expect(JSON.stringify(out)).not.toContain(API_KEY_TEST);
    expect(out.message).not.toContain(API_KEY_TEST);
    expect(out.stack || "").not.toContain(API_KEY_TEST);
  });

  it("aceita valor que não é Error sem lançar", () => {
    expect(toSentryError("texto").message).toBe("texto");
    expect(toSentryError(undefined).message).toBeTruthy();
  });
});

describe("redação de segredos conhecidos (por valor)", () => {
  it("redactText troca o valor do segredo por [redacted]", () => {
    expect(redactText(`chave=${SECRET_TEST}!`, [SECRET_TEST])).toBe("chave=[redacted]!");
  });

  it("sanitizeError e errorLogFields não ecoam o segredo do ambiente", () => {
    process.env.WAHA_API_KEY = API_KEY_TEST;
    try {
      expect(secretValues()).toContain(API_KEY_TEST);
      expect(JSON.stringify(sanitizeError(axiosError()))).not.toContain(API_KEY_TEST);
      expect(JSON.stringify(errorLogFields(axiosError()))).not.toContain(API_KEY_TEST);
    } finally {
      delete process.env.WAHA_API_KEY;
    }
  });
});

describe("beforeSend (scrubSentryEvent): evento simulado com a chave não sai com ela", () => {
  const event = () => ({
    message: `erro ao chamar waha com chave ${API_KEY_TEST}`,
    request: {
      url: "http://backend/api/x",
      method: "POST",
      headers: { "X-Api-Key": API_KEY_TEST, authorization: `Bearer ${SECRET_TEST}`, cookie: "sid=1" }
    },
    extra: {
      err: { name: "Error", config: { headers: { "X-Api-Key": API_KEY_TEST } }, message: "falha" }
    },
    contexts: {
      axios: { config: { headers: { "X-Api-Key": API_KEY_TEST } } }
    },
    breadcrumbs: [{ category: "http", data: { url: "http://waha", headers: { "x-api-key": API_KEY_TEST } } }],
    exception: {
      values: [{ type: "Error", value: `Request failed (${SECRET_TEST})`, stacktrace: { frames: [] } }]
    }
  });

  it("remove headers, config e cookies e redige segredos de qualquer valor de texto", () => {
    const out = scrubSentryEvent(event() as any, [API_KEY_TEST, SECRET_TEST]);
    const json = JSON.stringify(out);
    expect(json).not.toContain(API_KEY_TEST);
    expect(json).not.toContain(SECRET_TEST);
    expect(json).not.toContain("X-Api-Key");
    expect(json).not.toContain("x-api-key");
    expect(json).not.toContain("authorization");
    expect(json).not.toContain("cookie");
    expect(json).not.toContain("\"config\"");
    expect(json).not.toContain("\"headers\"");
    // o que serve para diagnóstico continua
    expect(json).toContain("http://backend/api/x");
    expect(json).toContain("falha");
  });

  it("não altera o evento original (função pura)", () => {
    const original = event();
    scrubSentryEvent(original as any, [API_KEY_TEST, SECRET_TEST]);
    expect(JSON.stringify(original)).toContain(API_KEY_TEST);
  });

  it("controle: sem o beforeSend, o evento bruto contém a chave", () => {
    expect(JSON.stringify(event())).toContain(API_KEY_TEST);
  });
});
