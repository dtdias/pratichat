import { Router } from "express";
import { handle } from "../controllers/WahaWebhookController";

const wahaWebhookRoutes = Router();
wahaWebhookRoutes.post("/webhooks/waha", handle);

export default wahaWebhookRoutes;
