import axios from "axios";

/**
 * HTTP dos ERPs de 2ª via (consultas GET). Injetado nos testes (fakes). Erros saem SEM configuração e
 * SEM cabeçalhos: o token do ERP vai no header, então só código, status e mensagem curta.
 */

export interface BillingHttp {
  get(
    url: string,
    opts: { params?: Record<string, unknown>; headers?: Record<string, string>; auth?: { username: string; password: string }; timeoutMs: number }
  ): Promise<{ data: any }>;
  /**
   * GET ou POST com corpo JSON (o IXC lista com corpo em GET e age com POST). Opcional nos fakes que só
   * fazem consultas simples; o IXC exige.
   */
  send?(opts: { method: "GET" | "POST"; url: string; headers?: Record<string, string>; data?: unknown; timeoutMs: number }): Promise<{ data: any }>;
}

export const defaultBillingHttp: BillingHttp = {
  get: (url, opts) =>
    axios.get(url, {
      params: opts.params,
      headers: opts.headers,
      auth: opts.auth,
      timeout: opts.timeoutMs
    }),
  send: opts =>
    axios.request({
      method: opts.method,
      url: opts.url,
      headers: opts.headers,
      data: opts.data,
      timeout: opts.timeoutMs
    })
};

export const safeHttpError = (error: any): Error & { code?: string; response?: { status: number } } => {
  const status = error?.response?.status ?? error?.status;
  const code = error?.code;
  // a mensagem original do axios pode trazer a URL com dados do cliente: sai só o resumo (código/status)
  const summary = typeof status === "number" ? `erro no ERP (HTTP ${status})` : typeof code === "string" ? `erro no ERP (${code})` : "erro no ERP";
  const out: Error & { code?: string; response?: { status: number } } = new Error(summary);
  if (typeof code === "string") out.code = code;
  if (typeof status === "number") out.response = { status };
  return out;
};

/** Transitório = vale o retry (rede, timeout, 5xx, 429). Erro de dado do ERP é definitivo. */
export const isTransientHttpError = (error: any): boolean => {
  if (!error) return false;
  if (["ETIMEDOUT", "ECONNABORTED", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "EHOSTUNREACH"].includes(error.code)) return true;
  const status = error.response?.status;
  if (typeof status === "number") return status >= 500 || status === 429;
  return false;
};

export const asaasTimeoutMs = (): number => Number(process.env.ASAAS_TIMEOUT_MS) || 15000;
export const asaasBaseUrl = (): string => (process.env.ASAAS_BASE_URL || "https://www.asaas.com/api/v3").replace(/\/$/, "");
