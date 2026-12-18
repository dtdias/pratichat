import axios, { AxiosInstance } from "axios";
import fs from "fs";
import { extractWahaQrValue } from "./WahaUtils";

export interface WahaSession {
  name: string;
  status: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown> | null;
  me?: { id?: string; pushName?: string } | null;
  engine?: { engine?: string };
  data?: Record<string, unknown>;
}

export interface WahaMessageInput {
  session: string;
  chatId: string;
  text?: string;
  file?: {
    mimetype?: string;
    filename?: string;
    data?: string;
    url?: string;
  };
  caption?: string;
  convert?: boolean;
  reply_to?: string;
}

const wahaUrl = (path: string): string =>
  `/api/${path.replace(/^\//, "")}`;

class WahaClient {
  private readonly http: AxiosInstance;

  constructor() {
    const baseURL = (process.env.WAHA_URL || "http://waha:3000").replace(/\/$/, "");
    this.http = axios.create({
      baseURL,
      timeout: Number(process.env.WAHA_REQUEST_TIMEOUT_MS || 30000),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(process.env.WAHA_API_KEY
          ? { "X-Api-Key": process.env.WAHA_API_KEY }
          : {})
      }
    });
  }

  async createSession(name: string, config: Record<string, unknown>): Promise<WahaSession> {
    const { data } = await this.http.post(wahaUrl("sessions"), {
      name,
      start: false,
      config
    });
    return data;
  }

  async getSession(name: string): Promise<WahaSession> {
    const { data } = await this.http.get(wahaUrl(`sessions/${encodeURIComponent(name)}`));
    return data;
  }

  async startSession(name: string): Promise<WahaSession> {
    const { data } = await this.http.post(
      wahaUrl(`sessions/${encodeURIComponent(name)}/start`)
    );
    return data;
  }

  async stopSession(name: string): Promise<WahaSession> {
    const { data } = await this.http.post(
      wahaUrl(`sessions/${encodeURIComponent(name)}/stop`)
    );
    return data;
  }

  async logoutSession(name: string): Promise<WahaSession> {
    const { data } = await this.http.post(
      wahaUrl(`sessions/${encodeURIComponent(name)}/logout`)
    );
    return data;
  }

  async deleteSession(name: string): Promise<void> {
    await this.http.delete(wahaUrl(`sessions/${encodeURIComponent(name)}`));
  }

  // PUT substitui a config inteira; se a sessão não estiver STOPPED, o WAHA a reinicia com a nova config.
  async updateSession(name: string, config: Record<string, unknown>): Promise<WahaSession> {
    const { data } = await this.http.put(
      wahaUrl(`sessions/${encodeURIComponent(name)}`),
      { name, config }
    );
    return data;
  }

  // Idempotente no WAHA: reinicia sessões que não estão STOPPED (ex.: FAILED).
  async restartSession(name: string): Promise<WahaSession> {
    const { data } = await this.http.post(
      wahaUrl(`sessions/${encodeURIComponent(name)}/restart`)
    );
    return data;
  }

  // Retorna "" quando ainda não há QR (sessão fora de SCAN_QR_CODE).
  async getQrCode(name: string): Promise<string> {
    const { data } = await this.http.get(
      wahaUrl(`${encodeURIComponent(name)}/auth/qr`),
      { params: { format: "raw" } }
    );
    return extractWahaQrValue(data);
  }

  async sendText(input: WahaMessageInput): Promise<any> {
    const { data } = await this.http.post(wahaUrl("sendText"), input);
    return data;
  }

  async sendImage(input: WahaMessageInput): Promise<any> {
    const { data } = await this.http.post(wahaUrl("sendImage"), input);
    return data;
  }

  async sendVideo(input: WahaMessageInput): Promise<any> {
    const { data } = await this.http.post(wahaUrl("sendVideo"), input);
    return data;
  }

  async sendVoice(input: WahaMessageInput): Promise<any> {
    const { data } = await this.http.post(wahaUrl("sendVoice"), input);
    return data;
  }

  async sendFile(input: WahaMessageInput): Promise<any> {
    const { data } = await this.http.post(wahaUrl("sendFile"), input);
    return data;
  }

  async sendSeen(session: string, chatId: string): Promise<void> {
    await this.http.post(wahaUrl("sendSeen"), { session, chatId });
  }

  async deleteMessage(session: string, chatId: string, messageId: string): Promise<void> {
    await this.http.delete(
      wahaUrl(
        `${encodeURIComponent(session)}/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`
      )
    );
  }

  async downloadMedia(url: string, destination: string): Promise<void> {
    const mediaUrl = url.replace(
      /^https?:\/\/localhost:\d+/,
      (process.env.WAHA_URL || "http://waha:3000").replace(/\/$/, "")
    );
    const response = await this.http.get(mediaUrl, { responseType: "stream" });
    await new Promise<void>((resolve, reject) => {
      const output = fs.createWriteStream(destination);
      response.data.pipe(output);
      output.on("finish", resolve);
      output.on("error", reject);
    });
  }

  // --- Métodos da camada WhatsAppGateway (ETAPA 1) ---

  async checkExists(
    session: string,
    phone: string,
    timeout?: number
  ): Promise<{ numberExists: boolean; chatId?: string }> {
    const { data } = await this.http.get(wahaUrl("contacts/check-exists"), {
      params: { session, phone },
      timeout
    });
    return data;
  }

  async getProfilePicture(
    session: string,
    contactId: string,
    refresh = false,
    timeout?: number
  ): Promise<any> {
    const { data } = await this.http.get(wahaUrl("contacts/profile-picture"), {
      params: { session, contactId, refresh },
      timeout
    });
    return data;
  }

  async getContactsPage(
    session: string,
    limit: number,
    offset: number,
    timeout?: number
  ): Promise<any[]> {
    const { data } = await this.http.get(wahaUrl("contacts/all"), {
      params: { session, limit, offset, sortBy: "id", sortOrder: "asc" },
      timeout
    });
    return Array.isArray(data) ? data : [];
  }

  async getGroup(session: string, groupId: string, timeout?: number): Promise<any> {
    const { data } = await this.http.get(
      wahaUrl(`${encodeURIComponent(session)}/groups/${encodeURIComponent(groupId)}`),
      { timeout }
    );
    return data;
  }

  async getGroupParticipants(
    session: string,
    groupId: string,
    timeout?: number
  ): Promise<any[]> {
    const { data } = await this.http.get(
      wahaUrl(
        `${encodeURIComponent(session)}/groups/${encodeURIComponent(groupId)}/participants/v2`
      ),
      { timeout }
    );
    return Array.isArray(data) ? data : [];
  }

  async startTyping(session: string, chatId: string): Promise<void> {
    await this.http.post(wahaUrl("startTyping"), { session, chatId });
  }

  async stopTyping(session: string, chatId: string): Promise<void> {
    await this.http.post(wahaUrl("stopTyping"), { session, chatId });
  }

  async rejectCall(session: string, from: string, callId: string): Promise<void> {
    await this.http.post(
      wahaUrl(`${encodeURIComponent(session)}/calls/reject`),
      { from, id: callId }
    );
  }

  // Status rápido da sessão (GET /api/sessions/{name} responde em ~60 ms, mesmo com sessão caída)
  async getSessionStatus(name: string, timeout?: number): Promise<WahaSession> {
    const { data } = await this.http.get(
      wahaUrl(`sessions/${encodeURIComponent(name)}`),
      { timeout }
    );
    return data;
  }
}

export default WahaClient;
