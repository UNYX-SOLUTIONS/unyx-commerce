import { type Request, type Response } from "express";
import { AppError } from "../../middleware/errorHandler.js";
import { getRequestedTenantId } from "../../middleware/tenantScope.js";
import * as dashboardService from "./dashboard.service.js";

function getActor(req: Request) {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "No autorizado");
  }
  return req.user;
}

export async function superAdminDashboard(_req: Request, res: Response) {
  res.json(await dashboardService.getSuperAdminDashboard());
}

export async function tenantDashboard(req: Request, res: Response) {
  const requestedTenantId = getRequestedTenantId(req);
  res.json(await dashboardService.getTenantDashboard(getActor(req), requestedTenantId));
}
