import { type Request, type Response } from "express";
import { menuItemsUpdateSchema } from "@unyx-commerce/shared-schemas";
import { resolveSiteScope } from "./scope.js";
import { getActor, getParam } from "./cms.utils.js";
import * as menusService from "./menus.service.js";

export async function list(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), {
    siteId: req.query.siteId,
    tenantId: req.query.tenantId,
  });
  res.json(await menusService.getMenus(scope));
}

export async function updateItems(req: Request, res: Response) {
  const scope = await resolveSiteScope(getActor(req), {
    siteId: req.query.siteId,
    tenantId: req.query.tenantId,
  });
  const input = menuItemsUpdateSchema.parse(req.body);
  res.json(await menusService.updateMenuItems(scope, getParam(req, "menuId"), input));
}
