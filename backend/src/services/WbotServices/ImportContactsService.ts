import * as Sentry from "@sentry/node";
import { Op } from "sequelize";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { requireWahaConnection } from "../WahaServices/WahaSessionService";
import { WhatsAppGateway } from "../WhatsAppGateway";

const WAHA_DB_CHUNK = 1000;

export interface WahaImportResult {
  created: number;
  updated: number;
  skipped: number;
}

/**
 * Importa contatos individuais do WAHA (/api/contacts/all, paginado).
 * - Fica de fora: grupos, broadcast e ids @lid (o número não é telefone).
 * - Nome real existente nunca é sobrescrito; só preenche se vazio ou igual ao número.
 * - name === number vem do WAHA como "sem nome": não é gravado como nome.
 * - Lotes: uma consulta por lote para os números existentes, bulkCreate para novos,
 *   save só nos contatos que mudam.
 * Não grava arquivos de debug.
 */
export const importFromWaha = async (
  whatsapp: Whatsapp,
  companyId: number
): Promise<WahaImportResult> => {
  const contacts = await WhatsAppGateway.getAllContacts(whatsapp);

  const candidates = new Map<string, string | null>();
  let skipped = 0;
  for (const { id, name } of contacts) {
    if (!id.endsWith("@c.us")) {
      skipped += 1;
      continue;
    }
    const number = id.replace(/\D/g, "");
    if (!number) {
      skipped += 1;
      continue;
    }
    const realName = name && name !== number ? name : null;
    candidates.set(number, realName);
  }

  const numbers = [...candidates.keys()];
  const existingByNumber = new Map<string, Contact>();
  for (let i = 0; i < numbers.length; i += WAHA_DB_CHUNK) {
    const rows = await Contact.findAll({
      where: { companyId, number: { [Op.in]: numbers.slice(i, i + WAHA_DB_CHUNK) } }
    });
    rows.forEach(row => existingByNumber.set(row.number, row));
  }

  const toCreate: Array<{ number: string; name: string; companyId: number; isGroup: boolean }> = [];
  let updated = 0;

  for (const [number, name] of candidates) {
    const existing = existingByNumber.get(number);
    if (!existing) {
      toCreate.push({ number, name: name ?? number, companyId, isGroup: false });
      continue;
    }
    const hasRealName = Boolean(existing.name) && existing.name !== existing.number;
    if (!hasRealName && name) {
      existing.name = name;
      await existing.save();
      updated += 1;
    }
  }

  for (let i = 0; i < toCreate.length; i += WAHA_DB_CHUNK) {
    try {
      await Contact.bulkCreate(toCreate.slice(i, i + WAHA_DB_CHUNK), { ignoreDuplicates: true });
    } catch (error) {
      Sentry.captureException(error);
      logger.warn(`Could not bulk import WAHA contacts. Err: ${error}`);
    }
  }

  return { created: toCreate.length, updated, skipped };
};

/** Importação de contatos da conexão padrão: só WAHA (etapa 4). Legado → "conexão legada: migre para WAHA". */
const ImportContactsService = async (companyId: number): Promise<void> => {
  const defaultWhatsapp = await GetDefaultWhatsApp(companyId);
  requireWahaConnection(defaultWhatsapp);
  await importFromWaha(defaultWhatsapp, companyId);
};

export default ImportContactsService;
