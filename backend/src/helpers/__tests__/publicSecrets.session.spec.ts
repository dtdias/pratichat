import { scrubSocketPayload, toPublicQueueIntegration, toPublicWhatsapp } from "../publicSecrets";

const model = (data: Record<string, any>) => {
  const instance: Record<string, any> = { ...data };
  Object.defineProperty(instance, "toJSON", { value: () => ({ ...data }), enumerable: false });
  return instance;
};

const TOKEN = "TEST-WPP-TOKEN-nao-vazar-s1";
const SESSION = JSON.stringify({ creds: { noiseKey: "TEST-BAILEYS-CREDS-nao-vazar-s2" } });
const KEY = "TEST-OPENAI-nao-vazar-s3";
const VOICE = "TEST-VOICE-nao-vazar-s4";
const N8N = "https://n8n.exemplo.test/webhook/abc?token=TEST-N8N-nao-vazar-s5";

describe("toPublicWhatsapp: session (credencial Baileys) sempre mascarado", () => {
  it("token e session saem vazios, com configured; qrcode segue (tela de QR)", () => {
    const out = toPublicWhatsapp(model({ id: 1, provider: "stable", token: TOKEN, session: SESSION, qrcode: "QR-PAREAMENTO" }))!;
    expect(out).toMatchObject({ token: "", tokenConfigured: true, session: "", sessionConfigured: true, qrcode: "QR-PAREAMENTO" });
    const text = JSON.stringify(out);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("TEST-BAILEYS-CREDS-nao-vazar-s2");
  });

  it("session vazia: configured false", () => {
    expect(toPublicWhatsapp(model({ id: 2, session: "" }))).toMatchObject({ session: "", sessionConfigured: false });
  });
});

describe("toPublicQueueIntegration: urlN8N por perfil", () => {
  it("padrão (não admin): urlN8N vazia + urlN8NConfigured; token não aparece", () => {
    const out = toPublicQueueIntegration(model({ id: 3, type: "n8n", urlN8N: N8N }))!;
    expect(out).toMatchObject({ urlN8N: "", urlN8NConfigured: true });
    expect(JSON.stringify(out)).not.toContain("TEST-N8N-nao-vazar-s5");
  });

  it("reveal true (admin): URL completa para editar", () => {
    const out = toPublicQueueIntegration(model({ id: 3, type: "n8n", urlN8N: N8N }), { reveal: true })!;
    expect(out.urlN8N).toBe(N8N);
    expect(out.urlN8NConfigured).toBe(true);
  });

  it("URL vazia: configured false", () => {
    expect(toPublicQueueIntegration(model({ id: 4, urlN8N: "" }))).toMatchObject({ urlN8N: "", urlN8NConfigured: false });
  });
});

describe("scrubSocketPayload: última barreira dos emits", () => {
  it("mascara prompt aninhado (apiKey/voiceKey), integração (urlN8N) e conexão (token/session)", () => {
    const payload = {
      action: "update",
      session: model({ id: 1, provider: "stable", token: TOKEN, session: SESSION, qrcode: "QR" }),
      ticket: model({
        id: 9,
        queue: model({
          prompt: model({ id: 2, apiKey: KEY, voiceKey: VOICE }),
          queueIntegrations: [model({ id: 4, urlN8N: N8N })]
        })
      })
    };
    const out = scrubSocketPayload(payload);
    const text = JSON.stringify(out);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("TEST-BAILEYS-CREDS-nao-vazar-s2");
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(VOICE);
    expect(text).not.toContain("TEST-N8N-nao-vazar-s5");
    expect(out.ticket.queue.prompt).toMatchObject({ apiKey: "", apiKeyConfigured: true });
    expect(out.session.qrcode).toBe("QR");
  });

  it("não mexe em JWT/campos alheios (ex.: evento de login com token do próprio usuário)", () => {
    const out = scrubSocketPayload({ token: "eyJhbGciOi.jwt.signature", serializedUser: { id: 1, name: "x" } });
    expect(out).toEqual({ token: "eyJhbGciOi.jwt.signature", serializedUser: { id: 1, name: "x" } });
  });

  it("preserva Date, primitivos e nulos", () => {
    const d = new Date("2026-12-21T00:00:00Z");
    expect(scrubSocketPayload({ at: d, n: null, s: "x", k: 1 })).toEqual({ at: d, n: null, s: "x", k: 1 });
    expect(scrubSocketPayload("texto")).toBe("texto");
  });

  it("não altera o objeto original (cópia)", () => {
    const original = { prompt: { apiKey: KEY } };
    scrubSocketPayload(original);
    expect(original.prompt.apiKey).toBe(KEY);
  });
});
