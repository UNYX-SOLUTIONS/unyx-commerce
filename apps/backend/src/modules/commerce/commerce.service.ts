import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { Prisma, type Product, type ProductCategory } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { env } from "../../config/env.js";
import { isDevTestBlocked } from "../../config/environment.js";
import { deleteStoredResource } from "../../storage/storage.deletion.js";
import { getEffectiveUploadLimits, getObject, putObject, streamObjectToTempFile } from "../../storage/storage.service.js";
import { digitalPolicySchema } from "./commerce.schemas.js";
import { assertSiteModuleEnabled, getSiteModules } from "../provisioning/siteModules.js";
import type { SiteScope } from "../cms/scope.js";
import { evaluateProductOffer } from "./commerce.pricing.js";

const productInclude = {
  categories: { include: { category: { select: { id: true, name: true, slug: true, status: true } } } },
  images: { orderBy: { position: "asc" as const } },
  variants: { orderBy: { createdAt: "asc" as const } },
  digitalAssets: { orderBy: { version: "desc" as const } },
  relatedFrom: { orderBy: { position: "asc" as const } },
} satisfies Prisma.ProductInclude;
type ProductRecord = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

function productSnapshot(p: ProductRecord) {
  return {
    id: p.id, name: p.name, slug: p.slug, sku: p.sku, type: p.type,
    shortDescription: p.shortDescription, description: p.description,
    primaryImageId: p.primaryImageId, priceCents: p.priceCents,
    compareAtPriceCents: p.compareAtPriceCents, currency: p.currency,
    taxConfig: p.taxConfig, availability: p.availability, visible: p.visible,
    featured: p.featured, sortOrder: p.sortOrder, attributes: p.attributes, seo: p.seo,
    categoryIds: p.categories.map((c) => c.categoryId),
    images: p.images.map((i) => ({ mediaAssetId: i.mediaAssetId, altText: i.altText, position: i.position })),
    variants: p.variants.filter((v) => v.active).map((v) => ({ id: v.id, name: v.name, sku: v.sku, priceCents: v.priceCents, stock: v.stock, attributes: v.attributes })),
    relatedProductIds: p.relatedFrom.map((r) => r.relatedProductId),
  };
}
function categorySnapshot(c: ProductCategory) {
  return { id: c.id, name: c.name, slug: c.slug, description: c.description, imageMediaId: c.imageMediaId, parentId: c.parentId, order: c.order, visible: c.visible, seo: c.seo };
}
function isUniqueError(e: unknown) { return typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "P2002"; }
function moneyValid(input: { priceCents?: number | null; compareAtPriceCents?: number | null }) {
  if (input.priceCents != null && input.priceCents < 0) throw new AppError(400, "INVALID_PRICE", "El precio no puede ser negativo");
  if (input.compareAtPriceCents != null && input.priceCents != null && input.compareAtPriceCents <= input.priceCents) {
    throw new AppError(400, "INVALID_PRICE", "El precio regular/promocional debe ser mayor que el precio actual");
  }
}

