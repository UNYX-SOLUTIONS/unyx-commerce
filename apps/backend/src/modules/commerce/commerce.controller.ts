import { createHash } from "node:crypto";
import { type Request, type Response } from "express";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveSiteScope } from "../cms/scope.js";
import { getActor, getParam } from "../cms/cms.utils.js";
import * as service from "./commerce.service.js";
import { categoryInputSchema, productInputSchema, productQuerySchema } from "./commerce.schemas.js";

async function adminScope(req: Request) {
  return resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
}
async function publicScope(siteKey: string) {
  const key = siteKey.trim().toLowerCase();
  const site = await prisma.site.findFirst({ where: { OR: [{ id: siteKey }, { slug: key }, { domain: key }] }, include: { tenant: true } });
  if (!site || site.status !== "ACTIVE" || site.tenant.status === "SUSPENDED") throw new AppError(404, "SITE_NOT_FOUND", "Sitio no encontrado");
  return { tenantId: site.tenantId, siteId: site.id, site };
}
function sendCached(req: Request, res: Response, payload: unknown) {
  const body = JSON.stringify(payload);
  const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 27)}"`;
  res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("ETag", etag);
  const inm = req.headers["if-none-match"];
  if (typeof inm === "string" && inm.split(",").map((v) => v.trim().replace(/^W\//, "")).some((v) => v === etag || v === "*")) { res.status(304).end(); return; }
  res.type("application/json").send(body);
}

export async function listProducts(req: Request, res: Response) {
  const scope = await adminScope(req);
  const query = productQuerySchema.parse(req.query);
  res.json(await service.listProducts(scope, query));
}
export async function getProduct(req: Request, res: Response) {
  res.json(await service.getProduct(await adminScope(req), getParam(req, "id")));
}
export async function createProduct(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.status(201).json(await service.createProduct(scope, productInputSchema.parse(req.body)));
}
export async function updateProduct(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.json(await service.updateProduct(scope, getParam(req, "id"), productInputSchema.parse(req.body)));
}
export async function publishProduct(req: Request, res: Response) {
  const scope = await adminScope(req);
  const body = req.body && Object.keys(req.body).length > 0 ? productInputSchema.parse(req.body) : undefined;
  res.json(await service.publishProduct(scope, getParam(req, "id"), body));
}
export async function archiveProduct(req: Request, res: Response) {
  res.json(await service.archiveProduct(await adminScope(req), getParam(req, "id")));
}
export async function duplicateProduct(req: Request, res: Response) {
  res.status(201).json(await service.duplicateProduct(await adminScope(req), getParam(req, "id")));
}
export async function listCategories(req: Request, res: Response) {
  res.json({ data: await service.listCategories(await adminScope(req)) });
}
export async function createCategory(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.status(201).json(await service.createCategory(scope, categoryInputSchema.parse(req.body)));
}
export async function updateCategory(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.json(await service.updateCategory(scope, getParam(req, "id"), categoryInputSchema.parse(req.body)));
}
export async function publishCategory(req: Request, res: Response) {
  const scope = await adminScope(req);
  const body = req.body && Object.keys(req.body).length > 0 ? categoryInputSchema.parse(req.body) : undefined;
  res.json(await service.publishCategory(scope, getParam(req, "id"), body));
}
export async function deleteCategory(req: Request, res: Response) {
  res.json(await service.deleteCategory(await adminScope(req), getParam(req, "id")));
}
export async function listDigitalAssets(req: Request, res: Response) {
  res.json({ data: await service.listDigitalAssets(await adminScope(req), getParam(req, "id")) });
}
export async function uploadDigitalAsset(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await adminScope(req);
  if (!req.file) throw new AppError(400, "FILE_REQUIRED", "Debe seleccionar un archivo");
  const maxDownloads = req.body?.maxDownloads ? Number(req.body.maxDownloads) : undefined;
  const accessPeriodDays = req.body?.accessPeriodDays ? Number(req.body.accessPeriodDays) : undefined;
  res.status(201).json(await service.uploadDigitalAsset(scope, getParam(req, "id"), actor.id, req.file, { maxDownloads: Number.isFinite(maxDownloads) ? maxDownloads : null, accessPeriodDays: Number.isFinite(accessPeriodDays) ? accessPeriodDays : null }));
}
export async function downloadDigitalAsset(req: Request, res: Response) {
  const { asset, buffer } = await service.readDigitalAsset(await adminScope(req), getParam(req, "id"), getParam(req, "assetId"));
  res.setHeader("Content-Disposition", `attachment; filename="${asset.originalName.replace(/["\r\n]/g, "")}"`);
  res.setHeader("Content-Type", asset.mimeType);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(buffer);
}
export async function deleteDigitalAsset(req: Request, res: Response) {
  res.json(await service.deleteDigitalAsset(await adminScope(req), getParam(req, "id"), getParam(req, "assetId")));
}

export async function storefrontCatalog(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const query = {
    category: typeof req.query.category === "string" ? req.query.category : undefined,
    search: typeof req.query.search === "string" ? req.query.search : undefined,
    featured: req.query.featured === "true",
    sort: typeof req.query.sort === "string" ? req.query.sort : undefined,
    page: Number(req.query.page ?? 1),
    pageSize: Number(req.query.pageSize ?? 20),
  };
  sendCached(req, res, await service.getStorefrontCatalog(scope, query));
}
export async function storefrontProduct(req: Request, res: Response) {
  sendCached(req, res, await service.getStorefrontProduct(await publicScope(getParam(req, "siteKey")), getParam(req, "slug")));
}
export async function storefrontCategories(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const catalog = await service.getStorefrontCatalog(scope, {});
  sendCached(req, res, { data: catalog.categories });
}
export async function storefrontFeatured(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const catalog = await service.getStorefrontCatalog(scope, { featured: true });
  sendCached(req, res, { data: catalog.featured });
}
export async function storefrontRelated(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  sendCached(req, res, { data: (await service.getStorefrontProduct(scope, getParam(req, "slug"))).related });
}
