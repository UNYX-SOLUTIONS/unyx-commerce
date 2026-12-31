import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireCmsPermission } from "./authorization.js";
import { requireSiteModule } from "../provisioning/siteModules.js";
import * as controller from "./globals.controller.js";

export const globalsRouter = Router();
globalsRouter.use(requireAuth, requireSiteModule("CMS"));
globalsRouter.get("/", requireCmsPermission("cms:read"), controller.list);
globalsRouter.get("/:key", requireCmsPermission("cms:read"), controller.get);
globalsRouter.put("/:key", requireCmsPermission("cms:write"), controller.update);
globalsRouter.post("/:key/publish", requireCmsPermission("cms:publish"), controller.publish);
globalsRouter.post("/:key/revisions/:revisionId/restore", requireCmsPermission("cms:write"), controller.restore);
