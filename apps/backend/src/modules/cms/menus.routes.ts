import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireCmsPermission } from "./authorization.js";
import { requireSiteModule } from "../provisioning/siteModules.js";
import * as controller from "./menus.controller.js";

export const menusRouter = Router();

menusRouter.use(requireAuth, requireSiteModule("CMS"));
menusRouter.get("/", requireCmsPermission("cms:read"), controller.list);
menusRouter.put("/:menuId/items", requireCmsPermission("cms:write"), controller.updateItems);
