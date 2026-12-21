import { Router } from "express";
import * as PromptController from "../controllers/PromptController";
import isAuth from "../middleware/isAuth";
import isAdminOrSuper from "../middleware/isAdminOrSuper";

const promptRoutes = Router();

promptRoutes.get("/prompt", isAuth, PromptController.index);

promptRoutes.post("/prompt", isAuth, isAdminOrSuper, PromptController.store);

promptRoutes.get("/prompt/:promptId", isAuth, PromptController.show);

promptRoutes.put("/prompt/:promptId", isAuth, isAdminOrSuper, PromptController.update);

promptRoutes.delete("/prompt/:promptId", isAuth, isAdminOrSuper, PromptController.remove);

export default promptRoutes;
