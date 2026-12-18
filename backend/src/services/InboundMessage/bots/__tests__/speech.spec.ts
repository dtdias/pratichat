import { synthesizeToMp3 } from "../speech";

const SPEECH_KEY = "TEST-KEY-azure-nao-vazar-4a1";

// estado dos fakes (nomes com prefixo "mock" para o jest.mock)
const mockSynth = { calls: [] as string[], fail: false, hang: false, closed: 0, configs: [] as any[] };
const mockFf = { kills: [] as string[], endOnSave: true, hangSave: false };

jest.mock("microsoft-cognitiveservices-speech-sdk", () => ({
  SpeechConfig: {
    fromSubscription: (key: string, region: string) => {
      const cfg: any = { key, region };
      return cfg;
    }
  },
  AudioConfig: { fromAudioFileOutput: (file: string) => ({ file }) },
  SpeechSynthesizer: class {
    constructor(cfg: any) {
      mockSynth.configs.push(cfg);
    }
    speakTextAsync(text: string, ok: (r: unknown) => void, err: (e: unknown) => void) {
      mockSynth.calls.push(text);
      if (mockSynth.hang) return;
      if (mockSynth.fail) err({});
      else ok({});
    }
    close() {
      mockSynth.closed += 1;
    }
  }
}));

jest.mock("fluent-ffmpeg", () => ({
  __esModule: true,
  default: () => {
    let onEnd: (() => void) | null = null;
    let onError: (() => void) | null = null;
    const chain: any = {
      toFormat: () => chain,
      on: (ev: string, cb: () => void) => {
        if (ev === "end") onEnd = cb;
        if (ev === "error") onError = cb;
        return chain;
      },
      save: () => {
        if (mockFf.hangSave) return chain;
        if (mockFf.endOnSave && onEnd) onEnd();
        else if (onError) onError();
        return chain;
      },
      kill: (signal: string) => {
        mockFf.kills.push(signal);
      }
    };
    return chain;
  }
}));

beforeEach(() => {
  mockSynth.calls = [];
  mockSynth.fail = false;
  mockSynth.hang = false;
  mockSynth.closed = 0;
  mockSynth.configs = [];
  mockFf.kills = [];
  mockFf.endOnSave = true;
  mockFf.hangSave = false;
});

const limits = { synthMs: 20, ffmpegMs: 20 };

describe("synthesizeToMp3 (TTS Azure + ffmpeg), sem chamada externa", () => {
  it("sem chave ou região: falha antes de chamar o SDK", async () => {
    await expect(synthesizeToMp3("oi", { key: "", region: "brazilsouth", voice: "v" }, "/tmp/x", limits)).rejects.toThrow("TTS sem chave");
    expect(mockSynth.calls).toEqual([]);
  });

  it("sucesso: configura chave, região e voz; devolve o mp3 gerado", async () => {
    const out = await synthesizeToMp3("Olá!", { key: SPEECH_KEY, region: "brazilsouth", voice: "pt-BR-FranciscaNeural" }, "/tmp/public/9_1", limits);
    expect(out).toBe("/tmp/public/9_1.mp3");
    expect(mockSynth.configs[0]).toMatchObject({ key: SPEECH_KEY, region: "brazilsouth", speechSynthesisVoiceName: "pt-BR-FranciscaNeural" });
  });

  it("falha do SDK: rejeita com mensagem genérica, sem a chave, e fecha o sintetizador", async () => {
    mockSynth.fail = true;
    const err = await synthesizeToMp3("oi", { key: SPEECH_KEY, region: "brazilsouth", voice: "v" }, "/tmp/x", limits).catch(e => e);
    expect(err.message).toBe("TTS falhou ao sintetizar");
    expect(JSON.stringify(err) + err.message).not.toContain(SPEECH_KEY);
    expect(mockSynth.closed).toBe(1);
  });

  it("(3) TTS que não responde: estoura o limite (ETIMEDOUT), fecha o sintetizador", async () => {
    mockSynth.hang = true;
    const err = await synthesizeToMp3("oi", { key: SPEECH_KEY, region: "brazilsouth", voice: "v" }, "/tmp/x", limits).catch(e => e);
    expect(err.code).toBe("ETIMEDOUT");
    expect(mockSynth.closed).toBe(1);
  });

  it("(3) ffmpeg que não termina: mata o PROCESSO filho pelo handle do comando (SIGKILL), sem nome", async () => {
    mockFf.hangSave = true;
    const err = await synthesizeToMp3("oi", { key: SPEECH_KEY, region: "brazilsouth", voice: "v" }, "/tmp/x", limits).catch(e => e);
    expect(err.code).toBe("ETIMEDOUT");
    expect(mockFf.kills).toEqual(["SIGKILL"]);
  });

  it("ffmpeg com erro: falha sem a chave", async () => {
    mockFf.endOnSave = false;
    const err = await synthesizeToMp3("oi", { key: SPEECH_KEY, region: "brazilsouth", voice: "v" }, "/tmp/x", limits).catch(e => e);
    expect(err.message).toBe("conversão wav→mp3 falhou");
    expect(JSON.stringify(err)).not.toContain(SPEECH_KEY);
  });
});
