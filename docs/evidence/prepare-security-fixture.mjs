/**
 * Crea un tenant/sitio B aislado para la prueba cruzada E2E Flow F.
 * Solo manipula el tenant de prueba con slug e2e-security-tenant-b.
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
const tenantSlug = "e2e-security-tenant-b";
const existing = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
if (existing) await prisma.tenant.delete({ where: { id: existing.id } });

const tenant = await prisma.tenant.create({ data: { name: "E2E Security Tenant B", slug: tenantSlug, status: "ACTIVE", contactEmail: "security.b@demo.invalid" } });
const site = await prisma.site.create({ data: { tenantId: tenant.id, name: "E2E Site B", slug: "e2e-security-site-b", domain: "security-b.demo.invalid", timezone: "America/Guayaquil", status: "ACTIVE" } });

// Página CMS B publicada
const page = await prisma.page.create({ data: { tenantId: tenant.id, siteId: site.id, title: "Página secreta B", slug: "pagina-b", status: "DRAFT" } });
const revision = await prisma.pageRevision.create({ data: { pageId: page.id, tenantId: tenant.id, siteId: site.id, version: 1, title: "Página secreta B", blocks: [{ id: "b1", type: "pageIntro", visible: true, position: 0, props: { eyebrow: "B", title: "Contenido privado tenant B", description: "No debe verse desde tenant A.", note: "" } }] } });
await prisma.page.update({ where: { id: page.id }, data: { draftRevisionId: revision.id, publishedRevisionId: revision.id, status: "PUBLISHED", publishedAt: new Date() } });

// Producto reservable B
const taxConfig = { taxable: true, taxClass: "development-test", taxRateBps: 0, pricesIncludeTax: true };
const product = await prisma.product.create({ data: { tenantId: tenant.id, siteId: site.id, name: "Servicio secreto B", slug: "servicio-secreto-b", sku: "SEC-B", type: "BOOKABLE_SERVICE", shortDescription: "B", description: "B", priceCents: 9900, currency: "USD", taxConfig, status: "PUBLISHED", availability: "AVAILABLE", visible: true, publishedData: { name: "Servicio secreto B", shortDescription: "B", description: "B", visible: true, availability: "AVAILABLE", priceCents: 9900, currency: "USD", taxConfig, attributes: {}, status: "PUBLISHED", type: "BOOKABLE_SERVICE" } } });
const schedule = await prisma.availabilitySchedule.create({ data: { tenantId: tenant.id, siteId: site.id, name: "Horario B", timezone: "America/Guayaquil", active: true, rules: { create: [{ dayOfWeek: 1, startMinute: 540, endMinute: 1020 }] } } });
const resource = await prisma.bookingResource.create({ data: { tenantId: tenant.id, siteId: site.id, name: "Profesional B", type: "PERSON", timezone: "America/Guayaquil", active: true, availabilityScheduleId: schedule.id } });
const service = await prisma.bookingService.create({ data: { tenantId: tenant.id, siteId: site.id, productId: product.id, durationMinutes: 60, modality: "VIRTUAL", capacity: 1, availabilityScheduleId: schedule.id, minNoticeMinutes: 0, maxHorizonDays: 365, slotIntervalMinutes: 30, active: true, meetingProvider: "MANUAL", resourceAssignments: { create: { tenantId: tenant.id, siteId: site.id, resourceId: resource.id } } } });
const start = new Date("2027-03-01T14:00:00.000Z");
const end = new Date("2027-03-01T15:00:00.000Z");
const booking = await prisma.booking.create({ data: { tenantId: tenant.id, siteId: site.id, bookingNumber: "RES-SEC-B-000001", serviceId: service.id, productId: product.id, resourceId: resource.id, origin: "ADMIN", status: "CONFIRMED", startsAt: start, endsAt: end, occupancyStartAt: start, occupancyEndAt: end, timezone: "America/Guayaquil", durationMinutes: 60, modality: "VIRTUAL", buyer: { firstName: "B", lastName: "Secreto", email: "secret.b@demo.invalid" }, buyerEmail: "secret.b@demo.invalid", buyerName: "B Secreto", productNameSnapshot: "Servicio secreto B", priceCents: 9900, currency: "USD", taxCents: 0, totalCents: 9900, confirmedAt: new Date() } });

// Producto digital/archivo/orden/grant B
const digitalProduct = await prisma.product.create({ data: { tenantId: tenant.id, siteId: site.id, name: "Archivo secreto B", slug: "archivo-secreto-b", sku: "SEC-DIG-B", type: "DIGITAL", shortDescription: "B", description: "B", priceCents: 1900, currency: "USD", taxConfig, status: "PUBLISHED", availability: "AVAILABLE", visible: true, publishedData: { name: "Archivo secreto B", shortDescription: "B", description: "B", visible: true, availability: "AVAILABLE", priceCents: 1900, currency: "USD", taxConfig, attributes: {}, status: "PUBLISHED", type: "DIGITAL" } } });
const pdf = Buffer.from("%PDF-1.4\n% tenant B secret\n%%EOF\n");
const fileName = "secreto-b.pdf";
const privateDir = path.join(root, "apps/backend/commerce-private", tenant.id, site.id, digitalProduct.id);
fs.mkdirSync(privateDir, { recursive: true });
fs.writeFileSync(path.join(privateDir, fileName), pdf);
const asset = await prisma.digitalAsset.create({ data: { tenantId: tenant.id, siteId: site.id, productId: digitalProduct.id, fileName, originalName: "secreto-b.pdf", mimeType: "application/pdf", sizeBytes: pdf.length, checksum: createHash("sha256").update(pdf).digest("hex"), version: 1, active: true, maxDownloads: 3, accessPeriodDays: 30 } });
const order = await prisma.order.create({ data: { tenantId: tenant.id, siteId: site.id, orderNumber: "ORD-SEC-B-000001", buyer: { firstName: "B", lastName: "Secreto", email: "secret.b@demo.invalid" }, billing: {}, currency: "USD", subtotalCents: 1900, discountCents: 0, taxCents: 0, totalCents: 1900, status: "CONFIRMED", paymentStatus: "PAID", fulfillmentStatus: "DELIVERED", termsVersion: "e2e", termsAcceptedAt: new Date(), idempotencyKey: "sec-b-order", items: { create: { tenantId: tenant.id, siteId: site.id, productId: digitalProduct.id, productName: "Archivo secreto B", sku: "SEC-DIG-B", productType: "DIGITAL", quantity: 1, unitPriceCents: 1900, subtotalCents: 1900, discountCents: 0, taxCents: 0, totalCents: 1900, currency: "USD", digitalAssetId: asset.id, digitalAssetVersion: 1 } } } });
const orderItem = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
const grant = await prisma.downloadGrant.create({ data: { tenantId: tenant.id, siteId: site.id, orderId: order.id, orderItemId: orderItem.id, buyerEmail: "secret.b@demo.invalid", productId: digitalProduct.id, productName: "Archivo secreto B", digitalAssetId: asset.id, assetVersion: 1, fileName, status: "ENABLED", environment: "SANDBOX", policySnapshot: { maxDownloads: 3, accessPeriodDays: 30, linkTtlMinutes: 30 }, maxDownloads: 3, accessExpiresAt: new Date(Date.now() + 86400000) } });

const result = { tenantId: tenant.id, tenantSlug, siteId: site.id, siteSlug: site.slug, pageId: page.id, productId: product.id, digitalProductId: digitalProduct.id, assetId: asset.id, bookingId: booking.id, orderId: order.id, grantId: grant.id, buyerEmail: "secret.b@demo.invalid" };
fs.writeFileSync(path.join(root, "docs/evidence/phase8_1-security-fixture.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await prisma.$disconnect();