async function validateProductRefs(scope: SiteScope, input: { categoryIds: string[]; primaryImageId?: string | null; images: Array<{ mediaAssetId: string }>; relatedProductIds: string[] }, productId?: string) {
  const mediaIds = new Set<string>();
  if (input.primaryImageId) mediaIds.add(input.primaryImageId);
  for (const img of input.images) mediaIds.add(img.mediaAssetId);
  if (mediaIds.size > 0) {
    const found = await prisma.mediaAsset.count({ where: { id: { in: [...mediaIds] }, tenantId: scope.tenantId, siteId: scope.siteId, kind: "IMAGE" } });
    if (found !== mediaIds.size) throw new AppError(400, "INVALID_MEDIA_REFERENCE", "Una imagen no pertenece al sitio");
  }
  const uniqueCats = [...new Set(input.categoryIds)];
  if (uniqueCats.length > 0) {
    const found = await prisma.productCategory.count({ where: { id: { in: uniqueCats }, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (found !== uniqueCats.length) throw new AppError(400, "INVALID_CATEGORY_REFERENCE", "Una categoría no pertenece al sitio");
  }
  if (productId && input.relatedProductIds.includes(productId)) throw new AppError(400, "INVALID_RELATED_PRODUCT", "Un producto no puede relacionarse consigo mismo");
  const related = [...new Set(input.relatedProductIds)].filter((id) => id !== productId);
  if (related.length > 0) {
    const found = await prisma.product.count({ where: { id: { in: related }, tenantId: scope.tenantId, siteId: scope.siteId, status: { not: "ARCHIVED" } } });
    if (found !== new Set(related).size) throw new AppError(400, "INVALID_RELATED_PRODUCT", "Un producto relacionado no es válido");
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
}

function normalizeSnapshotForCompare(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(normalizeSnapshotForCompare);
  const record = value as Record<string, unknown>;
  const normalized: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) normalized[key] = normalizeSnapshotForCompare(entry);
  if (Array.isArray(record.categoryIds)) {
    normalized.categoryIds = [...new Set(record.categoryIds as string[])].sort();
  }
  return normalized;
}

export function productHasUnpublishedChanges(p: Parameters<typeof productSnapshot>[0]): boolean {
  if (p.status !== "PUBLISHED") return true;
  if (!p.publishedData || typeof p.publishedData !== "object") return true;
  return stableStringify(normalizeSnapshotForCompare(p.publishedData)) !== stableStringify(normalizeSnapshotForCompare(productSnapshot(p)));
}

function adminProductCategories(p: { categories?: Array<{ categoryId: string; category: { id: string; name: string; slug: string; status: string } }> }) {
  return (p.categories ?? []).map((assignment) => ({
    categoryId: assignment.categoryId,
    category: { id: assignment.category.id, name: assignment.category.name, slug: assignment.category.slug, status: assignment.category.status },
  }));
}

export async function listProducts(scope: SiteScope, query: { search?: string; type?: string; categoryId?: string; status?: string; availability?: string; sort: string; page: number; pageSize: number }) {
  const where: Prisma.ProductWhereInput = {
    tenantId: scope.tenantId, siteId: scope.siteId,
    ...(query.search ? { OR: [{ name: { contains: query.search, mode: "insensitive" } }, { sku: { contains: query.search, mode: "insensitive" } }] } : {}),
    ...(query.type ? { type: query.type as Product["type"] } : {}),
    ...(query.status ? { status: query.status as Product["status"] } : {}),
    ...(query.availability ? { availability: query.availability as Product["availability"] } : {}),
    ...(query.categoryId ? { categories: { some: { categoryId: query.categoryId, tenantId: scope.tenantId, siteId: scope.siteId } } } : {}),
  };
  const orderBy: Prisma.ProductOrderByWithRelationInput[] =
    query.sort === "name" ? [{ name: "asc" }] : query.sort === "price_asc" ? [{ priceCents: "asc" }] : query.sort === "price_desc" ? [{ priceCents: "desc" }] : query.sort === "recent" ? [{ updatedAt: "desc" }] : [{ sortOrder: "asc" }, { name: "asc" }];
  const [data, total, statsRows] = await Promise.all([
    prisma.product.findMany({ where, include: productInclude, orderBy, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.product.count({ where }),
    prisma.product.groupBy({ by: ["type"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true } }),
  ]);
  const stats = { total: 0, DIGITAL: 0, PHYSICAL: 0, SERVICE: 0, BOOKABLE_SERVICE: 0 };
  for (const row of statsRows) { stats[row.type] = row._count._all; stats.total += row._count._all; }
  const assetIds = new Set<string>();
  for (const p of data) { if (p.primaryImageId) assetIds.add(p.primaryImageId); for (const img of p.images) assetIds.add(img.mediaAssetId); }
  const assetRows = assetIds.size ? await prisma.mediaAsset.findMany({ where: { id: { in: [...assetIds] }, tenantId: scope.tenantId, siteId: scope.siteId }, select: { id: true, fileName: true, altText: true } }) : [];
  const assets = Object.fromEntries(assetRows.map((a) => [a.id, { id: a.id, url: `/api/uploads/${scope.tenantId}/${scope.siteId}/${a.fileName}`, altText: a.altText ?? "" }]));
  return { data: data.map((p) => ({ ...productSnapshot(p), categories: adminProductCategories(p as never), status: p.status, availability: p.availability, updatedAt: p.updatedAt.toISOString(), publishedAt: p.publishedAt?.toISOString() ?? null, hasUnpublishedChanges: productHasUnpublishedChanges(p) })), assets, total, page: query.page, pageSize: query.pageSize, stats };
}

export async function getProduct(scope: SiteScope, id: string) {
  const p = await prisma.product.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId }, include: productInclude });
  if (!p) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  return { ...productSnapshot(p), categories: adminProductCategories(p as never), status: p.status, updatedAt: p.updatedAt.toISOString(), publishedAt: p.publishedAt?.toISOString() ?? null, archivedAt: p.archivedAt?.toISOString() ?? null, hasUnpublishedChanges: productHasUnpublishedChanges(p) };
}

async function writeRelations(tx: Prisma.TransactionClient, scope: SiteScope, productId: string, input: ReturnType<typeof productInputToRelations>) {
  await tx.productCategoryAssignment.deleteMany({ where: { productId } });
  if (input.categoryIds.length) await tx.productCategoryAssignment.createMany({ data: input.categoryIds.map((categoryId) => ({ tenantId: scope.tenantId, siteId: scope.siteId, productId, categoryId })) });
  await tx.productImage.deleteMany({ where: { productId } });
  if (input.images.length) await tx.productImage.createMany({ data: input.images.map((img, index) => ({ tenantId: scope.tenantId, siteId: scope.siteId, productId, mediaAssetId: img.mediaAssetId, altText: img.altText, position: index })) });
  await tx.productVariant.deleteMany({ where: { productId } });
  if (input.variants.length) await tx.productVariant.createMany({ data: input.variants.map((v) => ({ tenantId: scope.tenantId, siteId: scope.siteId, productId, name: v.name, sku: v.sku || null, priceCents: v.priceCents ?? null, stock: v.stock ?? null, attributes: (v.attributes ?? {}) as Prisma.InputJsonValue })) });
  await tx.productRelation.deleteMany({ where: { productId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (input.relatedProductIds.length) await tx.productRelation.createMany({ data: input.relatedProductIds.filter((id) => id !== productId).map((relatedProductId, index) => ({ tenantId: scope.tenantId, siteId: scope.siteId, productId, relatedProductId, position: index })) });
}
function productInputToRelations(input: ReturnType<typeof normalizeInput>) {
  return { categoryIds: [...new Set(input.categoryIds)], images: input.images, variants: input.variants, relatedProductIds: [...new Set(input.relatedProductIds)] };
}
function normalizeInput(input: z.infer<typeof import("./commerce.schemas.js").productInputSchema>) {
  return { ...input, primaryImageId: input.primaryImageId ?? null, sku: input.sku?.trim() || null, priceCents: input.priceCents ?? null, compareAtPriceCents: input.compareAtPriceCents ?? null, taxConfig: (input.taxConfig ?? null) as Prisma.InputJsonValue | null, attributes: { ...input.attributes, ...(input.physical ? { physical: input.physical } : {}) } as Prisma.InputJsonValue };
}

type ProductTypeLike = "DIGITAL" | "PHYSICAL" | "SERVICE" | "BOOKABLE_SERVICE" | string;
async function assertProductTypeModule(scope: SiteScope, type: ProductTypeLike) {
  if (type === "DIGITAL") await assertSiteModuleEnabled(scope, "DIGITAL_PRODUCTS");
  else if (type === "PHYSICAL") await assertSiteModuleEnabled(scope, "PHYSICAL_PRODUCTS");
  else if (type === "SERVICE" || type === "BOOKABLE_SERVICE") await assertSiteModuleEnabled(scope, "SERVICES");
}
async function allowedProductTypes(scope: SiteScope): Promise<Set<string>> {
  const { state } = await getSiteModules(scope.siteId, scope.tenantId);
  const allowed = new Set<string>();
  if (state.modules.DIGITAL_PRODUCTS) allowed.add("DIGITAL");
  if (state.modules.PHYSICAL_PRODUCTS) allowed.add("PHYSICAL");
  if (state.modules.SERVICES) { allowed.add("SERVICE"); allowed.add("BOOKABLE_SERVICE"); }
  return allowed;
}

export async function createProduct(scope: SiteScope, input: z.infer<typeof import("./commerce.schemas.js").productInputSchema>) {
  moneyValid(input);
  await assertProductTypeModule(scope, input.type);
  const data = normalizeInput(input);
  await validateProductRefs(scope, input);
  try {
    const created = await prisma.$transaction(async (tx) => {
      const p = await tx.product.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, name: data.name, slug: data.slug, sku: data.sku, type: data.type, shortDescription: data.shortDescription, description: data.description, primaryImageId: data.primaryImageId, priceCents: data.priceCents, compareAtPriceCents: data.compareAtPriceCents, currency: data.currency.toUpperCase(), taxConfig: data.taxConfig as Prisma.InputJsonValue, availability: data.availability, visible: data.visible, featured: data.featured, sortOrder: data.sortOrder, attributes: data.attributes, seo: (data.seo ?? undefined) as Prisma.InputJsonValue | undefined } });
      await writeRelations(tx, scope, p.id, productInputToRelations(data));
      return tx.product.findUniqueOrThrow({ where: { id: p.id }, include: productInclude });
    });
    return getProduct(scope, created.id);
  } catch (e) { if (isUniqueError(e)) throw new AppError(409, "PRODUCT_CONFLICT", "Ya existe un producto con ese slug o SKU en el sitio"); throw e; }
}

export async function updateProduct(scope: SiteScope, id: string, input: z.infer<typeof import("./commerce.schemas.js").productInputSchema>) {
  moneyValid(input);
  await assertProductTypeModule(scope, input.type);
  const existing = await prisma.product.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!existing) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  if (existing.status === "ARCHIVED") throw new AppError(409, "PRODUCT_ARCHIVED", "No se puede editar un producto archivado");
  const data = normalizeInput(input);
  await validateProductRefs(scope, input, id);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id }, data: { name: data.name, slug: data.slug, sku: data.sku, type: data.type, shortDescription: data.shortDescription, description: data.description, primaryImageId: data.primaryImageId, priceCents: data.priceCents, compareAtPriceCents: data.compareAtPriceCents, currency: data.currency.toUpperCase(), taxConfig: data.taxConfig as Prisma.InputJsonValue, availability: data.availability, visible: data.visible, featured: data.featured, sortOrder: data.sortOrder, attributes: data.attributes, seo: (data.seo ?? undefined) as Prisma.InputJsonValue | undefined } });
      await writeRelations(tx, scope, id, productInputToRelations(data));
    });
    return getProduct(scope, id);
  } catch (e) { if (isUniqueError(e)) throw new AppError(409, "PRODUCT_CONFLICT", "Ya existe un producto con ese slug o SKU en el sitio"); throw e; }
}

