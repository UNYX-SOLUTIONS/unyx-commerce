import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireCmsPermission } from "./authorization.js";
import * as controller from "./theme.controller.js";

export const themeRouter = Router();

themeRouter.use(requireAuth);
themeRouter.get("/", requireCmsPermission("cms:read"), controller.get);
themeRouter.put("/", requireCmsPermission("cms:write"), controller.update);
