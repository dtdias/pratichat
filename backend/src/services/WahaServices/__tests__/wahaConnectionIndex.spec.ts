import Whatsapp from "../../../models/Whatsapp";
import { findWahaConnectionBySession, invalidateWahaConnectionIndex } from "../wahaConnectionIndex";

jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

const findAll = Whatsapp.findAll as unknown as jest.Mock;
const conn1 = { id: 12, companyId: 4, provider: "waha" };
const conn2 = { id: 13, companyId: 5, provider: "waha" };

let now = 1_000_000;
const dateSpy = jest.spyOn(Date, "now").mockImplementation(() => now);

beforeEach(() => {
  invalidateWahaConnectionIndex();
  now = 1_000_000;
  findAll.mockReset().mockResolvedValue([conn1, conn2]);
});

afterAll(() => {
  dateSpy.mockRestore();
});

describe("índice de conexões WAHA por nome de sessão", () => {
  it("resolve pelo nome pratichat-{companyId}-{id}", async () => {
    expect(await findWahaConnectionBySession("pratichat-4-12")).toBe(conn1);
    expect(await findWahaConnectionBySession("pratichat-5-13")).toBe(conn2);
  });

  it("não consulta o banco a cada evento: um findAll para várias buscas dentro do TTL", async () => {
    await findWahaConnectionBySession("pratichat-4-12");
    await findWahaConnectionBySession("pratichat-5-13");
    await findWahaConnectionBySession("pratichat-4-12");
    expect(findAll).toHaveBeenCalledTimes(1);
    expect(findAll).toHaveBeenCalledWith({ where: { provider: "waha" } });
  });

  it("sessão desconhecida recarrega uma vez e fica em cache negativo por 5 s", async () => {
    await findWahaConnectionBySession("pratichat-4-12");
    expect(await findWahaConnectionBySession("pratichat-9-99")).toBeUndefined();
    expect(findAll).toHaveBeenCalledTimes(2);

    // dentro dos 5 s: não consulta de novo
    now += 4000;
    expect(await findWahaConnectionBySession("pratichat-9-99")).toBeUndefined();
    expect(findAll).toHaveBeenCalledTimes(2);

    // passados os 5 s: consulta de novo (a conexão pode ter sido criada)
    now += 1500;
    findAll.mockResolvedValueOnce([conn1, conn2, { id: 99, companyId: 9, provider: "waha" }]);
    expect((await findWahaConnectionBySession("pratichat-9-99"))?.id).toBe(99);
    expect(findAll).toHaveBeenCalledTimes(3);
  });

  it("invalidate força nova leitura", async () => {
    await findWahaConnectionBySession("pratichat-4-12");
    invalidateWahaConnectionIndex();
    await findWahaConnectionBySession("pratichat-4-12");
    expect(findAll).toHaveBeenCalledTimes(2);
  });
});
