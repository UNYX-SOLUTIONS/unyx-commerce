import { createHash } from "node:crypto";
import { type Request, type Response } from "express";
import { menuLocationEnum } from "@unyx-commerce/shared-schemas";
import { env } from "../../config/env.js";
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

function seoIndexable(payload: unknown): boolean | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const data = payload as Record<string, unknown>;
  const globals = data.globals as Record<string, unknown> | undefined;
  const globalSeo = globals?.seo as Record<string, unknown> | undefined;
  if (typeof globalSeo?.indexable === "boolean") return globalSeo.indexable;
  const page = data.page as Record<string, unknown> | undefined;
  const pageSeo = page?.seo as Record<string, unknown> | undefined;
  if (typeof pageSeo?.indexable === "boolean") return pageSeo.indexable;
  return undefined;
}

function applyRobotsHeader(res: Response, payload: unknown) {
  if (env.APP_ENV !== "production") {
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
    return;
  }
  if (seoIndexable(payload) === false) {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
}

function sendPublishedJson(req: Request, res: Response, payload: unknown) {
  const body = JSON.stringify(payload);
  const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 27)}"`;

  applyRobotsHeader(res, payload);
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

