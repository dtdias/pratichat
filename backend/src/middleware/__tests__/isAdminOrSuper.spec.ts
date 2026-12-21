import isAdminOrSuper from "../isAdminOrSuper";
import User from "../../models/User";
import AppError from "../../errors/AppError";

jest.mock("../../models/User", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));

const run = async (user: any, dbSuper: boolean | null) => {
  (User.findByPk as unknown as jest.Mock).mockResolvedValue(dbSuper === null ? null : { super: dbSuper });
  const next = jest.fn();
  let error: any = null;
  try {
    await isAdminOrSuper({ user } as any, {} as any, next);
  } catch (e) {
    error = e;
  }
  return { next, error };
};

beforeEach(() => jest.clearAllMocks());

describe("isAdminOrSuper: escritas de prompt/integração/conexão só admin ou super", () => {
  it("admin passa", async () => {
    const { next, error } = await run({ id: 2, profile: "admin", companyId: 1 }, false);
    expect(next).toHaveBeenCalledTimes(1);
    expect(error).toBeNull();
  });

  it("atendente (user) recebe 403 ERR_NO_PERMISSION", async () => {
    const { next, error } = await run({ id: 3, profile: "user", companyId: 1 }, false);
    expect(next).not.toHaveBeenCalled();
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(403);
    expect(error.message).toBe("ERR_NO_PERMISSION");
  });

  it("supervisor recebe 403 (decisão: só admin + super)", async () => {
    const { error } = await run({ id: 4, profile: "supervisor", companyId: 1 }, false);
    expect(error.statusCode).toBe(403);
  });

  it("super com perfil não-admin passa (checado no banco)", async () => {
    const { next, error } = await run({ id: 5, profile: "user", companyId: 1 }, true);
    expect(next).toHaveBeenCalledTimes(1);
    expect(error).toBeNull();
  });

  it("usuário inexistente no banco: 403", async () => {
    const { error } = await run({ id: 6, profile: "user", companyId: 1 }, null);
    expect(error.statusCode).toBe(403);
  });
});
