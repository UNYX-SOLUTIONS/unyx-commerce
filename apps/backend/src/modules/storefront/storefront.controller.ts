import { type Request, type Response } from "express";
import { menuLocationEnum } from "@unyx-commerce/shared-schemas";
import * as storefrontService from "./storefront.service.js";

function param(req: Request, name: string): string {
  const value = req.params[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export async function getSite(req: Request, res: Response) {
  res.json(await storefrontService.getStorefrontSite(param(req, "siteKey")));
}

export async function getPage(req: Request, res: Response) {
  res.json(
    await storefrontService.getStorefrontPage(param(req, "siteKey"), param(req, "slug"))
  );
}

export async function getMenu(req: Request, res: Response) {
  const location = menuLocationEnum.parse(param(req, "location").toUpperCase());
  res.json(await storefrontService.getStorefrontMenu(param(req, "siteKey"), location));
}
