/**
 * Prepara un producto digital ficticio de desarrollo en el sitio Pao Barzallo para E2E Fase 8.1.
 * Marcado con attributes.devTest=true para no alterar la landing/catálogo público.
 * No se ejecuta en producción.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { PrismaClient } = require("../../apps/backend/node_modules/@prisma/client");
const prisma = new PrismaClient();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const site = await prisma.site.findFirstOrThrow({ where: { slug: "pao-barzallo" } });
const category = await prisma.productCategory.findFirst({ where: { siteId: site.id, slug: "guias" } });
const template = await prisma.product.findFirst({ where: { siteId: site.id, slug: "new-york-travel-guide" } });
if (!category || !template) throw new Error("Faltan categoría guias o producto base de Pao");

const slug = "guia-prueba-desarrollo";
const taxConfig = { taxable: true, taxClass: "development-test", taxRateBps: 0, pricesIncludeTax: true };
const attributes = { devTest: true, format: "PDF digital", badge: "Prueba desarrollo", includes: ["Guía ficticia de validación"], digitalPolicy: { maxDownloads: 3, accessPeriodDays: 30, linkTtlMinutes: 30 } };
const publishedData = {
  name: "Guía de prueba (desarrollo)", shortDescription: "Producto digital ficticio para validación E2E Fase 8.1.",
  description: "Producto digital ficticio de desarrollo. No representa un producto comercial real de Pao Barzallo.",
  visible: true, availability: "AVAILABLE", priceCents: 1000, compareAtPriceCents: null, currency: "USD", taxConfig,
  attributes, status: "PUBLISHED", type: "DIGITAL", primaryImageId: template.primaryImageId,
};
const existing = await prisma.product.findUnique({ where: { siteId_slug: { siteId: site.id, slug } } });
const data = {
  name: "Guía de prueba (desarrollo)", slug, sku: "DEV-DIG-TEST", type: "DIGITAL",
  shortDescription: publishedData.shortDescription, description: publishedData.description,
  primaryImageId: template.primaryImageId, priceCents: 1000, compareAtPriceCents: null, currency: "USD",
  taxConfig, availability: "AVAILABLE", visible: true, featured: false, sortOrder: 98, status: "PUBLISHED",
  publishedData, attributes, publishedAt: new Date(),
};
const product = existing
  ? await prisma.product.update({ where: { id: existing.id }, data })
  : await prisma.product.create({ data: { ...data, tenantId: site.tenantId, siteId: site.id } });
await prisma.productCategoryAssignment.upsert({ where: { productId_categoryId: { productId: product.id, categoryId: category.id } }, update: {}, create: { tenantId: site.tenantId, siteId: site.id, productId: product.id, categoryId: category.id } });
if (template.primaryImageId) {
  await prisma.productImage.upsert({ where: { productId_mediaAssetId: { productId: product.id, mediaAssetId: template.primaryImageId } }, update: {}, create: { tenantId: site.tenantId, siteId: site.id, productId: product.id, mediaAssetId: template.primaryImageId, altText: data.name, position: 0 } });
}

const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");
const fileName = "guia-prueba-desarrollo.pdf";
const privateDir = path.join(root, "apps/backend/commerce-private", site.tenantId, site.id, product.id);
fs.mkdirSync(privateDir, { recursive: true });
fs.writeFileSync(path.join(privateDir, fileName), pdf);
const checksum = createHash("sha256").update(pdf).digest("hex");
const latest = await prisma.digitalAsset.findFirst({ where: { productId: product.id }, orderBy: { version: "desc" } });
await prisma.digitalAsset.updateMany({ where: { productId: product.id, active: true }, data: { active: false } });
const asset = await prisma.digitalAsset.findFirst({ where: { productId: product.id, fileName } });
const createdAsset = asset
  ? await prisma.digitalAsset.update({ where: { id: asset.id }, data: { active: true, checksum, sizeBytes: pdf.length, mimeType: "application/pdf", version: (latest?.version ?? 0) + 1, maxDownloads: 3, accessPeriodDays: 30 } })
  : await prisma.digitalAsset.create({ data: { tenantId: site.tenantId, siteId: site.id, productId: product.id, fileName, originalName: "guia-prueba-desarrollo.pdf", mimeType: "application/pdf", sizeBytes: pdf.length, checksum, version: (latest?.version ?? 0) + 1, active: true, maxDownloads: 3, accessPeriodDays: 30 } });

const result = { productId: product.id, slug, digitalAssetId: createdAsset.id, version: createdAsset.version, priceCents: 1000, currency: "USD", filePath: path.join(privateDir, fileName), checksum };
fs.mkdirSync(path.join(root, "docs/evidence"), { recursive: true });
fs.writeFileSync(path.join(root, "docs/evidence/phase8_1-dev-digital-product.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await prisma.$disconnect();
