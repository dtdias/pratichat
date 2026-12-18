import Queue from "../models/Queue";
import Company from "../models/Company";
import User from "../models/User";
import { toPublicSetting } from "../services/SettingServices/sensitiveSettings";

/**
 * Empresa como sai no usuário (login, refresh, criação): os settings passam pela máscara de credenciais
 * (toPublicSetting). Para TODOS os perfis: o frontend usa, a partir do login, só `campaignsEnabled` (não
 * sensível); credenciais saem somente em GET /settings, e só para admin.
 */
export const publicCompany = (company: Company | null | undefined): Record<string, any> | null => {
  if (!company) return null;
  const plain: Record<string, any> = typeof (company as any).toJSON === "function" ? (company as any).toJSON() : { ...company };
  if (Array.isArray(plain.settings)) {
    plain.settings = plain.settings.map((setting: any) => toPublicSetting(setting));
  }
  return plain;
};

interface SerializedUser {
  id: number;
  name: string;
  email: string;
  profile: string;
  companyId: number;
  company: Record<string, any> | null;
  super: boolean;
  queues: Queue[];
  allTicket: string;
}

export const SerializeUser = async (user: User): Promise<SerializedUser> => {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    profile: user.profile,
    companyId: user.companyId,
    company: publicCompany(user.company),
    super: user.super,
    queues: user.queues,
    allTicket: user.allTicket,
  };
};
