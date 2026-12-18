import { cacheLayer } from "../../../../libs/cache";
import { createStepStore, CONTENT_STEPS } from "../steps";

jest.mock("../../../../libs/cache", () => ({
  cacheLayer: { get: jest.fn(), set: jest.fn(async () => "OK"), del: jest.fn() }
}));

const setMock = cacheLayer.set as unknown as jest.Mock;
const last = (): any[] => setMock.mock.calls[setMock.mock.calls.length - 1];

beforeEach(() => {
  jest.clearAllMocks();
});

describe("TTL dos marcadores", () => {
  it("marcadores com CONTEÚDO expiram em 1 h (padrão), não em 7 dias", async () => {
    const store = createStepStore(12, "M1");
    for (const step of ["openai_reply", "openai_transcript", "typebot_reply", "billing_plan"]) {
      await store.mark(step, "conteúdo");
      expect(last()).toEqual([expect.stringContaining(":M1:" + step), "conteúdo", "EX", 3600]);
    }
  });

  it("demais marcadores (ids, flags, envio) mantêm o TTL de 7 dias", async () => {
    const store = createStepStore(12, "M1");
    await store.mark("queue_choice", "chosen:2");
    expect(last()).toEqual([expect.any(String), "chosen:2", "EX", 7 * 24 * 3600]);
    await store.mark("typebot_sent:0");
    expect(last()[3]).toBe(7 * 24 * 3600);
  });

  it("lista de conteúdo inclui os marcadores das três etapas da 3a e a 2ª via", () => {
    expect([...CONTENT_STEPS].sort()).toEqual(["billing_plan", "openai_reply", "openai_transcript", "typebot_reply"]);
  });
});
