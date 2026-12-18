import fs from "fs";
import Message from "../../../models/Message";
import Ticket from "../../../models/Ticket";
import { logger } from "../../../utils/logger";
import { sanitizeError } from "../../WahaServices/safeError";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import { BotContext } from "./types";
import { openAiClient, openAiChatTimeoutMs, openAiTranscribeTimeoutMs } from "./openaiClient";
import { ffmpegTimeoutMs, synthesizeToMp3, ttsSynthTimeoutMs } from "./speech";
import { Budget, createBudget } from "./budget";

/**
 * OpenAI (etapa 3a). Porta do handleOpenAi do Baileys, com etapas e marcadores (retry seguro):
 *   openai_transcript  texto transcrito do áudio (não transcreve de novo)
 *   openai_reply       resposta da OpenAI, guardada como texto (não chama a OpenAI de novo)
 *   openai_transfer    transferência aplicada (não reaplica)
 *   openai_tts         áudio gerado (base + mp3), reaproveitado enquanto o arquivo existir
 *   openai_send        resposta enviada (só envia se ainda não gravou)
 * Dependências injetadas: os testes usam fakes; o runtime usa openaiClient (chat e Whisper) e speech (TTS).
 */

export const TRANSFER_ACTION = "Ação: Transferir para o setor de atendimento";
export const STEP = {
  transcript: "openai_transcript",
  reply: "openai_reply",
  transfer: "openai_transfer",
  tts: "openai_tts",
  send: "openai_send"
} as const;

export interface OpenAiPrompt {
  id?: number;
  prompt: string;
  apiKey: string;
  maxMessages: number;
  maxTokens: number;
  temperature: number;
  voice: string;
  voiceKey?: string | null;
  voiceRegion?: string | null;
  queueId?: number | null;
}

export interface HistoryItem {
  id: string;
  fromMe: boolean;
  body: string;
  mediaType?: string | null;
}

export interface OpenAiDeps {
  /** as N mensagens MAIS RECENTES, em ordem cronológica, sem a mensagem atual */
  history(ticketId: number, limit: number, excludeMessageId: string): Promise<HistoryItem[]>;
  chat(messages: ChatMessage[], prompt: OpenAiPrompt, timeoutMs: number): Promise<string>;
  transcribe(filePath: string, prompt: OpenAiPrompt, timeoutMs: number): Promise<string>;
  speak(text: string, prompt: OpenAiPrompt, outBase: string, budget: Budget): Promise<string>;
  fileExists(filePath: string): boolean;
  transferQueue(queueId: number, ticket: Ticket): Promise<void>;
  deleteFile(filePath: string): void;
  publicFolder: string;
  budget: Budget;
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** Remove caracteres que o TTS não lê bem (mesma regra do legado). */
export const keepOnlySpeakable = (str: string): string =>
  str.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚâêîôûÂÊÎÔÛãõÃÕçÇ!?.,;:\s]/g, "");

/** Nome seguro para o prompt do sistema (só letras e espaços). */
export const safeNameForPrompt = (name: string | null | undefined): string =>
  (name || "").replace(/[^\p{L}\s]/gu, "").trim() || "Amigo(a)";

const systemPrompt = (prompt: OpenAiPrompt, name: string): string =>
  `Nas respostas utilize o nome ${safeNameForPrompt(name)} para identificar o cliente.\n` +
  `Sua resposta deve usar no máximo ${prompt.maxTokens} tokens e cuide para não truncar o final.\n` +
  `Sempre que possível, mencione o nome dele para ser mais personalizado o atendimento e mais educado. ` +
  `Quando a resposta requer uma transferência para o setor de atendimento, comece sua resposta com '${TRANSFER_ACTION}'.\n` +
  `  ${prompt.prompt}\n`;

/**
 * Histórico do prompt: as `limit` mensagens MAIS RECENTES (entrada em ordem decrescente), sem a mensagem
 * atual (ela já entra no turno do usuário), em ordem cronológica. Correção em relação ao legado, que
 * pegava as mais antigas (ordem ASC + limit) e duplicava a mensagem atual.
 */
export const selectHistory = <T extends { id: string }>(rowsNewestFirst: T[], limit: number, excludeMessageId: string): T[] =>
  rowsNewestFirst
    .filter(r => r.id !== excludeMessageId)
    .slice(0, limit)
    .reverse();

/**
 * Transferência para a fila do prompt. O UpdateTicketService do legado IGNORA promptId, useIntegration e
 * integrationId no update final (só aplica status, fila, atendente, canal, chatbot e opção). Por isso a
 * flag do bot é aplicada direto no ticket, senão a transferência não desliga a OpenAI.
 */
export const transferToQueue = async (queueId: number, ticket: Ticket): Promise<void> => {
  await UpdateTicketService({ ticketData: { queueId }, ticketId: ticket.id, companyId: ticket.companyId });
  await ticket.update({ useIntegration: false, promptId: null });
};

const defaultDeps = (publicFolder: string, budget: Budget): OpenAiDeps => ({
  history: async (ticketId, limit, excludeMessageId) => {
    const rows = await Message.findAll({ where: { ticketId }, order: [["createdAt", "DESC"]], limit: limit + 1 });
    return selectHistory(rows.map(r => ({ id: r.id, fromMe: Boolean(r.fromMe), body: r.body, mediaType: r.mediaType })), limit, excludeMessageId);
  },
  chat: (messages, prompt, timeoutMs) => openAiClient(prompt.apiKey).chat(messages, prompt, timeoutMs),
  transcribe: (filePath, prompt, timeoutMs) => openAiClient(prompt.apiKey).transcribe(filePath, timeoutMs),
  speak: (text, prompt, outBase, b) =>
    synthesizeToMp3(
      text,
      { key: String(prompt.voiceKey || ""), region: String(prompt.voiceRegion || ""), voice: prompt.voice },
      outBase,
      { synthMs: b.cap(ttsSynthTimeoutMs()), ffmpegMs: b.cap(ffmpegTimeoutMs()) }
    ),
  fileExists: p => {
    try {
      return fs.existsSync(p);
    } catch (_) {
      return false;
    }
  },
  transferQueue: transferToQueue,
  deleteFile: filePath => {
    try {
      fs.unlinkSync(filePath);
    } catch (_) {
      // arquivo já removido
    }
  },
  publicFolder,
  budget
});

