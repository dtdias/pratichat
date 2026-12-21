import express from "express";
import isAuth from "../middleware/isAuth";
import isAdminOrSuper from "../middleware/isAdminOrSuper";

import * as WhatsAppController from "../controllers/WhatsAppController";

const whatsappRoutes = express.Router();

whatsappRoutes.get("/whatsapp/", isAuth, WhatsAppController.index);

whatsappRoutes.post("/whatsapp/", isAuth, isAdminOrSuper, WhatsAppController.store);

whatsappRoutes.get("/whatsapp/:whatsappId", isAuth, WhatsAppController.show);

whatsappRoutes.put("/whatsapp/:whatsappId", isAuth, isAdminOrSuper, WhatsAppController.update);

whatsappRoutes.delete(
  "/whatsapp/:whatsappId",
  isAuth,
  isAdminOrSuper,
  WhatsAppController.remove
);

export default whatsappRoutes;
