import {
  mergeUrlSecrets,
  redactUrlSecrets,
  toPublicPrompt,
  toPublicQueueIntegration,
  toPublicTicket,
  toPublicWhatsapp,
  URL_SECRET_HOST_CHANGED,
  URL_SECRET_REQUIRED
} from "../publicSecrets";

// instância "fake" com toJSON NÃO enumerável (como o prototype do Sequelize: não sai em spread)
const model = (data: Record<string, any>) => {
  const instance: Record<string, any> = { ...data };
  Object.defineProperty(instance, "toJSON", { value: () => ({ ...data }), enumerable: false });
  return instance;
};

const KEY = "TEST-OPENAI-nao-vazar-a1";
const VOICE = "TEST-VOICE-nao-vazar-b2";
const TOKEN = "TEST-WPP-TOKEN-nao-vazar-c3";
const N8N = "https://n8n.exemplo.test/webhook/abc?token=TEST-N8N-nao-vazar-d4&x=1";

/** erro do AppError: o código fica em message; statusCode em statusCode */
const mergeError = (fn: () => unknown) => {
  try {
    fn();
  } catch (e: any) {
    return { message: e.message, statusCode: e.statusCode };
  }
  return null;
};

describe("toPublicPrompt", () => {
  it("zera apiKey e voiceKey e informa configured", () => {
    const out = toPublicPrompt(model({ id: 1, name: "bot", apiKey: KEY, voiceKey: VOICE, voiceRegion: "brazilsouth" }))!;
    expect(out).toMatchObject({ id: 1, name: "bot", apiKey: "", apiKeyConfigured: true, voiceKey: "", voiceKeyConfigured: true, voiceRegion: "brazilsouth" });
    expect(JSON.stringify(out)).not.toContain(KEY);
    expect(JSON.stringify(out)).not.toContain(VOICE);
  });

  it("voiceKey vazia: configured false; não quebra com null", () => {
    expect(toPublicPrompt(model({ id: 2, apiKey: KEY, voiceKey: null }))).toMatchObject({ voiceKey: "", voiceKeyConfigured: false });
    expect(toPublicPrompt(null)).toBeNull();
  });

  it("aceita objeto simples (sem toJSON)", () => {
    expect(toPublicPrompt({ id: 3, apiKey: KEY })).toMatchObject({ apiKey: "", apiKeyConfigured: true });
  });
});

describe("redactUrlSecrets", () => {
  it("mascara só parâmetros sensíveis; caminho e demais parâmetros seguem", () => {
    const out = redactUrlSecrets(N8N) as string;
    expect(out).toContain("token=***");
    expect(out).toContain("x=1");
    expect(out).toContain("/webhook/abc");
    expect(out).not.toContain("TEST-N8N-nao-vazar");
  });

  it("mascara usuário:senha da URL", () => {
    const out = redactUrlSecrets("https://user:TEST-PASS-nao-vazar@host.test/x") as string;
    expect(out).not.toContain("TEST-PASS-nao-vazar");
  });

  it("URL sem segredo e valores vazios/nulos ficam como estão", () => {
    expect(redactUrlSecrets("https://typebot.exemplo.test/api")).toBe("https://typebot.exemplo.test/api");
    expect(redactUrlSecrets("")).toBe("");
    expect(redactUrlSecrets(null)).toBeNull();
  });

  it("URL que não parseia: mascara o par sensível por regex", () => {
    const out = redactUrlSecrets("n8n.exemplo.test/hook?apikey=TEST-ZZ-nao-vazar&a=1") as string;
    expect(out).toContain("apikey=***");
    expect(out).not.toContain("TEST-ZZ-nao-vazar");
  });

  it("caminho NÃO é redigido (limite documentado)", () => {
    const out = redactUrlSecrets("https://n8n.exemplo.test/webhook/segredo-no-caminho") as string;
    expect(out).toContain("/webhook/segredo-no-caminho");
  });
});

describe("mergeUrlSecrets: mesmo endereço restaura o segredo", () => {
  it("caso legítimo: mesmo host e caminho, troca parâmetro comum; token volta ao guardado", () => {
    const masked = redactUrlSecrets(N8N) as string;
    const edited = masked.replace("x=1", "x=2");
    const merged = mergeUrlSecrets(edited, N8N) as string;
    expect(merged).toContain("token=TEST-N8N-nao-vazar-d4");
    expect(merged).toContain("x=2");
  });

  it("URL mascarada sem mudança volta idêntica ao guardado", () => {
    const merged = mergeUrlSecrets(redactUrlSecrets(N8N), N8N) as string;
    expect(new URL(merged).searchParams.get("token")).toBe("TEST-N8N-nao-vazar-d4");
  });

  it("usuário:senha mascarados voltam ao guardado (mesmo endereço)", () => {
    const stored = "https://user:TEST-PASS-nao-vazar@host.test/x?a=1";
    const merged = mergeUrlSecrets(redactUrlSecrets(stored), stored) as string;
    expect(new URL(merged).password).toBe("TEST-PASS-nao-vazar");
    expect(new URL(merged).username).toBe("user");
  });

  it("segredo explícito (sem ***) é gravado mesmo com host diferente: admin digitou o token de novo", () => {
    expect(mergeUrlSecrets("https://outro.test/x?token=NOVO", N8N)).toBe("https://outro.test/x?token=NOVO");
  });

  it("URL sem segredo é gravada como veio", () => {
    expect(mergeUrlSecrets("https://a.test/x", null)).toBe("https://a.test/x");
    expect(mergeUrlSecrets("", N8N)).toBe("");
  });
});

