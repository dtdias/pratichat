/**
 * TTS (Azure Speech) para a resposta em áudio da OpenAI. Wav do SDK convertido para mp3 (ffmpeg). Cada
 * etapa tem limite de tempo: no estouro, o sintetizador é fechado e o ffmpeg é morto pelo handle do
 * processo filho criado aqui (nunca por nome). SDK e ffmpeg são carregados só quando usados.
 * Erros não carregam a chave.
 */

export interface SpeechCredentials {
  key: string;
  region: string;
  voice: string;
}

export interface SpeechLimits {
  synthMs: number;
  ffmpegMs: number;
}

export const ttsSynthTimeoutMs = (): number => Number(process.env.AZURE_TTS_TIMEOUT_MS) || 20000;
export const ffmpegTimeoutMs = (): number => Number(process.env.FFMPEG_TIMEOUT_MS) || 20000;

const timeoutError = (what: string): Error => Object.assign(new Error(`${what} excedeu o tempo limite`), { code: "ETIMEDOUT" });

export const synthesizeToMp3 = async (
  text: string,
  creds: SpeechCredentials,
  outBase: string,
  limits: SpeechLimits = { synthMs: ttsSynthTimeoutMs(), ffmpegMs: ffmpegTimeoutMs() }
): Promise<string> => {
  if (!creds.key || !creds.region) throw new Error("TTS sem chave ou região configurada");
  const sdk: any = await import("microsoft-cognitiveservices-speech-sdk");
  const speechConfig = sdk.SpeechConfig.fromSubscription(creds.key, creds.region);
  speechConfig.speechSynthesisVoiceName = creds.voice;
  const wav = `${outBase}.wav`;
  const audioConfig = sdk.AudioConfig.fromAudioFileOutput(wav);
  const synth = new sdk.SpeechSynthesizer(speechConfig, audioConfig);

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      synth.close();
      reject(timeoutError("TTS"));
    }, limits.synthMs);
    synth.speakTextAsync(
      text,
      () => {
        clearTimeout(timer);
        synth.close();
        resolve();
      },
      () => {
        clearTimeout(timer);
        synth.close();
        reject(new Error("TTS falhou ao sintetizar"));
      }
    );
  });

  const mp3 = `${outBase}.mp3`;
  const ffmpeg: any = (await import("fluent-ffmpeg")).default;
  const command = ffmpeg(wav).toFormat("mp3");
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      command.kill("SIGKILL"); // processo filho criado por este comando
      reject(timeoutError("conversão wav→mp3"));
    }, limits.ffmpegMs);
    command
      .on("end", () => {
        clearTimeout(timer);
        resolve();
      })
      .on("error", () => {
        clearTimeout(timer);
        reject(new Error("conversão wav→mp3 falhou"));
      })
      .save(mp3);
  });
  return mp3;
};