export async function publishProduct(scope: SiteScope, id: string, input?: z.infer<typeof import("./commerce.schemas.js").productInputSchema>) {
  const existing = await prisma.product.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!existing) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  if (existing.status === "ARCHIVED") throw new AppError(409, "PRODUCT_ARCHIVED", "No se puede publicar un producto archivado");
  if (input) {
    moneyValid(input);
    await validateProductRefs(scope, input, id);
  }
  try {
    await prisma.$transaction(async (tx) => {
      if (input) {
        const data = normalizeInput(input);
        await tx.product.update({ where: { id }, data: { name: data.name, slug: data.slug, sku: data.sku, type: data.type, shortDescription: data.shortDescription, description: data.description, primaryImageId: data.primaryImageId, priceCents: data.priceCents, compareAtPriceCents: data.compareAtPriceCents, currency: data.currency.toUpperCase(), taxConfig: data.taxConfig as Prisma.InputJsonValue, availability: data.availability, visible: data.visible, featured: data.featured, sortOrder: data.sortOrder, attributes: data.attributes, seo: (data.seo ?? undefined) as Prisma.InputJsonValue | undefined } });
        await writeRelations(tx, scope, id, productInputToRelations(data));
      }
      const fresh = await tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
      if (fresh.status === "ARCHIVED") throw new AppError(409, "PRODUCT_ARCHIVED", "No se puede publicar un producto archivado");
      const snapshot = productSnapshot(fresh);
      await tx.product.update({ where: { id }, data: { status: "PUBLISHED", publishedData: snapshot as Prisma.InputJsonValue, publishedAt: new Date(), archivedAt: null } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return getProduct(scope, id);
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (isUniqueError(e) || (typeof e === "object" && e && "code" in e && (e as { code?: string }).code === "P2034")) throw new AppError(409, "PRODUCT_CONFLICT", "Conflicto al publicar el producto; recarga e intenta nuevamente");
    throw e;
  }
}

export async function archiveProduct(scope: SiteScope, id: string) {
  const p = await prisma.product.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!p) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  await prisma.product.update({ where: { id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
  return getProduct(scope, id);
}

export async function duplicateProduct(scope: SiteScope, id: string) {
  const source = await prisma.product.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId }, include: productInclude });
  if (!source) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  const suffix = randomUUID().slice(0, 6);
  const copy = await prisma.$transaction(async (tx) => {
    const p = await tx.product.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, name: `${source.name} (copia)`, slug: `${source.slug}-copia-${suffix}`, sku: source.sku ? `${source.sku}-C-${suffix}` : null, type: source.type, shortDescription: source.shortDescription, description: source.description, primaryImageId: source.primaryImageId, priceCents: source.priceCents, compareAtPriceCents: source.compareAtPriceCents, currency: source.currency, taxConfig: source.taxConfig as Prisma.InputJsonValue, availability: source.availability, visible: false, featured: false, sortOrder: source.sortOrder + 1, attributes: source.attributes as Prisma.InputJsonValue, seo: source.seo as Prisma.InputJsonValue } });
    await writeRelations(tx, scope, p.id, productInputToRelations({ ...productSnapshot(source), slug: p.slug } as never));
    return p;
  });
  return getProduct(scope, copy.id);
}

