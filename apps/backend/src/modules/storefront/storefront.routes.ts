import { Router } from "express";
import * as controller from "./storefront.controller.js";

export const storefrontRouter = Router();

storefrontRouter.get("/sites/:siteKey", controller.getSite);
storefrontRouter.get("/sites/:siteKey/pages/:slug", controller.getPage);
storefrontRouter.get("/sites/:siteKey/menus/:location", controller.getMenu);
