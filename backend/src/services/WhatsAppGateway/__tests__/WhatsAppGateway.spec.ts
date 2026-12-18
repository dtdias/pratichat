import fs from "fs";
import os from "os";
import path from "path";
import WahaClient from "../../WahaServices/WahaClient";
import { WhatsAppGateway, WhatsAppGatewayError } from "../index";

jest.mock("../../WahaServices/WahaSessionService", () => ({
  isWahaProvider: (whatsapp: { provider?: string }) => whatsapp.provider === "waha"
}));
jest.mock("../../WahaServices/WahaClient");
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));

const waha = { id: 12, companyId: 4, provider: "waha" };
const legacy = { id: 7, companyId: 4, provider: "baileys" };
const SESSION = "pratichat-4-12";

const method = (name: string): jest.Mock =>
  (WahaClient.prototype as unknown as Record<string, jest.Mock>)[name];

const httpError = (status: number | undefined, data?: unknown, code?: string) =>
  Object.assign(new Error("request failed"), {
    code,
    response: status === undefined ? undefined : { status, data }
  });

const expectGatewayError = async (promise: Promise<unknown>, code: string) => {
  await expect(promise).rejects.toBeInstanceOf(WhatsAppGatewayError);
  await promise.catch((err: WhatsAppGatewayError) => expect(err.code).toBe(code));
};

beforeEach(() => {
  Object.getOwnPropertyNames(WahaClient.prototype).forEach((name) => {
    const fn = (WahaClient.prototype as unknown as Record<string, any>)[name];
    if (typeof fn?.mockReset === "function") fn.mockReset();
  });
});

describe("WhatsAppGateway: provider", () => {
  it("recusa conexão que não é WAHA sem chamar o WahaClient", async () => {
    await expectGatewayError(
      WhatsAppGateway.sendText(legacy, "5511999990000", "oi"),
      "WAHA_PROVIDER_NOT_WAHA"
    );
    await expectGatewayError(
      WhatsAppGateway.checkExists(legacy, "5511999990000"),
      "WAHA_PROVIDER_NOT_WAHA"
    );
    expect(method("sendText")).not.toHaveBeenCalled();
    expect(method("checkExists")).not.toHaveBeenCalled();
  });
});

describe("WhatsAppGateway.sendText", () => {
  it("resolve chatId a partir do número e devolve o id da mensagem", async () => {
    method("sendText").mockResolvedValue({ id: "true_5511999990000@c.us_ABC", body: "oi" });

    const result = await WhatsAppGateway.sendText(waha, "+55 (11) 99999-0000", "oi");

    expect(method("sendText")).toHaveBeenCalledWith({
      session: SESSION,
      chatId: "5511999990000@c.us",
      text: "oi"
    });
    expect(result.id).toBe("true_5511999990000@c.us_ABC");
  });

  it("envia reply_to quando replyTo é informado e aceita JID de grupo", async () => {
    method("sendText").mockResolvedValue({ id: "m1" });

    await WhatsAppGateway.sendText(waha, "12345-678@g.us", "resp", { replyTo: "m0" });

    expect(method("sendText")).toHaveBeenCalledWith({
      session: SESSION,
      chatId: "12345-678@g.us",
      text: "resp",
      reply_to: "m0"
    });
  });

  it("422 de sessão não conectada vira WAHA_SESSION_NOT_WORKING sem vazar segredo", async () => {
    method("sendText").mockRejectedValue(
      httpError(422, {
        error: "Session status is not as expected. Try again later or restart the session",
        session: SESSION,
        status: "STOPPED",
        expected: ["WORKING"]
      })
    );

    const promise = WhatsAppGateway.sendText(waha, "5511999990000", "oi");
    await expectGatewayError(promise, "WAHA_SESSION_NOT_WORKING");
    await promise.catch((err: Error) => {
      expect(err.message).toContain("STOPPED");
      expect(err.message).not.toMatch(/api[_-]?key/i);
    });
  });
});

