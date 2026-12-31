import { Router } from "express";
import { requireAuth, requireSuperAdmin } from "../../middleware/auth.js";
import * as controller from "./system.controller.js";

export const systemAdminRouter = Router();
systemAdminRouter.use(requireAuth);
systemAdminRouter.use(requireSuperAdmin);
systemAdminRouter.get("/overview", controller.superAdminOverview);
systemAdminRouter.post("/worker/retry-global", controller.retryFailedGlobal);
systemAdminRouter.get("/worker-diagnostics", controller.workerDiagnostics);
systemAdminRouter.post("/worker/retry", controller.retryFailed);
