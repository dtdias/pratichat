/**
 * Erros de ETAPA DE BOT (OpenAI, Typebot, integração, 2ª via). O retry em linha do job usa menos
 * tentativas para elas (WAHA_BOT_RETRY_ATTEMPTS, padrão 2): cada tentativa pode gastar até o orçamento
 * do bot (110 s), e o shard fica ocupado. Marcação por WeakSet: não altera o erro.
 */
const botErrors = new WeakSet<object>();

/** Roda o trabalho de um bot; qualquer erro sai marcado como etapa de bot. */
export const asBotStage = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (error && typeof error === "object") botErrors.add(error);
    throw error;
  }
};

export const isBotStageError = (error: unknown): boolean =>
  !!error && typeof error === "object" && botErrors.has(error as object);
