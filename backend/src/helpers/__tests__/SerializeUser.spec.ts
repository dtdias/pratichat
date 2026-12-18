import { publicCompany, SerializeUser } from "../SerializeUser";

const ASAAS = "TEST-ASAAS-serializer-nao-vazar-1a";
const MK_SECRET = "TEST-MK-SECRET-serializer-nao-vazar-2b";
const IXC = "TEST-IXC-serializer-nao-vazar-3c";

// empresa como o Sequelize devolve no login (com Setting incluído): instância com toJSON
const companyWithSettings = () => {
  const settings = [
    { id: 1, key: "asaas", value: ASAAS, companyId: 1 },
    { id: 2, key: "clientsecretmkauth", value: MK_SECRET, companyId: 1 },
    { id: 3, key: "tokenixc", value: IXC, companyId: 1 },
    { id: 4, key: "clientidmkauth", value: "", companyId: 1 },
    { id: 5, key: "campaignsEnabled", value: "true", companyId: 1 },
    { id: 6, key: "scheduleType", value: "company", companyId: 1 }
  ];
  return {
    id: 1,
    name: "Empresa E2E",
    dueDate: "2027-01-01",
    settings,
    toJSON() {
      return { id: this.id, name: this.name, dueDate: this.dueDate, settings: this.settings.map(s => ({ ...s })) };
    }
  };
};

const userWith = (profile: string, company: any) => ({
  id: 7,
  name: "Usuário E2E",
  email: "u@exemplo.test",
  profile,
  companyId: 1,
  super: false,
  queues: [{ id: 2, name: "Suporte" }],
  allTicket: "disabled",
  company
});

describe("SerializeUser: credenciais da empresa nunca saem no usuário (login/refresh/criação)", () => {
  it("atendente: company.settings sem valor de credencial, com configured; chaves comuns intactas", async () => {
    const out = await SerializeUser(userWith("user", companyWithSettings()) as any);
    const settings = out.company!.settings as any[];
    expect(settings.find(s => s.key === "asaas")).toMatchObject({ value: "", configured: true });
    expect(settings.find(s => s.key === "clientsecretmkauth")).toMatchObject({ value: "", configured: true });
    expect(settings.find(s => s.key === "tokenixc")).toMatchObject({ value: "", configured: true });
    expect(settings.find(s => s.key === "clientidmkauth")).toMatchObject({ value: "", configured: false });
    expect(settings.find(s => s.key === "campaignsEnabled")).toMatchObject({ value: "true" });
    expect(settings.find(s => s.key === "scheduleType")).toMatchObject({ value: "company" });
    expect(JSON.stringify(out)).not.toContain(ASAAS);
    expect(JSON.stringify(out)).not.toContain(MK_SECRET);
    expect(JSON.stringify(out)).not.toContain(IXC);
  });

  it("admin: mesma máscara no login (o admin lê credenciais em GET /settings, não no login)", async () => {
    const out = await SerializeUser(userWith("admin", companyWithSettings()) as any);
    expect(JSON.stringify(out)).not.toContain(ASAAS);
    expect(JSON.stringify(out)).not.toContain(MK_SECRET);
  });

  it("demais campos do usuário e da empresa seguem como estão", async () => {
    const out = await SerializeUser(userWith("user", companyWithSettings()) as any);
    expect(out).toMatchObject({ id: 7, name: "Usuário E2E", email: "u@exemplo.test", profile: "user", companyId: 1, super: false, allTicket: "disabled" });
    expect(out.queues).toEqual([{ id: 2, name: "Suporte" }]);
    expect(out.company).toMatchObject({ id: 1, name: "Empresa E2E", dueDate: "2027-01-01" });
  });

  it("usuário sem empresa (company null): company null", async () => {
    const out = await SerializeUser(userWith("user", null) as any);
    expect(out.company).toBeNull();
  });

  it("empresa sem settings carregados: sem campo settings (nada a mascarar)", () => {
    expect(publicCompany({ id: 1, name: "X", toJSON() { return { id: 1, name: "X" }; } } as any)).toEqual({ id: 1, name: "X" });
  });

  it("publicCompany aceita objeto simples (sem toJSON) e mascara do mesmo jeito", () => {
    const out = publicCompany({ id: 1, settings: [{ key: "asaas", value: ASAAS }] } as any);
    expect(out!.settings[0]).toEqual({ key: "asaas", value: "", configured: true });
    expect(JSON.stringify(out)).not.toContain(ASAAS);
  });
});
