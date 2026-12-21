import { Request, Response, NextFunction } from "express";
import AppError from "../errors/AppError";
import User from "../models/User";

/**
 * Escritas de prompts, integrações de fila e conexões WhatsApp: só admin (perfil "admin") ou super.
 * Perfil vem do JWT (isAuth). Super é checado no banco, porque o token não carrega a flag.
 * Demais perfis (user, supervisor) recebem 403 ERR_NO_PERMISSION.
 */
const isAdminOrSuper = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  if (req.user?.profile === "admin") return next();

  const user = await User.findByPk(req.user?.id, { attributes: ["id", "super"] });
  if (user?.super) return next();

  throw new AppError("ERR_NO_PERMISSION", 403);
};

export default isAdminOrSuper;
