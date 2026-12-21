import { Request, Response } from "express";
import ShowWhatsAppService from "../services/WhatsappService/ShowWhatsAppService";
import UpdateWhatsAppService from "../services/WhatsappService/UpdateWhatsAppService";
import {
  requireWahaConnection,
  resetWahaSession,
  stopWahaSession
} from "../services/WahaServices/WahaSessionService";

// Etapa 4: sessão só pelo WAHA. Conexão legada (não WAHA) → erro "conexão legada: migre para WAHA".

const store = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);
  requireWahaConnection(whatsapp);
  await resetWahaSession(whatsapp);
  return res.status(200).json({ message: "Starting session." });
};

const update = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;

  const { whatsapp } = await UpdateWhatsAppService({
    whatsappId,
    companyId,
    whatsappData: { session: "" }
  });

  requireWahaConnection(whatsapp);
  await resetWahaSession(whatsapp);
  return res.status(200).json({ message: "Starting session." });
};

// "Desconectar" WAHA: stopWahaSession (stopSession + status DISCONNECTED + evento). Não há logout novo.
const remove = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;
  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  requireWahaConnection(whatsapp);
  await stopWahaSession(whatsapp);

  return res.status(200).json({ message: "Session disconnected." });
};

export default { store, remove, update };
