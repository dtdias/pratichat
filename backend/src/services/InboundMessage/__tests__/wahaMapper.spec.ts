import { mapWahaAck, mapWahaCall, mapWahaEdit, mapWahaMessage, mediaTypeFromMime } from "../wahaMapper";

const base = {
  id: "MSG1",
  timestamp: 1700000000,
  from: "5511999990000@c.us",
  fromMe: false,
  to: "5511888880000@c.us",
  body: "oi",
  hasMedia: false,
  ack: 0
};

describe("mapWahaMessage: texto e identificação", () => {
  it("mensagem recebida em chat privado", () => {
    const m = mapWahaMessage(base)!;
    expect(m.chatId).toBe("5511999990000@c.us");
    expect(m.fromMe).toBe(false);
    expect(m.isGroup).toBe(false);
    expect(m.mediaType).toBeNull();
    expect(m.body).toBe("oi");
    expect(m.ack).toBe(1);
  });

  it("mensagem enviada por mim usa o destinatário (to) como chat", () => {
    const m = mapWahaMessage({ ...base, fromMe: true, from: "5511888880000@c.us", to: "5511999990000@c.us" })!;
    expect(m.chatId).toBe("5511999990000@c.us");
    expect(m.fromMe).toBe(true);
  });

  it("grupo: chat é o JID do grupo, autor vem de participant, nome de pushName", () => {
    const m = mapWahaMessage({
      ...base,
      from: "120363000000000000@g.us",
      participant: "5511999990000@c.us",
      _data: { Info: { PushName: "Ana" } }
    })!;
    expect(m.isGroup).toBe(true);
    expect(m.chatId).toBe("120363000000000000@g.us");
    expect(m.participant).toBe("5511999990000@c.us");
    expect(m.pushName).toBe("Ana");
  });

  it("grupo com id legado com hífen é preservado", () => {
    const m = mapWahaMessage({ ...base, from: "5511999990000-1600000000@g.us" })!;
    expect(m.chatId).toBe("5511999990000-1600000000@g.us");
    expect(m.isGroup).toBe(true);
  });

  it("@lid usa o número real do SenderAlt", () => {
    const m = mapWahaMessage({
      ...base,
      from: "123456789@lid",
      _data: { Info: { SenderAlt: "5511999990000@s.whatsapp.net" } }
    })!;
    expect(m.chatId).toBe("5511999990000@c.us");
  });

  it("citação: quotedId vem de replyTo; sem replyTo é null", () => {
    expect(mapWahaMessage({ ...base, replyTo: { id: "QUOTED" } })!.quotedId).toBe("QUOTED");
    expect(mapWahaMessage(base)!.quotedId).toBeNull();
  });

  it("sem id ou sem chat não mapeia", () => {
    expect(mapWahaMessage({ ...base, id: undefined })).toBeNull();
    expect(mapWahaMessage({ id: "X", fromMe: false })).toBeNull();
  });
});

describe("mapWahaMessage: mídia", () => {
  const media = (mimetype: string, filename = "arq") => ({
    ...base,
    hasMedia: true,
    media: { url: "http://localhost:3000/files/x", mimetype, filename }
  });

  it.each([
    ["image/jpeg", "image"],
    ["video/mp4", "video"],
    ["audio/ogg; codecs=opus", "audio"],
    ["application/pdf", "application"]
  ])("mimetype %s vira mediaType %s", (mimetype, expected) => {
    const m = mapWahaMessage(media(mimetype))!;
    expect(m.mediaType).toBe(expected);
    expect(m.hasMedia).toBe(true);
    expect(m.media?.url).toBe("http://localhost:3000/files/x");
  });

  it("mediaTypeFromMime: desconhecido cai em application", () => {
    expect(mediaTypeFromMime(undefined)).toBe("application");
    expect(mediaTypeFromMime("text/plain")).toBe("application");
  });

  it("sticker: stickerMessage com body 'sticker' quando vazio", () => {
    const m = mapWahaMessage({
      ...media("image/webp"),
      body: "",
      _data: { message: { stickerMessage: {} } }
    })!;
    expect(m.mediaType).toBe("stickerMessage");
    expect(m.body).toBe("sticker");
  });

  it("mídia sem url: mediaType preservado, sem media", () => {
    const m = mapWahaMessage({ ...base, hasMedia: true, media: { mimetype: "image/png" } })!;
    expect(m.mediaType).toBe("image");
    expect(m.media).toBeUndefined();
  });
});

describe("mapWahaMessage: localização e vCard", () => {
  it("localização: locationMessage com corpo em 'partes separadas por |' (formato do frontend)", () => {
    const m = mapWahaMessage({ ...base, location: { latitude: -23.5, longitude: -46.6, name: "Sé" } })!;
    expect(m.mediaType).toBe("locationMessage");
    expect(m.location).toEqual({ latitude: "-23.5", longitude: "-46.6", name: "Sé", address: undefined });
    expect(m.body.split("|").length).toBeGreaterThanOrEqual(2);
    expect(m.body).toContain("maps.google.com/maps?q=-23.5%2C-46.6");
  });

  it("vCard único: contactMessage com o vcard como corpo", () => {
    const vcard = "BEGIN:VCARD\nFN:Ana\nEND:VCARD";
    const m = mapWahaMessage({ ...base, vCards: [vcard] })!;
    expect(m.mediaType).toBe("contactMessage");
    expect(m.body).toBe(vcard);
    expect(m.vcards).toEqual([vcard]);
  });

  it("vários vCards: contactsArrayMessage", () => {
    const m = mapWahaMessage({ ...base, vCards: ["A", "B"] })!;
    expect(m.mediaType).toBe("contactsArrayMessage");
    expect(m.body).toBe("varios contatos");
    expect(m.vcards).toHaveLength(2);
  });
});

describe("mapAck / edição / chamada", () => {
  it("mapWahaAck segue a tabela do pipeline anterior", () => {
    expect([undefined, -1, 0, 1, 2, 3, 4].map(a => mapWahaAck(a as any))).toEqual([0, 1, 1, 2, 3, 4, 4]);
  });

  it("edição aponta para a mensagem original (editedMessageId)", () => {
    const e = mapWahaEdit({ id: "NEW", editedMessageId: "ORIG", body: "novo texto", from: "5511999990000@c.us", fromMe: false })!;
    expect(e.targetId).toBe("ORIG");
    expect(e.body).toBe("novo texto");
    expect(e.chatId).toBe("5511999990000@c.us");
  });

  it("edição sem editedMessageId usa o id do evento", () => {
    expect(mapWahaEdit({ id: "SAME", body: "x", from: "5511999990000@c.us" })!.targetId).toBe("SAME");
  });

  it("chamada: normaliza o remetente e mantém vídeo/grupo", () => {
    const c = mapWahaCall({ id: "CALL1", from: "5511999990000@s.whatsapp.net", isVideo: true, isGroup: false, timestamp: 1 })!;
    expect(c).toMatchObject({ id: "CALL1", from: "5511999990000@c.us", isVideo: true, isGroup: false });
  });

  it("chamada sem from não mapeia", () => {
    expect(mapWahaCall({ id: "CALL1" })).toBeNull();
  });
});
