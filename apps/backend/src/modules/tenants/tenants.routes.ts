import { Router } from "express";
import { requireAuth, requireSuperAdmin } from "../../middleware/auth.js";
import * as controller from "./tenants.controller.js";

export const tenantsRouter = Router();

tenantsRouter.use(requireAuth);

tenantsRouter.get("/", controller.list);
tenantsRouter.get("/:id", controller.get);
tenantsRouter.post("/", requireSuperAdmin, controller.create);
tenantsRouter.put("/:id", requireSuperAdmin, controller.update);
