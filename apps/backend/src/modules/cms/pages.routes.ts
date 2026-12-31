import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireCmsPermission } from "./authorization.js";
import { requireSiteModule } from "../provisioning/siteModules.js";
import * as controller from "./pages.controller.js";

export const pagesRouter = Router();

pagesRouter.use(requireAuth, requireSiteModule("CMS"));

const canRead = requireCmsPermission("cms:read");
const canWrite = requireCmsPermission("cms:write");
const canPublish = requireCmsPermission("cms:publish");

pagesRouter.get("/", canRead, controller.list);
pagesRouter.post("/", canWrite, controller.create);
pagesRouter.get("/:id", canRead, controller.get);
pagesRouter.patch("/:id", canWrite, controller.updateMeta);
pagesRouter.put("/:id/seo", canWrite, controller.updateSeo);
pagesRouter.put("/:id/draft", canWrite, controller.saveDraft);
pagesRouter.post("/:id/publish", canPublish, controller.publish);
pagesRouter.post("/:id/archive", canWrite, controller.archive);
pagesRouter.get("/:id/revisions/:revisionId", canRead, controller.getRevision);
pagesRouter.post("/:id/revisions/:revisionId/restore", canWrite, controller.restoreRevision);
