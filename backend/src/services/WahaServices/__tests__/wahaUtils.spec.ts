import {
  getWahaChatId,
  getWahaSessionName,
  mapWahaStatus
} from "../WahaUtils";

describe("WAHA provider contracts", () => {
  it("creates stable session names per company and connection", () => {
    expect(getWahaSessionName({ companyId: 4, id: 12 })).toBe("pratichat-4-12");
  });

  it("normalizes direct and group chat identifiers", () => {
    expect(getWahaChatId("+55 (11) 99999-0000")).toBe("5511999990000@c.us");
    expect(getWahaChatId("5511999990000@s.whatsapp.net")).toBe("5511999990000@c.us");
  });

  it("preserves complete group and lid identifiers (legacy hyphen ids included)", () => {
    expect(getWahaChatId("12345-678@g.us", true)).toBe("12345-678@g.us");
    expect(getWahaChatId("5511999990000-1600000000@g.us")).toBe("5511999990000-1600000000@g.us");
    expect(getWahaChatId("120363000000000000@g.us")).toBe("120363000000000000@g.us");
    expect(getWahaChatId("123456789@lid")).toBe("123456789@lid");
  });

  it("builds group ids from bare numbers only when isGroup is set", () => {
    expect(getWahaChatId("120363000000000000", true)).toBe("120363000000000000@g.us");
    expect(getWahaChatId("5511999990000")).toBe("5511999990000@c.us");
  });

  it("maps WAHA lifecycle states to existing UI states", () => {
    expect(mapWahaStatus("WORKING")).toBe("CONNECTED");
    expect(mapWahaStatus("SCAN_QR_CODE")).toBe("qrcode");
    expect(mapWahaStatus("STARTING")).toBe("OPENING");
    expect(mapWahaStatus("STOPPED")).toBe("DISCONNECTED");
    expect(mapWahaStatus("FAILED")).toBe("DISCONNECTED");
  });
});
