import { Op } from "sequelize";
import Contact from "../../../models/Contact";
import { WhatsAppGateway } from "../../WhatsAppGateway";
import ImportContactsService, { importFromWaha } from "../ImportContactsService";
import GetDefaultWhatsApp from "../../../helpers/GetDefaultWhatsApp";
import { getWbot } from "../../../libs/wbot";

jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), bulkCreate: jest.fn(), findOne: jest.fn() }
}));
jest.mock("../../../helpers/GetDefaultWhatsApp", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../libs/wbot", () => ({ getWbot: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() }
}));
jest.mock("../../BaileysServices/ShowBaileysService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../ContactServices/CreateContactService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../WahaServices/WahaSessionService", () => ({
  isWahaProvider: (whatsapp: { provider?: string }) => whatsapp.provider === "waha",
  requireWahaConnection: (whatsapp: { provider?: string } | null) => { if (!whatsapp || whatsapp.provider !== "waha") throw new Error("conexão legada: migre para WAHA"); }
}));
jest.mock("../../WhatsAppGateway", () => ({
  WhatsAppGateway: { getAllContacts: jest.fn() }
}));

const wa = { id: 12, companyId: 4, provider: "waha" };

const getAll = WhatsAppGateway.getAllContacts as unknown as jest.Mock;
const findAll = Contact.findAll as unknown as jest.Mock;
const bulkCreate = Contact.bulkCreate as unknown as jest.Mock;
const mockDefault = GetDefaultWhatsApp as unknown as jest.Mock;
const mockGetWbot = getWbot as unknown as jest.Mock;

const row = (number: string, name: string) => ({
  number,
  name,
  save: jest.fn().mockResolvedValue(undefined)
});

beforeEach(() => {
  getAll.mockReset();
  findAll.mockReset();
  bulkCreate.mockReset().mockResolvedValue([]);
  mockDefault.mockReset();
  mockGetWbot.mockReset();
});

describe("importFromWaha", () => {
  it("não sobrescreve nome real, preenche vazio, ignora name===number e filtra não-contatos", async () => {
    getAll.mockResolvedValue([
      { id: "5511999990000@c.us", name: "Novo Nome" }, // existente com nome real => não altera
      { id: "5511888880000@c.us", name: "Bia" }, // existente com nome vazio => preenche
      { id: "5511777770000@c.us", name: "5511777770000" }, // existente, name===number => não altera
      { id: "5511666660000@c.us", name: "Caio" }, // novo
      { id: "5511555550000@c.us", name: "5511555550000" }, // novo sem nome => usa número
      { id: "5511666660000@c.us", name: "Caio" }, // duplicado => dedup
      { id: "120363000000000000@g.us", name: "Grupo" }, // grupo => fora
      { id: "5511444440000@lid", name: "Lid" }, // @lid => fora
      { id: "status@broadcast", name: "" } // broadcast => fora
    ]);
    const existing999 = row("5511999990000", "Velho Real");
    const existing888 = row("5511888880000", "");
    const existing777 = row("5511777770000", "5511777770000");
    findAll.mockResolvedValue([existing999, existing888, existing777]);

    const result = await importFromWaha(wa as any, 4);

    expect(findAll).toHaveBeenCalledTimes(1);
    const where = findAll.mock.calls[0][0].where;
    expect(where.companyId).toBe(4);
    expect(where.number[Op.in]).toEqual([
      "5511999990000",
      "5511888880000",
      "5511777770000",
      "5511666660000",
      "5511555550000"
    ]);

    expect(existing999.save).not.toHaveBeenCalled();
    expect(existing999.name).toBe("Velho Real");
    expect(existing888.save).toHaveBeenCalledTimes(1);
    expect(existing888.name).toBe("Bia");
    expect(existing777.save).not.toHaveBeenCalled();

    expect(bulkCreate).toHaveBeenCalledTimes(1);
    expect(bulkCreate.mock.calls[0][0]).toEqual([
      { number: "5511666660000", name: "Caio", companyId: 4, isGroup: false },
      { number: "5511555550000", name: "5511555550000", companyId: 4, isGroup: false }
    ]);
    expect(bulkCreate.mock.calls[0][1]).toEqual({ ignoreDuplicates: true });

    expect(result).toEqual({ created: 2, updated: 1, skipped: 3 });
  });

  it("consulta existentes em lotes de 1000 números", async () => {
    const many = Array.from({ length: 1001 }, (_, i) => ({
      id: `55119${String(i).padStart(7, "0")}@c.us`,
      name: `C${i}`
    }));
    getAll.mockResolvedValue(many);
    findAll.mockResolvedValue([]);

    const result = await importFromWaha(wa as any, 4);

    expect(findAll).toHaveBeenCalledTimes(2);
    expect(bulkCreate).toHaveBeenCalledTimes(2);
    expect(result.created).toBe(1001);
  });
});

describe("ImportContactsService com provider WAHA", () => {
  it("usa importFromWaha e não toca o Baileys", async () => {
    mockDefault.mockResolvedValue(wa);
    getAll.mockResolvedValue([]);

    await ImportContactsService(4);

    expect(getAll).toHaveBeenCalledWith(wa);
    expect(mockGetWbot).not.toHaveBeenCalled();
  });
});
