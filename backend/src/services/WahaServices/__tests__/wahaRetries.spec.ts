import { buildWahaSessionConfig, isWahaConfigInSync, mergeWahaSessionConfig, WAHA_WEBHOOK_RETRIES } from "../WahaUtils";

const wa = { id: 3, companyId: 1 };
const env = { WAHA_WEBHOOK_URL: "http://backend:8081/webhooks/waha", WAHA_WEBHOOK_SECRET: "segredo-retry-test" } as NodeJS.ProcessEnv;

describe("retries do webhook (contrato verificado na gows-2026.11.1)", () => {
  it("a config desejada leva policy exponential, delaySeconds 2 e attempts 10", () => {
    const config: any = buildWahaSessionConfig(wa, env);
    expect(config.webhooks[0].retries).toEqual({ policy: "exponential", delaySeconds: 2, attempts: 10 });
    expect(WAHA_WEBHOOK_RETRIES).toEqual({ policy: "exponential", delaySeconds: 2, attempts: 10 });
  });

  it("janela de reentrega: 2 × (2^10 − 1) s ≈ 34 min (sem jitter)", () => {
    const { delaySeconds, attempts } = WAHA_WEBHOOK_RETRIES;
    const total = Array.from({ length: attempts }, (_, k) => 2 ** k * delaySeconds).reduce((a, b) => a + b, 0);
    expect(total).toBe(2046);
  });

  it("sessão criada antes (sem retries) está fora de sincronia: uma atualização", () => {
    const old: any = { webhooks: [{ url: env.WAHA_WEBHOOK_URL, events: ["session.status", "message.any", "message.ack", "message.edited", "message.revoked", "message.reaction"], customHeaders: [{ name: "X-WAHA-Webhook-Secret", value: "segredo-retry-test" }] }] };
    expect(isWahaConfigInSync(old, buildWahaSessionConfig(wa, env))).toBe(false);
  });

  it("retries com attempts diferente ou policy diferente: fora de sincronia", () => {
    const desired: any = buildWahaSessionConfig(wa, env);
    const withOtherAttempts: any = JSON.parse(JSON.stringify(desired));
    withOtherAttempts.webhooks[0].retries.attempts = 15;
    expect(isWahaConfigInSync(withOtherAttempts, desired)).toBe(false);

    const withConstant: any = JSON.parse(JSON.stringify(desired));
    withConstant.webhooks[0].retries.policy = "constant";
    expect(isWahaConfigInSync(withConstant, desired)).toBe(false);
  });

  it("retries iguais (GET do WAHA com campos extras) está em sincronia: sem reinício", () => {
    const desired: any = buildWahaSessionConfig(wa, env);
    const fromWaha: any = JSON.parse(JSON.stringify(desired));
    fromWaha.webhooks[0].hmac = null;
    fromWaha.webhooks[0].retries = { policy: "exponential", delaySeconds: 2, attempts: 10, extra: true };
    expect(isWahaConfigInSync(fromWaha, desired)).toBe(true);
  });

  it("o merge do PUT leva o retries novo no webhook do Pratichat", () => {
    const existing: any = { webhooks: [{ url: "https://outro/x", events: ["message"] }, { url: env.WAHA_WEBHOOK_URL, events: ["message"], retries: { policy: "constant", delaySeconds: 2, attempts: 15 } }], proxy: { server: "p:1" } };
    const merged: any = mergeWahaSessionConfig(existing, buildWahaSessionConfig(wa, env));
    expect(merged.webhooks[1].retries).toEqual({ policy: "exponential", delaySeconds: 2, attempts: 10 });
    expect(merged.webhooks[0].url).toBe("https://outro/x");
    expect(merged.proxy).toEqual({ server: "p:1" });
  });
});
