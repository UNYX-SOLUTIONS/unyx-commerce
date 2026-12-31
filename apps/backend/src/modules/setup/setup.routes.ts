import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireCmsPermission } from "../cms/authorization.js";
import * as controller from "./setup.controller.js";

export const setupAdminRouter = Router();
setupAdminRouter.use(requireAuth);
setupAdminRouter.get("/checklist", requireCmsPermission("cms:read"), controller.getChecklist);
