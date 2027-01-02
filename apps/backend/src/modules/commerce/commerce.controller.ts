import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { type Request, type Response } from "express";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveSiteScope } from "../cms/scope.js";
import { getActor, getParam } from "../cms/cms.utils.js";
import * as service from "./commerce.service.js";
import { categoryInputSchema, digitalPolicySchema, productInputSchema, productQuerySchema } from "./commerce.schemas.js";
import { detectFileContentType } from "../../storage/contentType.js";
import { contentDispositionAttachment } from "../../utils/contentDisposition.js";
import { getEffectiveUploadLimits } from "../../storage/storage.service.js";

function parsePolicyField(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const raw = String(value).trim();
  if (raw === "") return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) throw new AppError(400, "INVALID_DIGITAL_POLICY", "La política digital debe contener números enteros no negativos");
  return parsed;
}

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
  const maxDownloads = parsePolicyField(req.body?.maxDownloads);
  const accessPeriodDays = parsePolicyField(req.body?.accessPeriodDays);
  const policy = digitalPolicySchema.safeParse({
    ...(maxDownloads !== undefined ? { maxDownloads } : {}),
    ...(accessPeriodDays !== undefined ? { accessPeriodDays } : {}),
  });
  if (!policy.success) {
    throw new AppError(400, "INVALID_DIGITAL_POLICY", `Política digital inválida: ${policy.error.issues.map((issue) => issue.message).join("; ")}`);
  }
  const tempPath = req.file.path;
  try {
    const limits = await getEffectiveUploadLimits(scope);
    const ext = path.extname(req.file.originalname).toLowerCase();
    const maxMb = ext === ".pdf" ? limits.digitalPdfMaxUploadMb : limits.digitalOtherMaxUploadMb;
    if (req.file.size > maxMb * 1024 * 1024) {
      throw new AppError(400, "DIGITAL_FILE_TOO_LARGE", ext === ".pdf"
        ? `El archivo PDF supera el tamaño máximo permitido de ${maxMb} MB`
        : `El archivo digital supera el tamaño máximo permitido de ${maxMb} MB para este formato`);
    }
    if (!req.file.buffer && tempPath) {
      req.file.buffer = await readFile(tempPath);
    }
    res.status(201).json(await service.uploadDigitalAsset(scope, getParam(req, "id"), actor.id, req.file, {
      maxDownloads: policy.data.maxDownloads,
      accessPeriodDays: policy.data.accessPeriodDays,
    }));
  } finally {
    if (tempPath) await unlink(tempPath).catch(() => undefined);
  }
}
export async function downloadDigitalAsset(req: Request, res: Response) {
  const scope = await adminScope(req);
  const prepared = await service.prepareDigitalAssetAdminDownload(scope, getParam(req, "id"), getParam(req, "assetId"));
  try {
    const contentType = await detectFileContentType(prepared.filePath, prepared.asset.originalName);
    res.setHeader("Content-Disposition", contentDispositionAttachment(prepared.asset.originalName));
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", String(prepared.sizeBytes));
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Download-Kind", "admin");
    const stream = createReadStream(prepared.filePath);
    try {
      await pipeline(stream, res);
    } catch (streamError) {
      if (!res.headersSent) throw streamError;
      res.destroy(streamError instanceof Error ? streamError : undefined);
    }
  } finally {
    await prepared.cleanup();
  }
}
export async function deleteDigitalAsset(req: Request, res: Response) {
  res.json(await service.deleteDigitalAsset(await adminScope(req), getParam(req, "id"), getParam(req, "assetId"), getActor(req).id));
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
