import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireCmsPermission } from "./authorization.js";
import { requireSiteModule } from "../provisioning/siteModules.js";
import * as controller from "./theme.controller.js";

export const themeRouter = Router();

themeRouter.use(requireAuth, requireSiteModule("CMS"));
themeRouter.get("/", requireCmsPermission("cms:read"), controller.get);
themeRouter.put("/", requireCmsPermission("cms:write"), controller.update);
themeRouter.post("/publish", requireCmsPermission("cms:publish"), controller.publish);
themeRouter.get("/revisions", requireCmsPermission("cms:read"), controller.revisions);
themeRouter.post("/revisions/:revisionId/restore", requireCmsPermission("cms:write"), controller.restore);