describe("WhatsAppGateway.sendMedia", () => {
  it("image por url usa sendImage com caption e reply_to", async () => {
    method("sendImage").mockResolvedValue({ id: "img1" });

    const result = await WhatsAppGateway.sendMedia(waha, "5511999990000", {
      type: "image",
      url: "https://files.example/a.png",
      mimetype: "image/png",
      filename: "a.png",
      caption: "legenda",
      replyTo: "m9"
    });

    expect(method("sendImage")).toHaveBeenCalledWith({
      session: SESSION,
      chatId: "5511999990000@c.us",
      file: { mimetype: "image/png", filename: "a.png", url: "https://files.example/a.png" },
      caption: "legenda",
      reply_to: "m9"
    });
    expect(result.id).toBe("img1");
  });

  it("document por base64 usa sendFile com data", async () => {
    method("sendFile").mockResolvedValue({ id: "doc1" });

    await WhatsAppGateway.sendMedia(waha, "5511999990000", {
      type: "document",
      base64: "AAAA",
      mimetype: "application/pdf",
      filename: "x.pdf"
    });

    expect(method("sendFile")).toHaveBeenCalledWith({
      session: SESSION,
      chatId: "5511999990000@c.us",
      file: { mimetype: "application/pdf", filename: "x.pdf", data: "AAAA" }
    });
  });

  it("path lê o arquivo e envia em base64", async () => {
    method("sendFile").mockResolvedValue({ id: "doc2" });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gw-spec-"));
    const file = path.join(dir, "n.bin");
    fs.writeFileSync(file, Buffer.from("hello"));

    await WhatsAppGateway.sendMedia(waha, "5511999990000", {
      type: "document",
      path: file,
      mimetype: "application/octet-stream"
    });

    expect(method("sendFile").mock.calls[0][0].file.data).toBe(
      Buffer.from("hello").toString("base64")
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("voice usa sendVoice com convert=true e sem caption", async () => {
    method("sendVoice").mockResolvedValue({ id: "v1" });

    await WhatsAppGateway.sendMedia(waha, "5511999990000", {
      type: "voice",
      url: "https://files.example/a.ogg",
      mimetype: "audio/ogg; codecs=opus",
      caption: "ignorada"
    });

    const input = method("sendVoice").mock.calls[0][0];
    expect(input.convert).toBe(true);
    expect(input.caption).toBeUndefined();
  });

  it("video usa sendVideo com convert=false", async () => {
    method("sendVideo").mockResolvedValue({ id: "vd1" });

    await WhatsAppGateway.sendMedia(waha, "5511999990000", {
      type: "video",
      url: "https://files.example/a.mp4",
      mimetype: "video/mp4",
      caption: "c"
    });

    expect(method("sendVideo").mock.calls[0][0]).toMatchObject({ convert: false, caption: "c" });
  });

  it("audio (arquivo) usa sendFile", async () => {
    method("sendFile").mockResolvedValue({ id: "a1" });

    await WhatsAppGateway.sendMedia(waha, "5511999990000", {
      type: "audio",
      url: "https://files.example/a.mp3",
      mimetype: "audio/mpeg"
    });

    expect(method("sendFile")).toHaveBeenCalled();
  });

  it("rejeita zero ou duas fontes de mídia", async () => {
    await expectGatewayError(
      WhatsAppGateway.sendMedia(waha, "5511999990000", { type: "image", mimetype: "image/png" }),
      "WAHA_INVALID_INPUT"
    );
    await expectGatewayError(
      WhatsAppGateway.sendMedia(waha, "5511999990000", {
        type: "image",
        url: "https://x",
        base64: "AA",
        mimetype: "image/png"
      }),
      "WAHA_INVALID_INPUT"
    );
    expect(method("sendImage")).not.toHaveBeenCalled();
  });
});

describe("WhatsAppGateway: sendSeen, startTyping, stopTyping, rejectCall", () => {
  it("chama o endpoint com session e chatId resolvido", async () => {
    method("sendSeen").mockResolvedValue(undefined);
    method("startTyping").mockResolvedValue(undefined);
    method("stopTyping").mockResolvedValue(undefined);

    await WhatsAppGateway.sendSeen(waha, "5511999990000");
    await WhatsAppGateway.startTyping(waha, "5511999990000");
    await WhatsAppGateway.stopTyping(waha, "5511999990000");

    expect(method("sendSeen")).toHaveBeenCalledWith(SESSION, "5511999990000@c.us");
    expect(method("startTyping")).toHaveBeenCalledWith(SESSION, "5511999990000@c.us");
    expect(method("stopTyping")).toHaveBeenCalledWith(SESSION, "5511999990000@c.us");
  });

  it("rejectCall envia from resolvido e o id da chamada", async () => {
    method("rejectCall").mockResolvedValue(undefined);

    await WhatsAppGateway.rejectCall(waha, "5511999990000", "CALL-1");

    expect(method("rejectCall")).toHaveBeenCalledWith(SESSION, "5511999990000@c.us", "CALL-1");
  });
});

describe("WhatsAppGateway.checkExists", () => {
  it("número existente devolve exists=true e chatId", async () => {
    method("checkExists").mockResolvedValue({ numberExists: true, chatId: "5511999990000@c.us" });

    const result = await WhatsAppGateway.checkExists(waha, "+55 11 99999-0000");

    expect(method("checkExists")).toHaveBeenCalledWith(SESSION, "5511999990000", expect.any(Number));
    expect(result).toEqual({ exists: true, chatId: "5511999990000@c.us" });
  });

  it("número inexistente devolve exists=false e chatId null (sem lançar)", async () => {
    method("checkExists").mockResolvedValue({ numberExists: false });

    const result = await WhatsAppGateway.checkExists(waha, "5500000000000");

    expect(result).toEqual({ exists: false, chatId: null });
  });

  it("sessão inexistente vira WAHA_SESSION_NOT_FOUND", async () => {
    method("checkExists").mockRejectedValue(
      httpError(422, { error: `Session "${SESSION}" does not exist`, session: SESSION })
    );
    await expectGatewayError(
      WhatsAppGateway.checkExists(waha, "5511999990000"),
      "WAHA_SESSION_NOT_FOUND"
    );
  });

  it("timeout, rede e 5xx têm códigos próprios", async () => {
    method("checkExists").mockRejectedValueOnce(httpError(undefined, undefined, "ECONNABORTED"));
    await expectGatewayError(WhatsAppGateway.checkExists(waha, "5511999990000"), "WAHA_TIMEOUT");

    method("checkExists").mockRejectedValueOnce(httpError(undefined, undefined, "ECONNREFUSED"));
    await expectGatewayError(WhatsAppGateway.checkExists(waha, "5511999990000"), "WAHA_UNREACHABLE");

    method("checkExists").mockRejectedValueOnce(httpError(500, { error: "boom" }));
    await expectGatewayError(WhatsAppGateway.checkExists(waha, "5511999990000"), "WAHA_HTTP_ERROR");
  });

  it("número vazio é rejeitado antes da chamada HTTP", async () => {
    await expectGatewayError(WhatsAppGateway.checkExists(waha, "abc"), "WAHA_INVALID_INPUT");
    expect(method("checkExists")).not.toHaveBeenCalled();
  });
});

describe("WhatsAppGateway.getProfilePicture", () => {
  it("devolve a URL quando existe", async () => {
    method("getProfilePicture").mockResolvedValue({ profilePictureURL: "https://pic.example/1.jpg" });

    await expect(WhatsAppGateway.getProfilePicture(waha, "5511999990000")).resolves.toBe(
      "https://pic.example/1.jpg"
    );
    expect(method("getProfilePicture")).toHaveBeenCalledWith(
      SESSION,
      "5511999990000@c.us",
      false,
      expect.any(Number)
    );
  });

  it("foto ausente (null ou privacidade) devolve null sem lançar", async () => {
    method("getProfilePicture").mockResolvedValueOnce({ profilePictureURL: null });
    await expect(WhatsAppGateway.getProfilePicture(waha, "5511999990000")).resolves.toBeNull();

    method("getProfilePicture").mockResolvedValueOnce(null);
    await expect(WhatsAppGateway.getProfilePicture(waha, "5511999990000")).resolves.toBeNull();
  });

  it("404 devolve null; 422 de sessão continua lançando", async () => {
    method("getProfilePicture").mockRejectedValueOnce(httpError(404, { error: "x" }));
    await expect(WhatsAppGateway.getProfilePicture(waha, "5511999990000")).resolves.toBeNull();

    method("getProfilePicture").mockRejectedValueOnce(
      httpError(422, { error: "Session status is not as expected", status: "FAILED", expected: ["WORKING"] })
    );
    await expectGatewayError(
      WhatsAppGateway.getProfilePicture(waha, "5511999990000"),
      "WAHA_SESSION_NOT_WORKING"
    );
  });
});

describe("WhatsAppGateway.getGroup", () => {
  it("devolve id e subject; participants só quando pedido", async () => {
    method("getGroup").mockResolvedValue({ id: "120363@g.us", subject: "Equipe", participants: [] });
    method("getGroupParticipants").mockResolvedValue([
      { id: "5511999990000@c.us", pn: "5511999990000@c.us", role: "admin" }
    ]);

    const plain = await WhatsAppGateway.getGroup(waha, "120363");
    expect(plain).toEqual({ id: "120363@g.us", subject: "Equipe" });
    expect(method("getGroupParticipants")).not.toHaveBeenCalled();

    const full = await WhatsAppGateway.getGroup(waha, "120363", { withParticipants: true });
    expect(full.participants).toEqual([{ id: "5511999990000@c.us", role: "admin" }]);
  });
});

describe("WhatsAppGateway.getContacts / getAllContacts", () => {
  it("getContacts devolve página com limit/offset e hasMore", async () => {
    method("getContactsPage").mockResolvedValue([
      { id: { _serialized: "5511999990000@c.us" }, name: "Ana" },
      { id: "5511888880000@c.us", pushname: "Bia" }
    ]);

    const page = await WhatsAppGateway.getContacts(waha, { limit: 2, offset: 4 });

    expect(method("getContactsPage")).toHaveBeenCalledWith(SESSION, 2, 4, expect.any(Number));
    expect(page).toEqual({
      contacts: [
        { id: "5511999990000@c.us", name: "Ana" },
        { id: "5511888880000@c.us", name: "Bia" }
      ],
      limit: 2,
      offset: 4,
      hasMore: true
    });
  });

  it("getAllContacts percorre páginas até uma página incompleta", async () => {
    method("getContactsPage")
      .mockResolvedValueOnce([{ id: "1@c.us" }, { id: "2@c.us" }])
      .mockResolvedValueOnce([{ id: "3@c.us" }]);

    const all = await WhatsAppGateway.getAllContacts(waha, { pageSize: 2 });

    expect(all.map((c) => c.id)).toEqual(["1@c.us", "2@c.us", "3@c.us"]);
    expect(method("getContactsPage")).toHaveBeenCalledTimes(2);
    expect(method("getContactsPage").mock.calls[1][2]).toBe(2);
  });

  it("getAllContacts com lista vazia não repete a chamada", async () => {
    method("getContactsPage").mockResolvedValue([]);
    await expect(WhatsAppGateway.getAllContacts(waha)).resolves.toEqual([]);
    expect(method("getContactsPage")).toHaveBeenCalledTimes(1);
  });
});