interface ReplyMarker {
  promptId?: number;
  response: string;
}

/**
 * Responde à mensagem do cliente com o prompt, por etapas. Cada etapa grava o resultado; no retry só o que
 * falta é feito. Retorna "skipped" se não há o que responder (sem texto e sem áudio).
 */
export const runOpenAi = async (
  ctx: BotContext,
  prompt: OpenAiPrompt,
  audioPath: string | null,
  depsOverride: Partial<OpenAiDeps> & { publicFolder: string }
): Promise<"replied" | "skipped"> => {
  const budget = depsOverride.budget ?? createBudget();
  const deps: OpenAiDeps = { ...defaultDeps(depsOverride.publicFolder, budget), ...depsOverride, budget };
  const steps = ctx.steps;
  const ticket = ctx.ticket;

  try {
    // 1. resposta (chamada à OpenAI uma vez; o texto fica no marcador)
    let raw = await steps.done(STEP.reply);
    if (raw === null) {
      const isAudio = ctx.msg.mediaType === "audio" && !!audioPath;
      if (!ctx.msg.body && !isAudio) return "skipped";

      let userText = ctx.msg.body;
      if (isAudio) {
        const cached = await steps.done(STEP.transcript);
        if (cached !== null) {
          userText = cached;
        } else {
          userText = await deps.transcribe(audioPath as string, prompt, budget.cap(openAiTranscribeTimeoutMs()));
          await steps.mark(STEP.transcript, userText);
        }
      }

      const history = await deps.history(ticket.id, prompt.maxMessages, ctx.msg.id);
      const messages: ChatMessage[] = [{ role: "system", content: systemPrompt(prompt, ctx.contact.name || "") }];
      for (const item of history) {
        if (!item.mediaType || item.mediaType === "chat") {
          messages.push({ role: item.fromMe ? "assistant" : "user", content: item.body });
        }
      }
      messages.push({ role: "user", content: userText });

      const response = (await deps.chat(messages, prompt, budget.cap(openAiChatTimeoutMs()))) ?? "";
      const marker: ReplyMarker = { promptId: prompt.id, response };
      raw = JSON.stringify(marker);
      await steps.mark(STEP.reply, raw);
    }
    const { response } = JSON.parse(raw) as ReplyMarker;

    // 2. transferência (aplicada uma vez; a ação sai do texto)
    const transfer = response.includes(TRANSFER_ACTION);
    const text = response.split(TRANSFER_ACTION).join("").trim();
    if (transfer && (await steps.done(STEP.transfer)) === null) {
      if (prompt.queueId) await deps.transferQueue(prompt.queueId, ticket);
      await steps.mark(STEP.transfer, prompt.queueId ? "queue" : "none");
    }

    // 3. envio (uma vez). Texto vazio (só tinha a ação) não é enviado.
    if ((await steps.done(STEP.send)) !== null) return "replied";
    if (text === "") {
      await steps.mark(STEP.send, "empty");
      return "replied";
    }
    if (prompt.voice === "texto") {
      await ctx.sender.sendText(text);
      await steps.mark(STEP.send, "text");
      return "replied";
    }
    await sendVoice(ctx, prompt, text, deps);
    await steps.mark(STEP.send, "voice");
    return "replied";
  } catch (error) {
    logger.warn({ event: "openai_failed", ticketId: ticket.id, error: sanitizeError(error) }, "[OpenAI] resposta falhou");
    throw error;
  }
};

interface TtsMarker {
  base: string;
  mp3: string;
}

/**
 * Resposta em voz por etapa: o áudio gerado fica no marcador (reaproveitado no retry enquanto o arquivo
 * existir). Os temporários (.mp3 e .wav) são apagados num finally em QUALQUER caminho (síntese, conversão
 * ou envio falhou). Se o envio falhar, o marcador do áudio é apagado: o retry gera de novo.
 */
const sendVoice = async (ctx: BotContext, prompt: OpenAiPrompt, text: string, deps: OpenAiDeps): Promise<void> => {
  const steps = ctx.steps;
  const cached = await steps.done(STEP.tts);
  let tts: TtsMarker | null = null;
  if (cached !== null) {
    const parsed = JSON.parse(cached) as TtsMarker;
    if (deps.fileExists(parsed.mp3)) tts = parsed;
  }
  const base = tts ? tts.base : `${deps.publicFolder}/${ctx.ticket.id}_${Date.now()}`;
  const mp3 = tts ? tts.mp3 : `${base}.mp3`;
  try {
    if (!tts) {
      const generated = await deps.speak(keepOnlySpeakable(text), prompt, base, deps.budget);
      await steps.mark(STEP.tts, JSON.stringify({ base, mp3: generated }));
    }
    await ctx.sender.sendMedia({ type: "voice", path: mp3, mimetype: "audio/mpeg" });
  } catch (error) {
    await steps.clear(STEP.tts);
    throw error;
  } finally {
    deps.deleteFile(mp3);
    deps.deleteFile(`${base}.wav`);
  }
};
