export interface RateDecision {
  /** true: registrar agora (e enviar ao Sentry) */
  log: boolean;
  /** quantos eventos foram suprimidos desde o último registro desta chave */
  suppressed: number;
}

/**
 * Limite por chave: no máximo 1 registro a cada `windowMs`. Os eventos do meio são contados e
 * reportados no próximo registro (suppressed). Serve para erro repetido durante queda do banco.
 */
export const createRateLimiter = (windowMs: number, now: () => number = Date.now) => {
  const state = new Map<string, { last: number; suppressed: number }>();

  return (key: string): RateDecision => {
    const t = now();
    const entry = state.get(key);
    if (!entry) {
      state.set(key, { last: t, suppressed: 0 });
      return { log: true, suppressed: 0 };
    }
    if (t - entry.last >= windowMs) {
      const suppressed = entry.suppressed;
      entry.last = t;
      entry.suppressed = 0;
      return { log: true, suppressed };
    }
    entry.suppressed += 1;
    return { log: false, suppressed: 0 };
  };
};

/** Erro de tarefa de cron/background: 1 registro por tarefa a cada 60 s. */
export const cronErrorLimiter = createRateLimiter(60_000);
