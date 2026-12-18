import * as SettingController from "../SettingController";
import ListSettingsService from "../../services/SettingServices/ListSettingsService";
import UpdateSettingService from "../../services/SettingServices/UpdateSettingService";
import { getIO } from "../../libs/socket";
import { toPublicSetting } from "../../services/SettingServices/sensitiveSettings";

const SECRET_ASAAS = "TEST-ASAAS-nao-vazar-7c1";
const SECRET_MK = "TEST-MK-SECRET-nao-vazar-9d2";

jest.mock("../../services/SettingServices/ListSettingsService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/SettingServices/UpdateSettingService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../libs/socket", () => ({ getIO: jest.fn() }));

// instância "fake" com toJSON (como o Sequelize devolve)
const row = (key: string, value: string) => ({ key, value, companyId: 1, id: 1, toJSON() { return { id: 1, key, value, companyId: 1 }; } });

const rows = () => [
  row("scheduleType", "company"),
  row("userRating", "enabled"),
  row("asaas", SECRET_ASAAS),
  row("clientsecretmkauth", SECRET_MK),
  row("clientidmkauth", "TEST-MK-ID"),
  row("tokenixc", ""),
  row("ipmkauth", "https://mk.exemplo.test")
];

const reqAs = (profile: string) => ({ user: { companyId: 1, profile } }) as any;
const resMock = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

beforeEach(() => {
  jest.clearAllMocks();
  (ListSettingsService as unknown as jest.Mock).mockResolvedValue(rows());
});

describe("GET /settings: admin vê tudo, atendente recebe credenciais mascaradas", () => {
  it("admin: valores completos (inclusive asaas e clientsecretmkauth)", async () => {
    const res = resMock();
    await SettingController.index(reqAs("admin"), res);
    const body = res.json.mock.calls[0][0];
    expect(body.find((s: any) => s.key === "asaas").value).toBe(SECRET_ASAAS);
    expect(body.find((s: any) => s.key === "clientsecretmkauth").value).toBe(SECRET_MK);
    expect(body.find((s: any) => s.key === "clientsecretmkauth").configured).toBeUndefined();
  });

  it("atendente (user): credenciais sem valor e com configured sim/não", async () => {
    const res = resMock();
    await SettingController.index(reqAs("user"), res);
    const body = res.json.mock.calls[0][0];
    const asaas = body.find((s: any) => s.key === "asaas");
    expect(asaas).toMatchObject({ value: "", configured: true });
    const secret = body.find((s: any) => s.key === "clientsecretmkauth");
    expect(secret).toMatchObject({ value: "", configured: true });
    const tokenixc = body.find((s: any) => s.key === "tokenixc");
    expect(tokenixc).toMatchObject({ value: "", configured: false });
    expect(JSON.stringify(body)).not.toContain(SECRET_ASAAS);
    expect(JSON.stringify(body)).not.toContain(SECRET_MK);
  });

  it("atendente: configurações de comportamento seguem com o valor (quem consome precisa)", async () => {
    const res = resMock();
    await SettingController.index(reqAs("user"), res);
    const body = res.json.mock.calls[0][0];
    expect(body.find((s: any) => s.key === "scheduleType").value).toBe("company");
    expect(body.find((s: any) => s.key === "userRating").value).toBe("enabled");
    expect(body.find((s: any) => s.key === "ipmkauth").value).toBe("https://mk.exemplo.test");
    expect(body.find((s: any) => s.key === "scheduleType").configured).toBeUndefined();
  });

  it("supervisor também recebe mascarado (só admin vê o valor)", async () => {
    const res = resMock();
    await SettingController.index(reqAs("supervisor"), res);
    const body = res.json.mock.calls[0][0];
    expect(body.find((s: any) => s.key === "asaas").value).toBe("");
  });
});

describe("PUT /settings: broadcast por socket sem o valor da credencial", () => {
  it("admin grava e recebe o valor na resposta, mas o broadcast sai sem o segredo", async () => {
    (UpdateSettingService as unknown as jest.Mock).mockResolvedValue(row("asaas", SECRET_ASAAS));
    const emit = jest.fn();
    (getIO as unknown as jest.Mock).mockReturnValue({ to: () => ({ emit }) });
    const res = resMock();
    await SettingController.update({ user: { companyId: 1, profile: "admin" }, params: { settingKey: "asaas" }, body: { value: SECRET_ASAAS } } as any, res);
    expect(res.json.mock.calls[0][0].value).toBe(SECRET_ASAAS);
    const payload = emit.mock.calls[0][1];
    expect(payload.setting).toMatchObject({ key: "asaas", value: "", configured: true });
    expect(JSON.stringify(emit.mock.calls)).not.toContain(SECRET_ASAAS);
  });

  it("atendente não grava (403)", async () => {
    await expect(
      SettingController.update({ user: { companyId: 1, profile: "user" }, params: { settingKey: "asaas" }, body: { value: "x" } } as any, resMock())
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("toPublicSetting", () => {
  it("chave não sensível sai como está; sensível sem valor vira configured false", () => {
    expect(toPublicSetting({ key: "sendGreetingAccepted", value: "enabled" } as any)).toEqual({ key: "sendGreetingAccepted", value: "enabled" });
    expect(toPublicSetting({ key: "asaas", value: "" } as any)).toEqual({ key: "asaas", value: "", configured: false });
  });
});
