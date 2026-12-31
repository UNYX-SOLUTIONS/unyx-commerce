import { type Request, type Response } from "express";
import { resolveSiteScope } from "../cms/scope.js";
import { getActor } from "../cms/cms.utils.js";
import { getSetupChecklist } from "./setup.service.js";

export async function getChecklist(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await getSetupChecklist(scope));
}
