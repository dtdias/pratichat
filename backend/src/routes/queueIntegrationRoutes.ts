import { Router } from "express";
import isAuth from "../middleware/isAuth";
import isAdminOrSuper from "../middleware/isAdminOrSuper";

import * as QueueIntegrationController from "../controllers/QueueIntegrationController";

const queueIntegrationRoutes = Router();

queueIntegrationRoutes.get("/queueIntegration", isAuth, QueueIntegrationController.index);

queueIntegrationRoutes.post("/queueIntegration", isAuth, isAdminOrSuper, QueueIntegrationController.store);

queueIntegrationRoutes.get("/queueIntegration/:integrationId", isAuth, QueueIntegrationController.show);

queueIntegrationRoutes.put("/queueIntegration/:integrationId", isAuth, isAdminOrSuper, QueueIntegrationController.update);

queueIntegrationRoutes.delete("/queueIntegration/:integrationId", isAuth, isAdminOrSuper, QueueIntegrationController.remove);

export default queueIntegrationRoutes;