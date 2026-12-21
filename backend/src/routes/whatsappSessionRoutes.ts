import { Router } from "express";
import isAuth from "../middleware/isAuth";
import isAdminOrSuper from "../middleware/isAdminOrSuper";

import WhatsAppSessionController from "../controllers/WhatsAppSessionController";

const whatsappSessionRoutes = Router();

// iniciar/reiniciar/desconectar a conexão WhatsApp: mesma regra das escritas de /whatsapp
whatsappSessionRoutes.post(
  "/whatsappsession/:whatsappId",
  isAuth,
  isAdminOrSuper,
  WhatsAppSessionController.store
);

whatsappSessionRoutes.put(
  "/whatsappsession/:whatsappId",
  isAuth,
  isAdminOrSuper,
  WhatsAppSessionController.update
);

whatsappSessionRoutes.delete(
  "/whatsappsession/:whatsappId",
  isAuth,
  isAdminOrSuper,
  WhatsAppSessionController.remove
);

export default whatsappSessionRoutes;
