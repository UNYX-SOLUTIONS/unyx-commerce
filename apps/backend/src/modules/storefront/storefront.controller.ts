import { createHash } from "node:crypto";
import { type Request, type Response } from "express";
import { menuLocationEnum } from "@unyx-commerce/shared-schemas";
import * as storefrontService from "./storefront.service.js";

function param(req: Request, name: string): string {
  const value = req.params[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function etagMatches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map((value) => value.trim().replace(/^W\//, ""))
    .some((value) => value === "*" || value === etag);
}

function sendPublishedJson(req: Request, res: Response, payload: unknown) {
  const body = JSON.stringify(payload);
  const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 27)}"`;

  res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("ETag", etag);

  if (etagMatches(req.headers["if-none-match"], etag)) {
    res.status(304).end();
    return;
  }

  res.type("application/json").send(body);
}

export async function getSite(req: Request, res: Response) {
  sendPublishedJson(req, res, await storefrontService.getStorefrontSite(param(req, "siteKey")));
}

export async function getPage(req: Request, res: Response) {
  sendPublishedJson(
    req,
    res,
    await storefrontService.getStorefrontPage(param(req, "siteKey"), param(req, "slug"))
  );
}

export async function getMenu(req: Request, res: Response) {
  const location = menuLocationEnum.parse(param(req, "location").toUpperCase());
  sendPublishedJson(
    req,
    res,
    await storefrontService.getStorefrontMenu(param(req, "siteKey"), location)
  );
}
