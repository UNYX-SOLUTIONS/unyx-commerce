import { type Request, type Response } from "express";
import { themeUpdateSchema } from "@unyx-commerce/shared-schemas";
import { resolveSiteScope } from "./scope.js";
import { getActor, getParam } from "./cms.utils.js";
import * as themeService from "./theme.service.js";

export async function get(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), {
    siteId: req.query.siteId,
    tenantId: req.query.tenantId,
  });
  res.json(await themeService.getTheme(scope));
}

export async function update(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), {
    siteId: req.query.siteId,
    tenantId: req.query.tenantId,
  });
  const input = themeUpdateSchema.parse(req.body);
  res.json(await themeService.updateTheme(scope, input));
}

export async function publish(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await resolveSiteScope(actor, { siteId: req.query.siteId, tenantId: req.query.tenantId });
  const body = (req.body ?? {}) as { data?: unknown };
  const input = body.data ? themeUpdateSchema.parse(body.data) : undefined;
  res.json(await themeService.publishTheme(scope, actor.id, input));
}

export async function revisions(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
  res.json(await themeService.listThemeRevisions(scope));
}

export async function restore(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
  res.json(await themeService.restoreThemeRevision(scope, getParam(req, "revisionId")));
}