export async function listCategories(scope: SiteScope) {
  const rows = await prisma.productCategory.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: [{ order: "asc" }, { name: "asc" }], include: { _count: { select: { assignments: true } } } });
  return rows.map((c) => ({ ...categorySnapshot(c), status: c.status, productsCount: c._count.assignments, updatedAt: c.updatedAt.toISOString(), hasUnpublishedChanges: c.status !== "PUBLISHED" || !c.publishedData || stableStringify(c.publishedData) !== stableStringify(categorySnapshot(c)) }));
}
async function ensureCategoryScope(scope: SiteScope, id: string) {
  const c = await prisma.productCategory.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!c) throw new AppError(404, "CATEGORY_NOT_FOUND", "Categoría no encontrada");
  return c;
}
async function validateCategoryParent(scope: SiteScope, id: string | undefined, parentId?: string | null) {
  if (!parentId) return;
  if (parentId === id) throw new AppError(400, "CATEGORY_CYCLE", "Una categoría no puede ser su propio padre");
  let current: string | null = parentId;
  const seen = new Set<string>();
  while (current) {
    if (current === id) throw new AppError(400, "CATEGORY_CYCLE", "Relación circular de categorías no permitida");
    if (seen.has(current)) break;
    seen.add(current);
    const parent: { parentId: string | null } | null = await prisma.productCategory.findFirst({ where: { id: current, tenantId: scope.tenantId, siteId: scope.siteId }, select: { parentId: true } });
    if (!parent) throw new AppError(400, "INVALID_CATEGORY_REFERENCE", "Categoría padre no válida");
    current = parent.parentId;
  }
  if (parentId) await ensureCategoryScope(scope, parentId);
}
export async function createCategory(scope: SiteScope, input: z.infer<typeof import("./commerce.schemas.js").categoryInputSchema>) {
  await validateCategoryParent(scope, undefined, input.parentId);
  try {
    const c = await prisma.productCategory.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, name: input.name, slug: input.slug, description: input.description, imageMediaId: input.imageMediaId ?? null, parentId: input.parentId ?? null, order: input.order, visible: input.visible, seo: (input.seo ?? undefined) as Prisma.InputJsonValue | undefined } });
    return c;
  } catch (e) { if (isUniqueError(e)) throw new AppError(409, "CATEGORY_CONFLICT", "Ya existe una categoría con ese slug"); throw e; }
}
export async function updateCategory(scope: SiteScope, id: string, input: z.infer<typeof import("./commerce.schemas.js").categoryInputSchema>) {
  await ensureCategoryScope(scope, id);
  await validateCategoryParent(scope, id, input.parentId);
  try {
    return await prisma.productCategory.update({ where: { id }, data: { name: input.name, slug: input.slug, description: input.description, imageMediaId: input.imageMediaId ?? null, parentId: input.parentId ?? null, order: input.order, visible: input.visible, seo: (input.seo ?? undefined) as Prisma.InputJsonValue | undefined } });
  } catch (e) { if (isUniqueError(e)) throw new AppError(409, "CATEGORY_CONFLICT", "Ya existe una categoría con ese slug"); throw e; }
}
export async function publishCategory(scope: SiteScope, id: string, input?: z.infer<typeof import("./commerce.schemas.js").categoryInputSchema>) {
  if (input) await updateCategory(scope, id, input);
  const c = await ensureCategoryScope(scope, id);
  if (c.status === "ARCHIVED") throw new AppError(409, "CATEGORY_ARCHIVED", "No se puede publicar una categoría archivada");
  return prisma.productCategory.update({ where: { id }, data: { status: "PUBLISHED", publishedData: categorySnapshot(c) as Prisma.InputJsonValue, publishedAt: new Date(), archivedAt: null } });
}
export async function deleteCategory(scope: SiteScope, id: string) {
  await ensureCategoryScope(scope, id);
  const count = await prisma.productCategoryAssignment.count({ where: { categoryId: id } });
  if (count > 0) throw new AppError(409, "CATEGORY_IN_USE", `La categoría tiene ${count} producto(s) asociado(s); reasígnalos antes de eliminarla`);
  const children = await prisma.productCategory.count({ where: { parentId: id } });
  if (children > 0) throw new AppError(409, "CATEGORY_HAS_CHILDREN", "La categoría tiene subcategorías asociadas");
  await prisma.productCategory.delete({ where: { id } });
  return { id };
}

