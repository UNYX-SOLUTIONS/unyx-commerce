import { Router } from "express";
import { requireStorefrontModule } from "../provisioning/siteModules.js";
import * as controller from "./storefront.controller.js";

export const storefrontRouter = Router();

storefrontRouter.use("/sites/:siteKey", requireStorefrontModule("CMS"));
storefrontRouter.get("/sites/:siteKey", controller.getSite);
storefrontRouter.get("/sites/:siteKey/pages/:slug", controller.getPage);
storefrontRouter.get("/sites/:siteKey/menus/:location", controller.getMenu);
