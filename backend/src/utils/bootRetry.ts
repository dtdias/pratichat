import { errorLogFields } from "../services/WahaServices/safeError";

export interface BootDeps {
  sleep: (ms: number) => Promise<void>;
  log: (level: "info" | "warn" | "fatal", data: Record<string, unknown>, message: string) => void;
  exit: (code: number) => void;
}

/** Esperas entre tentativas: 1 tentativa inicial + 5 novas (2, 4, 8, 16 e 32 s). */
export const BOOT_RETRY_DELAYS_MS = [2000, 4000, 8000, 16000, 32000];

/**
 * Repete um passo de infraestrutura do boot (banco, Redis). Se o passo der certo em alguma
 * tentativa, devolve o valor. Se esgotar, registra `fatal` e encerra com código 1: o processo não
 * fica vivo e degradado (sem filas nem sessões) e o Docker (restart: unless-stopped) sobe de novo.
 * Dependências injetadas: a função é testável sem process.exit real.
 */
export const bootWithRetry = async <T>(
  label: string,
  work: () => Promise<T>,
  deps: BootDeps,
  delays: number[] = BOOT_RETRY_DELAYS_MS
): Promise<T | undefined> => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= delays.length) {
        deps.log(
          "fatal",
          { event: "boot_failed", step: label, attempts: attempt + 1, ...errorLogFields(error) },
          "[boot] falha de infraestrutura persistente; encerrando com código 1"
        );
        deps.exit(1);
        return undefined;
      }
      deps.log(
        "warn",
        { event: "boot_retry", step: label, attempt: attempt + 1, delayMs: delays[attempt], ...errorLogFields(error) },
        "[boot] falha ao iniciar; tentando de novo"
      );
      await deps.sleep(delays[attempt]);
    }
  }
};
