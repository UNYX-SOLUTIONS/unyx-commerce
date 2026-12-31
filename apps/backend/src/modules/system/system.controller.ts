import { type Request, type Response } from "express";
import { resolveSiteScope } from "../cms/scope.js";
import { getActor } from "../cms/cms.utils.js";
import { getSuperAdminOverview, getWorkerDiagnostics, retryFailedWork, retryFailedWorkGlobal } from "./system.service.js";

export async function superAdminOverview(_req: Request, res: Response) {
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await getSuperAdminOverview());
}

export async function retryFailedGlobal(req: Request, res: Response) {
  const body = (req.body ?? {}) as { outboxIds?: unknown; notificationJobIds?: unknown };
  const outboxIds = Array.isArray(body.outboxIds) ? body.outboxIds.filter((v): v is string => typeof v === "string") : [];
  const notificationJobIds = Array.isArray(body.notificationJobIds) ? body.notificationJobIds.filter((v): v is string => typeof v === "string") : [];
  res.json(await retryFailedWorkGlobal(getActor(req).id, { outboxIds, notificationJobIds }));
}

export async function workerDiagnostics(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await getWorkerDiagnostics(scope));
}

export async function retryFailed(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
  const body = (req.body ?? {}) as { outboxIds?: unknown; notificationJobIds?: unknown };
  const outboxIds = Array.isArray(body.outboxIds) ? body.outboxIds.filter((v): v is string => typeof v === "string") : [];
  const notificationJobIds = Array.isArray(body.notificationJobIds) ? body.notificationJobIds.filter((v): v is string => typeof v === "string") : [];
  res.json(await retryFailedWork(scope, getActor(req).id, { outboxIds, notificationJobIds }));
}
