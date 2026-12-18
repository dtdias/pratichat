import * as Sentry from "@sentry/node";
import { logger } from "./logger";
import { errorLogFields, toSentryError } from "../services/WahaServices/safeError";
import { cronErrorLimiter } from "./rateLimit";

/**
 * Registra um erro de tarefa de cron/background com limite de taxa por tarefa (1 a cada 60 s).
 * Durante queda do banco, o mesmo erro se repete a cada minuto ou a cada 5 s: o excedente é contado
 * (suppressed) e não gera log nem envio ao Sentry. Retorna se registrou.
 */
export const logBackgroundError = (where: string, error: unknown): boolean => {
  const fields = errorLogFields(error);
  // chave = tarefa + tipo + código: um erro de outro tipo na mesma tarefa não é suprimido
  const decision = cronErrorLimiter(`${where}|${fields.name}|${fields.code ?? ""}`);
  if (!decision.log) return false;
  Sentry.captureException(toSentryError(error));
  logger.error(
    { where, suppressed: decision.suppressed, ...fields },
    "[background] erro não tratado; processo segue"
  );
  return true;
};

/**
 * Executa trabalho assíncrono sem deixar a rejeição escapar. Em cron, callback de forEach/map
 * e tarefa em background, uma rejeição não tratada vira unhandledRejection e (no Node 22) derruba
 * o processo. Aqui o erro vai só para o log (resumo sanitizado, com limite de taxa) e para o Sentry.
 */
export const runGuarded = (where: string, work: () => Promise<unknown>): Promise<void> =>
  work().then(
    () => undefined,
    (error: unknown) => {
      logBackgroundError(where, error);
    }
  );