// Digital assets (private, mediante abstracción de almacenamiento)
const DIGITAL_EXT_MIME: Record<string, string[]> = {
  ".pdf": ["application/pdf"],
  ".zip": ["application/zip", "application/x-zip-compressed"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ".xlsx": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ".pptx": ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  ".epub": ["application/epub+zip"],
  ".txt": ["text/plain"],
};
const ZIP_BASED = new Set([".zip", ".docx", ".xlsx", ".pptx", ".epub"]);
export function validateDigitalFile(file: Express.Multer.File, limits?: { digitalPdfMaxUploadMb: number; digitalOtherMaxUploadMb: number }) {
  if (!file || !file.buffer || file.buffer.length === 0) throw new AppError(400, "INVALID_DIGITAL_FILE", "El archivo está vacío");
  const ext = path.extname(file.originalname).toLowerCase();
  const allowedMimes = DIGITAL_EXT_MIME[ext];
  if (!allowedMimes || !allowedMimes.includes(file.mimetype)) throw new AppError(400, "UNSUPPORTED_DIGITAL_FILE", "Extensión y tipo MIME no permitidos o no coinciden. Formatos admitidos: PDF, ZIP, DOCX, XLSX, PPTX, EPUB y TXT");
  const pdfLimitMb = limits?.digitalPdfMaxUploadMb ?? env.DIGITAL_MAX_UPLOAD_MB;
  const otherLimitMb = limits?.digitalOtherMaxUploadMb ?? Math.min(env.MAX_UPLOAD_MB, env.DIGITAL_MAX_UPLOAD_MB);
  const maxMb = ext === ".pdf" ? pdfLimitMb : otherLimitMb;
  if (file.size > maxMb * 1024 * 1024) {
    throw new AppError(400, "DIGITAL_FILE_TOO_LARGE", ext === ".pdf"
      ? `El archivo PDF supera el tamaño máximo permitido de ${maxMb} MB`
      : `El archivo digital supera el tamaño máximo permitido de ${maxMb} MB para este formato`);
  }
  const b = file.buffer;
  const isPdf = b.subarray(0, 5).toString("latin1") === "%PDF-";
  const isZip = b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  if (ext === ".pdf" && !isPdf) throw new AppError(400, "INVALID_DIGITAL_FILE", "El contenido no corresponde a un PDF válido");
  if (ZIP_BASED.has(ext) && !isZip) throw new AppError(400, "INVALID_DIGITAL_FILE", "El contenido no corresponde a un archivo ZIP/Office/EPUB válido");
  if (ext === ".txt" && b.includes(0)) throw new AppError(400, "INVALID_DIGITAL_FILE", "El archivo de texto contiene datos binarios");
  return ext;
}
export async function listDigitalAssets(scope: SiteScope, productId: string) {
  const product = await prisma.product.findFirst({ where: { id: productId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  const assets = await prisma.digitalAsset.findMany({ where: { productId, tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { version: "desc" } });
  return assets.map((a) => ({ id: a.id, originalName: a.originalName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, version: a.version, active: a.active, maxDownloads: a.maxDownloads, accessPeriodDays: a.accessPeriodDays, createdAt: a.createdAt.toISOString() }));
}
function serializeDigitalAsset(a: { id: string; originalName: string; mimeType: string; sizeBytes: number; version: number; active: boolean; maxDownloads: number | null; accessPeriodDays: number | null; createdAt: Date }) {
  return { id: a.id, originalName: a.originalName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, version: a.version, active: a.active, maxDownloads: a.maxDownloads, accessPeriodDays: a.accessPeriodDays, createdAt: a.createdAt.toISOString() };
}

export async function uploadDigitalAsset(scope: SiteScope, productId: string, actorId: string, file: Express.Multer.File, meta: { maxDownloads?: number | null; accessPeriodDays?: number | null }) {
  await assertSiteModuleEnabled(scope, "DIGITAL_PRODUCTS");
  const product = await prisma.product.findFirst({ where: { id: productId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  const limits = await getEffectiveUploadLimits(scope);
  const ext = validateDigitalFile(file, limits);
  const parsedMeta = digitalPolicySchema.safeParse({
    ...(meta.maxDownloads !== undefined ? { maxDownloads: meta.maxDownloads } : {}),
    ...(meta.accessPeriodDays !== undefined ? { accessPeriodDays: meta.accessPeriodDays } : {}),
  });
  if (!parsedMeta.success) throw new AppError(400, "INVALID_DIGITAL_POLICY", "La política de descargas/acceso es inválida");
  const checksum = createHash("sha256").update(file.buffer).digest("hex");
  const originalName = path.basename(file.originalname).slice(0, 200);

  // Idempotencia práctica ante reintentos/cargas repetidas: no crear versiones duplicadas
  // si la versión activa ya tiene exactamente el mismo contenido.
  const activeSame = await prisma.digitalAsset.findFirst({ where: { productId, tenantId: scope.tenantId, siteId: scope.siteId, active: true, checksum } });
  if (activeSame) {
    return serializeDigitalAsset(activeSame);
  }

  const fileName = `${randomUUID()}${ext}`;
  const privateKey = `${scope.tenantId}/${scope.siteId}/${productId}/${fileName}`;
  await putObject(scope, "private", privateKey, file.buffer, {
    contentType: file.mimetype,
    originalName,
    category: "general_document",
    externalEntityType: "digital_asset",
    externalEntityId: privateKey,
    metadata: { productId },
  });
  const latest = await prisma.digitalAsset.findFirst({ where: { productId, tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { version: "desc" }, select: { version: true } });
  let created;
  try {
    const [, asset] = await prisma.$transaction([
      prisma.digitalAsset.updateMany({ where: { productId, tenantId: scope.tenantId, siteId: scope.siteId, active: true }, data: { active: false } }),
      prisma.digitalAsset.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, productId, fileName, originalName, mimeType: file.mimetype, sizeBytes: file.size, checksum, version: (latest?.version ?? 0) + 1, maxDownloads: parsedMeta.data.maxDownloads ?? null, accessPeriodDays: parsedMeta.data.accessPeriodDays ?? null, createdById: actorId } }),
    ]);
    created = asset;
  } catch (error) {
    // Fallo de persistencia posterior a una carga remota exitosa: compensa de forma recuperable.
    try {
      await deleteStoredResource({
        scope,
        entityType: "digital_asset_version",
        entityId: fileName,
        visibility: "private",
        objectKey: privateKey,
        requestedById: actorId,
        metadata: { productId, reason: "upload_persistence_failed" },
      });
    } catch {
      // Si la compensación remota falla, el intento queda registrado para reconciliación.
    }
    throw new AppError(500, "UPLOAD_PERSISTENCE_FAILED", "El archivo se cargó en el almacenamiento pero no fue posible registrarlo; se programó su limpieza para reconciliación");
  }
  return serializeDigitalAsset(created);
}
export async function readDigitalAsset(scope: SiteScope, productId: string, assetId: string) {
  await assertSiteModuleEnabled(scope, "DIGITAL_PRODUCTS");
  const asset = await prisma.digitalAsset.findFirst({ where: { id: assetId, productId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!asset) throw new AppError(404, "ASSET_NOT_FOUND", "Archivo digital no encontrado");
  const buffer = await getObject(scope, "private", `${scope.tenantId}/${scope.siteId}/${productId}/${asset.fileName}`);
  const checksum = createHash("sha256").update(buffer).digest("hex");
  if (checksum !== asset.checksum) throw new AppError(409, "ASSET_CORRUPTED", "La integridad del archivo no coincide con su checksum");
  return { asset, buffer };
}
export async function prepareDigitalAssetAdminDownload(scope: SiteScope, productId: string, assetId: string) {
  await assertSiteModuleEnabled(scope, "DIGITAL_PRODUCTS");
  const asset = await prisma.digitalAsset.findFirst({ where: { id: assetId, productId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!asset) throw new AppError(404, "ASSET_NOT_FOUND", "Archivo digital no encontrado");
  const key = `${scope.tenantId}/${scope.siteId}/${productId}/${asset.fileName}`;
  const streamed = await streamObjectToTempFile(scope, "private", key, asset.checksum);
  return { asset, ...streamed };
}

export async function deleteDigitalAsset(scope: SiteScope, productId: string, assetId: string, actorId?: string | null) {
  const asset = await prisma.digitalAsset.findFirst({ where: { id: assetId, productId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!asset) throw new AppError(404, "ASSET_NOT_FOUND", "Archivo digital no encontrado");
  if (asset.active) throw new AppError(409, "ACTIVE_ASSET_PROTECTED", "No se puede eliminar la versión activa de un archivo digital; carga una nueva versión primero");
  const product = await prisma.product.findFirst({ where: { id: productId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (product?.status === "PUBLISHED") throw new AppError(409, "ASSET_PUBLISHED_PROTECTED", "No se pueden eliminar versiones históricas de un producto publicado");
  const grants = await prisma.downloadGrant.count({ where: { tenantId: scope.tenantId, siteId: scope.siteId, digitalAssetId: asset.id, assetVersion: asset.version } });
  if (grants > 0) throw new AppError(409, "ASSET_HAS_ACTIVE_GRANTS", "El archivo tiene permisos de descarga emitidos; revócalos o conserva la versión para no romper accesos adquiridos");
  const result = await deleteStoredResource({
    scope,
    entityType: "digital_asset",
    entityId: asset.id,
    visibility: "private",
    objectKey: `${scope.tenantId}/${scope.siteId}/${productId}/${asset.fileName}`,
    requestedById: actorId ?? null,
    metadata: { productId, version: asset.version, originalName: asset.originalName },
  });
  return { id: assetId, deletionJobId: result.jobId };
}
function publicProduct(p: Product): Record<string, unknown> & { slug: string; name: string; sortOrder: number; featured: boolean; visible: boolean; priceCents: number | null; categoryIds: string[]; primaryImageId: string | null; images: unknown[]; relatedProductIds: string[] } {
  const snap = (p.publishedData && typeof p.publishedData === "object" ? p.publishedData : {}) as Record<string, unknown>;
  return {
    id: p.id, name: p.name, slug: p.slug, sku: p.sku, type: p.type, shortDescription: p.shortDescription,
    description: p.description, primaryImageId: p.primaryImageId, priceCents: p.priceCents,
    compareAtPriceCents: p.compareAtPriceCents, currency: p.currency, availability: p.availability,
    visible: p.visible, featured: p.featured, sortOrder: p.sortOrder, attributes: p.attributes ?? {},
    seo: p.seo ?? null, categoryIds: [] as string[], images: [] as unknown[], variants: [] as unknown[],
    relatedProductIds: [] as string[], ...snap, publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
  } as Record<string, unknown> & { slug: string; name: string; sortOrder: number; featured: boolean; visible: boolean; priceCents: number | null; categoryIds: string[]; primaryImageId: string | null; images: unknown[]; relatedProductIds: string[] };
}
export function publicProductRecord(p: Product) { return publicProduct(p); }

// Storefront
export async function getStorefrontCatalog(scope: SiteScope, query: { category?: string; search?: string; featured?: boolean; sort?: string; page?: number; pageSize?: number }) {
  const allowedTypes = await allowedProductTypes(scope);
  const catRowsAll = await prisma.productCategory.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "PUBLISHED" } });
  const catRows = catRowsAll
    .map((c) => categorySnapshot({ ...c, ...((c.publishedData as object | null) ?? {}) } as ProductCategory))
    .filter((c) => c.visible === true)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const publishedCategoryIds = new Set(catRows.map((c) => c.id));
  const rows = await prisma.product.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "PUBLISHED" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  let items = rows
    .map(publicProduct)
    .filter((p) => p.visible === true && !isDevTestBlocked(p.attributes) && allowedTypes.has(String(p.type)))
    .map((p) => ({ ...p, categoryIds: (p.categoryIds ?? []).filter((id) => publishedCategoryIds.has(id)) }))
    .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name)));
  if (query.featured) items = items.filter((p) => p.featured === true);
  if (query.category && query.category !== "todos") {
    const category = catRows.find((c) => c.slug === query.category || c.id === query.category);
    if (!category) return { categories: catRows, data: [], total: 0, page: 1, pageSize: query.pageSize ?? 20, featured: [], assets: {} };
    const descendants = new Set([category.id]);
    let changed = true;
    while (changed) { changed = false; for (const c of catRows) if (c.parentId && descendants.has(c.parentId) && !descendants.has(c.id)) { descendants.add(c.id); changed = true; } }
    items = items.filter((p) => (p.categoryIds ?? []).some((id) => descendants.has(id)));
  }
  if (query.search) {
    const q = query.search.toLowerCase();
    items = items.filter((p) => String(p.name).toLowerCase().includes(q) || JSON.stringify(p).toLowerCase().includes(q));
  }
  if (query.sort === "price_asc") items.sort((a, b) => (a.priceCents ?? Number.MAX_SAFE_INTEGER) - (b.priceCents ?? Number.MAX_SAFE_INTEGER));
  else if (query.sort === "price_desc") items.sort((a, b) => (b.priceCents ?? -1) - (a.priceCents ?? -1));
  else if (query.sort === "name") items.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const page = Math.max(1, query.page ?? 1); const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  const total = items.length;
  const paged = items.slice((page - 1) * pageSize, page * pageSize).map((p) => ({ ...p, offer: evaluateProductOffer({ ...(p as object), status: "PUBLISHED" } as never) }));
  const featured = items.filter((p) => p.featured === true).map((p) => ({ ...p, offer: evaluateProductOffer({ ...(p as object), status: "PUBLISHED" } as never) }));
  const assetIds = new Set<string>();
  for (const item of [...paged, ...featured]) {
    if (typeof item.primaryImageId === "string") assetIds.add(item.primaryImageId);
    for (const img of ((item.images as Array<{ mediaAssetId?: string }>) ?? [])) if (img.mediaAssetId) assetIds.add(img.mediaAssetId);
  }
  const assetRows = assetIds.size ? await prisma.mediaAsset.findMany({ where: { id: { in: [...assetIds] }, tenantId: scope.tenantId, siteId: scope.siteId }, select: { id: true, fileName: true, altText: true, width: true, height: true } }) : [];
  const assets = Object.fromEntries(assetRows.map((a) => [a.id, { id: a.id, url: `/api/uploads/${scope.tenantId}/${scope.siteId}/${a.fileName}`, altText: a.altText ?? "", width: a.width, height: a.height }]));
  return { categories: catRows, data: paged, total, page, pageSize, featured, assets };
}

export async function getStorefrontProduct(scope: SiteScope, slug: string) {
  const allowedTypes = await allowedProductTypes(scope);
  const p = await prisma.product.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, slug, status: "PUBLISHED" } });
  if (!p || !allowedTypes.has(p.type)) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  const snap0 = publicProduct(p) as Record<string, unknown> & { relatedProductIds?: string[]; visible?: boolean };
  if (snap0.visible !== true || isDevTestBlocked(snap0.attributes)) throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  const relatedIds = (snap0.relatedProductIds ?? []) as string[];
  const relatedRows = relatedIds.length ? await prisma.product.findMany({ where: { id: { in: relatedIds }, tenantId: scope.tenantId, siteId: scope.siteId, status: "PUBLISHED" } }) : [];
  const relatedById = new Map(relatedRows.map((r) => [r.id, publicProduct(r)]));
  const related = relatedIds
    .map((id) => relatedById.get(id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item && item.visible === true && !isDevTestBlocked(item.attributes)))
    .map((item) => ({ ...item, offer: evaluateProductOffer({ ...(item as object), status: "PUBLISHED" } as never) }));
  const snap: Record<string, unknown> = { ...(snap0 as Record<string, unknown>), offer: evaluateProductOffer({ ...(snap0 as object), status: "PUBLISHED" } as never) };
  const assetIds2 = new Set<string>();
  if (typeof snap.primaryImageId === "string") assetIds2.add(snap.primaryImageId);
  for (const img of ((snap.images as Array<{ mediaAssetId?: string }>) ?? [])) if (img.mediaAssetId) assetIds2.add(img.mediaAssetId);
  for (const item of related as Array<Record<string, unknown>>) if (typeof item.primaryImageId === "string") assetIds2.add(item.primaryImageId);
  const assetRows2 = assetIds2.size ? await prisma.mediaAsset.findMany({ where: { id: { in: [...assetIds2] }, tenantId: scope.tenantId, siteId: scope.siteId }, select: { id: true, fileName: true, altText: true } }) : [];
  const assets2 = Object.fromEntries(assetRows2.map((a) => [a.id, { id: a.id, url: `/api/uploads/${scope.tenantId}/${scope.siteId}/${a.fileName}`, altText: a.altText ?? "" }]));
  return { product: snap, related, assets: assets2 };
}
