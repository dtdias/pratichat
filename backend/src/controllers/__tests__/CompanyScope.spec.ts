import * as CompanyController from "../CompanyController";
import ShowCompanyService from "../../services/CompanyService/ShowCompanyService";
import UpdateSchedulesService from "../../services/CompanyService/UpdateSchedulesService";
import User from "../../models/User";

jest.mock("../../services/CompanyService/ShowCompanyService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../services/CompanyService/UpdateSchedulesService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../models/User", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));

const resMock = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const reqAs = (user: { id: number; profile: string; companyId: number }, id: string, body: any = {}) =>
  ({ user, params: { id }, body }) as any;

beforeEach(() => {
  jest.clearAllMocks();
  (ShowCompanyService as unknown as jest.Mock).mockResolvedValue({ id: 2, name: "Outra empresa", email: "x@y" });
  (UpdateSchedulesService as unknown as jest.Mock).mockResolvedValue({ id: 2 });
});

describe("GET /companies/:id: escopo da empresa", () => {
  it("atendente de outra empresa: 403, sem consultar a empresa", async () => {
    (User.findByPk as unknown as jest.Mock).mockResolvedValue({ id: 3, super: false });
    await expect(CompanyController.show(reqAs({ id: 3, profile: "user", companyId: 1 }, "2"), resMock())).rejects.toMatchObject({ statusCode: 403 });
    expect(ShowCompanyService).not.toHaveBeenCalled();
  });

  it("própria empresa: 200", async () => {
    (User.findByPk as unknown as jest.Mock).mockResolvedValue({ id: 3, super: false });
    const res = resMock();
    await CompanyController.show(reqAs({ id: 3, profile: "user", companyId: 2 }, "2"), res);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("super: qualquer empresa", async () => {
    (User.findByPk as unknown as jest.Mock).mockResolvedValue({ id: 1, super: true });
    const res = resMock();
    await CompanyController.show(reqAs({ id: 1, profile: "admin", companyId: 1 }, "2"), res);
    expect(res.status).toHaveBeenCalledWith(200);
  });
});

describe("PUT /companies/:id/schedules: escopo da empresa (rota já exige admin/super)", () => {
  it("admin de outra empresa: 403, sem gravar", async () => {
    (User.findByPk as unknown as jest.Mock).mockResolvedValue({ id: 2, super: false });
    await expect(CompanyController.updateSchedules(reqAs({ id: 2, profile: "admin", companyId: 1 }, "2", { schedules: [] }), resMock())).rejects.toMatchObject({ statusCode: 403 });
    expect(UpdateSchedulesService).not.toHaveBeenCalled();
  });

  it("admin da própria empresa: grava", async () => {
    (User.findByPk as unknown as jest.Mock).mockResolvedValue({ id: 2, super: false });
    const res = resMock();
    await CompanyController.updateSchedules(reqAs({ id: 2, profile: "admin", companyId: 2 }, "2", { schedules: [] }), res);
    expect(UpdateSchedulesService).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
