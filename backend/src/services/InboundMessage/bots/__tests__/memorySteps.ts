import type { StepStore } from "../../automation/steps";

/** Store de marcadores em memória (mesma interface do Redis), para testar retry sem infraestrutura. */
export const memorySteps = (): { store: Map<string, string>; steps: StepStore } => {
  const store = new Map<string, string>();
  const steps: StepStore = {
    done: async step => (store.has(step) ? (store.get(step) as string) : null),
    mark: async (step, value = "1") => {
      store.set(step, value);
    },
    clear: async step => {
      store.delete(step);
    }
  };
  return { store, steps };
};
