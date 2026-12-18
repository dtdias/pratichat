/**
 * Orçamento de tempo de UMA tentativa do job de bots. Cada chamada externa (OpenAI, Whisper, TTS, ffmpeg,
 * Typebot) pede o seu limite via cap(); o orçamento corta o que sobra. Com WAHA_BOT_BUDGET_MS (padrão
 * 110 s), a tentativa fica abaixo do lockDuration do Bull (120 s), então o job não é dado como travado
 * no meio de uma chamada externa.
 */

export const botBudgetMs = (): number => Number(process.env.WAHA_BOT_BUDGET_MS) || 110000;

export class Budget {
  private readonly deadline: number;

  constructor(ms: number, private readonly now: () => number = Date.now) {
    this.deadline = now() + ms;
  }

  /** Limite para uma chamada: o menor entre o pedido e o que resta. Sem orçamento: erro transitório. */
  cap(requestedMs: number): number {
    const left = this.deadline - this.now();
    if (left <= 0) {
      throw Object.assign(new Error("orçamento de tempo do bot esgotado"), { code: "ETIMEDOUT" });
    }
    return Math.min(requestedMs, left);
  }
}

export const createBudget = (): Budget => new Budget(botBudgetMs());
