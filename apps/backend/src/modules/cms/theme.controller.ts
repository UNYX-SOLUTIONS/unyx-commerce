import { type Request, type Response } from "express";
import { themeUpdateSchema } from "@unyx-commerce/shared-schemas";
import { resolveSiteScope } from "./scope.js";
import { getActor } from "./cms.utils.js";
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
