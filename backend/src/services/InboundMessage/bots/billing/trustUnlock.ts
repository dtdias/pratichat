import { cacheLayer } from "../../../../libs/cache";

/**
 * Limite de desbloqueio de confiança POR CLIENTE. PROTEÇÃO NOVA em relação ao legado: o legado liberava a
 * cada mensagem do cliente bloqueado (cliente podia repetir o desbloqueio e pedir liberação em loop).
 *
 * Antes da ação, reserva a janela com SET NX (chave `<provedor>:unlock:<companyId>:<clientId>`, TTL
 * WAHA_TRUST_UNLOCK_WINDOW_S, padrão 172800 = 48 h). O VALOR da chave guarda o resultado:
 *   pending  reservada, ação em curso (ou crash no meio)
 *   ok       o desbloqueio foi feito
 *   failed   a ação falhou no ERP
 * Se a chave já existe, a ação NÃO é feita. O aviso depende do valor: "ok" → "já houve um desbloqueio
 * recente" (oferece atendente); pending/failed → texto neutro (não afirma que houve desbloqueio).
 * A reserva vale mesmo se a tentativa falhar (conservador: sem como saber se o ERP aplicou o efeito).
 * Ao registrar o resultado, a janela é renovada por inteiro (diferença de segundos; ver doc).
 *
 * Reutilizável por provedor: o IXC (3b-C) usa as mesmas funções com outro prefixo.
 */

export const trustUnlockWindowS = (): number => Number(process.env.WAHA_TRUST_UNLOCK_WINDOW_S) || 172800;

export type UnlockState = "pending" | "ok" | "failed";

/** Acesso à chave de janela (Redis em produção; Map em teste). */
export interface UnlockStore {
  /** grava só se não existe (NX) com TTL em ms. true = gravou agora. */
  setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean>;
  /** valor atual ou null */
  get(key: string): Promise<string | null>;
  /** grava (sobrescreve) com TTL em ms */
  set(key: string, value: string, ttlMs: number): Promise<void>;
}

export const defaultUnlockStore: UnlockStore = {
  setIfAbsent: (key, value, ttlMs) => cacheLayer.setIfAbsent(key, value, ttlMs),
  get: async key => {
    const value = await cacheLayer.get(key);
    return value === null || value === undefined ? null : String(value);
  },
  set: async (key, value, ttlMs) => {
    await cacheLayer.set(key, value, "PX", ttlMs);
  }
};

export const trustUnlockKey = (prefix: string, companyId: number, clientId: string): string =>
  `${prefix}:unlock:${companyId}:${clientId}`;

const windowMs = (): number => trustUnlockWindowS() * 1000;

/** true = pode agir (primeira vez na janela); false = já há reserva na janela. */
export const reserveTrustUnlock = (
  prefix: string,
  companyId: number,
  clientId: string,
  store: UnlockStore = defaultUnlockStore
): Promise<boolean> => store.setIfAbsent(trustUnlockKey(prefix, companyId, clientId), "pending", windowMs());

/** Registra o resultado da ação na janela. */
export const markTrustUnlock = (
  prefix: string,
  companyId: number,
  clientId: string,
  state: UnlockState,
  store: UnlockStore = defaultUnlockStore
): Promise<void> => store.set(trustUnlockKey(prefix, companyId, clientId), state, windowMs());

/** Estado da janela (null se não há reserva). */
export const trustUnlockState = (
  prefix: string,
  companyId: number,
  clientId: string,
  store: UnlockStore = defaultUnlockStore
): Promise<UnlockState | null> =>
  store.get(trustUnlockKey(prefix, companyId, clientId)).then(v => (v === null ? null : (v as UnlockState)));

/** Aviso ao cliente quando a janela já foi usada por um desbloqueio que FOI feito (pt-BR). */
export const TRUST_UNLOCK_LIMIT_TEXT =
  "Já houve um desbloqueio recente para o seu acesso, então não consigo liberar de novo automaticamente. " +
  "Digite *#* e fale com um atendente para verificarmos juntos.";

/** Aviso neutro quando a janela foi usada por uma tentativa que NÃO liberou (falha ou em curso). */
export const TRUST_UNLOCK_UNAVAILABLE_TEXT =
  "Não consigo liberar seu acesso automaticamente agora. Digite *#* e fale com um atendente.";

/** Texto certo para o estado da janela. */
export const trustUnlockLimitText = (state: UnlockState | null): string =>
  state === "ok" ? TRUST_UNLOCK_LIMIT_TEXT : TRUST_UNLOCK_UNAVAILABLE_TEXT;
