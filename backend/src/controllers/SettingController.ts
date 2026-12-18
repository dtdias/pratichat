import { Request, Response } from "express";

import { getIO } from "../libs/socket";
import AppError from "../errors/AppError";

import UpdateSettingService from "../services/SettingServices/UpdateSettingService";
import ListSettingsService from "../services/SettingServices/ListSettingsService";
import { toPublicSetting } from "../services/SettingServices/sensitiveSettings";

/**
 * GET /settings: admin recebe tudo. Demais perfis recebem as credenciais sem valor (value "" e
 * configured true/false): a tela de Configurações é só admin e o resto do sistema não precisa do segredo.
 */
export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;

  const settings = await ListSettingsService({ companyId });

  if (profile === "admin") {
    return res.status(200).json(settings);
  }
  return res.status(200).json((settings ?? []).map(setting => toPublicSetting(setting as any)));
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const { settingKey: key } = req.params;
  const { value } = req.body;
  const { companyId } = req.user;

  const setting = await UpdateSettingService({
    key,
    value,
    companyId
  });

  // o broadcast vai para todos os sockets da empresa: credencial sai sem valor
  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-settings`, {
    action: "update",
    setting: toPublicSetting(setting as any)
  });

  return res.status(200).json(setting);
};