describe("mergeUrlSecrets: endereço diferente com *** é recusado (400), nunca vaza o token", () => {
  const masked = () => redactUrlSecrets(N8N) as string;

  it("host diferente", () => {
    const err = mergeError(() => mergeUrlSecrets(masked().replace("n8n.exemplo.test", "atacante.test"), N8N));
    expect(err).toEqual({ message: URL_SECRET_HOST_CHANGED, statusCode: 400 });
  });

  it("caminho diferente", () => {
    const err = mergeError(() => mergeUrlSecrets(masked().replace("/webhook/abc", "/webhook/novo"), N8N));
    expect(err).toEqual({ message: URL_SECRET_HOST_CHANGED, statusCode: 400 });
  });

  it("porta diferente", () => {
    const err = mergeError(() => mergeUrlSecrets(masked().replace("https://n8n.exemplo.test", "https://n8n.exemplo.test:8443"), N8N));
    expect(err).toEqual({ message: URL_SECRET_HOST_CHANGED, statusCode: 400 });
  });

  it("esquema diferente (http x https) conta como outro endereço", () => {
    const err = mergeError(() => mergeUrlSecrets(masked().replace("https://", "http://"), N8N));
    expect(err).toEqual({ message: URL_SECRET_HOST_CHANGED, statusCode: 400 });
  });

  it("user:senha com *** para endereço diferente: recusa", () => {
    const stored = "https://user:TEST-PASS-nao-vazar@host.test/x";
    const err = mergeError(() => mergeUrlSecrets("https://user:***@host-novo.test/x", stored));
    expect(err).toEqual({ message: URL_SECRET_HOST_CHANGED, statusCode: 400 });
  });

  it("*** em parâmetro que não existe no guardado: recusa, não grava ***", () => {
    const err = mergeError(() => mergeUrlSecrets("https://n8n.exemplo.test/webhook/abc?outro=***", N8N));
    expect(err).toEqual({ message: URL_SECRET_REQUIRED, statusCode: 400 });
  });

  it("*** sem URL guardada (criação): recusa", () => {
    expect(mergeError(() => mergeUrlSecrets(masked(), null))).toEqual({ message: URL_SECRET_REQUIRED, statusCode: 400 });
  });

  it("*** no caminho ou host é sempre recusado", () => {
    expect(mergeError(() => mergeUrlSecrets("https://n8n.exemplo.test/webhook/***", N8N))).toEqual({ message: URL_SECRET_REQUIRED, statusCode: 400 });
  });

  it("URL que não parseia com *** : recusa", () => {
    expect(mergeError(() => mergeUrlSecrets("n8n.exemplo.test/***", N8N))).toEqual({ message: URL_SECRET_REQUIRED, statusCode: 400 });
  });

  it("guardado não parseável com *** : recusa (não restaura nada)", () => {
    expect(mergeError(() => mergeUrlSecrets(masked(), "não-é-url"))).toEqual({ message: URL_SECRET_REQUIRED, statusCode: 400 });
  });
});

describe("toPublicQueueIntegration", () => {
  it("redige urlN8N e mantém o resto", () => {
    const out = toPublicQueueIntegration(model({ id: 9, type: "n8n", urlN8N: N8N }))!;
    expect(out).toMatchObject({ id: 9, type: "n8n", urlN8N: "", urlN8NConfigured: true });
    expect(JSON.stringify(out)).not.toContain("TEST-N8N-nao-vazar");
  });
});

describe("toPublicWhatsapp", () => {
  it("zera token e mascara prompt aninhado (show)", () => {
    const out = toPublicWhatsapp(model({ id: 5, token: TOKEN, prompt: model({ id: 2, apiKey: KEY, voiceKey: VOICE }) }))!;
    expect(out).toMatchObject({ id: 5, token: "", tokenConfigured: true, prompt: { apiKey: "", apiKeyConfigured: true, voiceKey: "" } });
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(JSON.stringify(out)).not.toContain(KEY);
    expect(JSON.stringify(out)).not.toContain(VOICE);
  });

  it("sem token: configured false", () => {
    expect(toPublicWhatsapp(model({ id: 6, token: "" }))).toMatchObject({ token: "", tokenConfigured: false });
  });
});

describe("toPublicTicket", () => {
  it("mascara prompt e integrações da fila do ticket (tickets, mensagens e socket)", () => {
    const ticket = model({
      id: 7,
      status: "open",
      queue: model({
        id: 1,
        prompt: model({ id: 3, apiKey: KEY, voiceKey: VOICE }),
        queueIntegrations: [model({ id: 4, type: "n8n", urlN8N: N8N })]
      })
    });
    const out = toPublicTicket(ticket)!;
    expect(out.status).toBe("open");
    expect(out.queue.prompt).toMatchObject({ apiKey: "", apiKeyConfigured: true });
    expect(out.queue.queueIntegrations[0]).toMatchObject({ urlN8N: "", urlN8NConfigured: true });
    const text = JSON.stringify(out);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(VOICE);
    expect(text).not.toContain("TEST-N8N-nao-vazar");
  });

  it("ticket sem fila passa intacto", () => {
    expect(toPublicTicket(model({ id: 8 }))).toEqual({ id: 8 });
  });
});
