import { Router } from "express";
import { requireAuth, requireSuperAdmin } from "../../middleware/auth.js";
import { requireCmsPermission } from "../cms/authorization.js";
import * as controller from "./storage.controller.js";

export const storageAdminRouter = Router();
storageAdminRouter.use(requireAuth);
storageAdminRouter.get("/overview", requireCmsPermission("cms:read"), controller.overview);
storageAdminRouter.post("/test-connection", requireCmsPermission("cms:read"), controller.testConnection);
storageAdminRouter.put("/config", requireSuperAdmin, controller.saveConfig);
storageAdminRouter.get("/migration/plan", requireSuperAdmin, controller.migrationPlan);
storageAdminRouter.post("/migration/run", requireSuperAdmin, controller.migrationRun);
storageAdminRouter.post("/migration/rollback", requireSuperAdmin, controller.migrationRollback);
storageAdminRouter.get("/limits", requireCmsPermission("cms:read"), controller.uploadLimits);
storageAdminRouter.get("/reconciliation", requireCmsPermission("cms:read"), controller.reconciliation);
storageAdminRouter.post("/reconciliation/actions", requireSuperAdmin, controller.reconciliationAction);
