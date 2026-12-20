import { Router } from "express";
import { requireAuth, requireSuperAdmin } from "../../middleware/auth.js";
import * as controller from "./dashboard.controller.js";

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

dashboardRouter.get("/superadmin", requireSuperAdmin, controller.superAdminDashboard);
dashboardRouter.get("/tenant", controller.tenantDashboard);
