import { StartWhatsAppSession } from "../StartWhatsAppSession";
import { getIO, wrapEmitter } from "../../../libs/socket";

const TOKEN = "TEST-WPP-TOKEN-nao-vazar-w1";
const SESSION = "TEST-BAILEYS-CREDS-nao-vazar-w2";

jest.mock("../../../libs/socket", () => {
  const actual = jest.requireActual("../../../libs/socket");
  return { ...actual, getIO: jest.fn() };
});
// baileys não é carregado: initWASocket falha de propósito, depois do emit inicial
jest.mock("../../../libs/wbot", () => ({ initWASocket: jest.fn(async () => { throw new Error("sem rede no teste"); }) }));
jest.mock("../wbotMessageListener", () => ({ wbotMessageListener: jest.fn() }));
jest.mock("../wbotMonitor", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../WahaServices/WahaSessionService", () => ({
  isWahaProvider: jest.fn(() => false),
  startWahaSession: jest.fn()
}));

describe("StartWhatsAppSession: evento whatsappSession sem token nem credencial", () => {
  it("emite a sessão com token e session vazios (configured true), qrcode preservado", async () => {
    const sent: any[] = [];
    const fake: any = {
      to: () => ({ emit: (event: string, payload: any) => sent.push({ event, payload }) }),
      emit: (event: string, payload: any) => sent.push({ event, payload })
    };
    (getIO as jest.Mock).mockReturnValue(wrapEmitter(fake));

    const whatsapp: any = {
      id: 7,
      companyId: 1,
      provider: "stable",
      token: TOKEN,
      session: SESSION,
      qrcode: "QR-TESTE",
      update: jest.fn(async function (this: any, patch: any) { Object.assign(this, patch); }),
      toJSON() { return { id: 7, companyId: 1, provider: "stable", token: TOKEN, session: SESSION, qrcode: "QR-TESTE" }; }
    };

    await StartWhatsAppSession(whatsapp, 1);

    const evt = sent.find(e => e.event === "whatsappSession");
    expect(evt).toBeDefined();
    expect(evt.payload.action).toBe("update");
    expect(evt.payload.session).toMatchObject({ id: 7, token: "", tokenConfigured: true, session: "", sessionConfigured: true, qrcode: "QR-TESTE" });
    const text = JSON.stringify(sent);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(SESSION);
  });
});
