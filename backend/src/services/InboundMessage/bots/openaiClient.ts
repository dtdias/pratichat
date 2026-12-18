import fs from "fs";
import { Configuration, OpenAIApi, ChatCompletionRequestMessage } from "openai";

/**
 * Cliente da OpenAI (chat completions e transcrição Whisper). Timeout por chamada via opções do axios do
 * SDK v3. Erros saem SEM config/headers (a chave vai no Authorization): só código, status e mensagem curta.
 */

export const openAiBaseUrl = (): string | undefined => process.env.OPENAI_BASE_URL || undefined;
export const openAiChatTimeoutMs = (): number => Number(process.env.OPENAI_CHAT_TIMEOUT_MS) || 30000;
export const openAiTranscribeTimeoutMs = (): number => Number(process.env.OPENAI_TRANSCRIBE_TIMEOUT_MS) || 60000;

/** Erro sem a configuração da requisição (o SDK guarda o header Authorization). */
export const safeOpenAiError = (error: any): Error => {
  const status = error?.response?.status ?? error?.status;
  const code = error?.code ?? error?.response?.data?.error?.code;
  const message = String(error?.response?.data?.error?.message ?? error?.message ?? "erro na OpenAI").slice(0, 200);
  const out: Error & { code?: string; response?: { status: number } } = new Error(message);
  if (typeof code === "string") out.code = code;
  if (typeof status === "number") out.response = { status };
  return out;
};

export const openAiClient = (apiKey: string) => {
  const openai = new OpenAIApi(new Configuration({ apiKey, basePath: openAiBaseUrl() }));
  return {
    chat: async (
      messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
      opts: { maxTokens: number; temperature: number },
      timeoutMs: number = openAiChatTimeoutMs()
    ): Promise<string> => {
      try {
        const res = await openai.createChatCompletion(
          {
            model: "gpt-3.5-turbo-1106",
            messages: messages as ChatCompletionRequestMessage[],
            max_tokens: opts.maxTokens,
            temperature: opts.temperature
          },
          { timeout: timeoutMs }
        );
        return res.data.choices[0]?.message?.content ?? "";
      } catch (error) {
        throw safeOpenAiError(error);
      }
    },
    transcribe: async (filePath: string, timeoutMs: number = openAiTranscribeTimeoutMs()): Promise<string> => {
      try {
        const res = await openai.createTranscription(
          fs.createReadStream(filePath) as any,
          "whisper-1",
          undefined,
          undefined,
          undefined,
          undefined,
          { timeout: timeoutMs }
        );
        return res.data.text ?? "";
      } catch (error) {
        throw safeOpenAiError(error);
      }
    }
  };
};
