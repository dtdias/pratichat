import Whatsapp from "../../models/Whatsapp";
import { getWahaSessionName } from "./WahaUtils";

/**
 * Índice das conexões WAHA pelo nome da sessão (pratichat-{companyId}-{id}).
 * Evita o findAll de todas as conexões a cada webhook. Recarrega quando o cache
 * expira (TTL) ou quando a sessão não está no índice (conexão nova).
 * Cache negativo: sessão desconhecida fica marcada por NEGATIVE_TTL_MS (5 s), para
 * que um WAHA com sessão órfã não force um findAll a cada evento.
 */

const TTL_MS = Number(process.env.WAHA_CONNECTION_INDEX_TTL_MS || 30000);
const NEGATIVE_TTL_MS = Number(process.env.WAHA_CONNECTION_NEGATIVE_TTL_MS || 5000);

let index: { at: number; byName: Map<string, Whatsapp> } | null = null;
const negative = new Map<string, number>();

const load = async (): Promise<Map<string, Whatsapp>> => {
  const all = await Whatsapp.findAll({ where: { provider: "waha" } });
  const byName = new Map<string, Whatsapp>();
  all.forEach(w => byName.set(getWahaSessionName(w), w));
  index = { at: Date.now(), byName };
  return byName;
};

export const findWahaConnectionBySession = async (session: string): Promise<Whatsapp | undefined> => {
  if (index && Date.now() - index.at < TTL_MS) {
    const hit = index.byName.get(session);
    if (hit) return hit;
  }
  const missUntil = negative.get(session);
  if (missUntil !== undefined && Date.now() < missUntil) {
    return undefined;
  }
  const byName = await load();
  const found = byName.get(session);
  if (!found) {
    negative.set(session, Date.now() + NEGATIVE_TTL_MS);
  } else {
    negative.delete(session);
  }
  return found;
};

export const invalidateWahaConnectionIndex = (): void => {
  index = null;
  negative.clear();
};
