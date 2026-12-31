import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/config/prisma.js";
import { getSetupChecklist } from "../src/modules/setup/setup.service.js";
import { getWorkerDiagnostics, retryFailedWork } from "../src/modules/system/system.service.js";

const createdTenants: string[] = [];
async function createSiteFixture() {
  const suffix = randomUUID().slice(0, 8);
  const tenant = await prisma.tenant.create({ data: { name: `Setup Test ${suffix}`, slug: `setup-test-${suffix}`, status: "ACTIVE", contactEmail: "setup@demo.invalid" } });
  createdTenants.push(tenant.id);
  const site = await prisma.site.create({ data: { tenantId: tenant.id, name: `Setup Site ${suffix}`, slug: `setup-site-${suffix}`, timezone: "America/Guayaquil", status: "ACTIVE" } });
  return { tenant, site, scope: { tenantId: tenant.id, siteId: site.id, site } };
}

afterAll(async () => {
  if (createdTenants.length) await prisma.tenant.deleteMany({ where: { id: { in: createdTenants } } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("Fase 8.1 - asistente de configuración y diagnóstico de worker", () => {
  it("calcula el checklist con datos reales y adapta estados no aplicables", async () => {
    const { scope } = await createSiteFixture();
    const checklistEmpty = await getSetupChecklist(scope);
    const byKey = (list: Awaited<ReturnType<typeof getSetupChecklist>>, key: string) => list.items.find((item) => item.key === key)!;
    expect(byKey(checklistEmpty, "company").status).toBe("COMPLETED");
    expect(byKey(checklistEmpty, "visual_identity").status).toBe("PENDING");
    expect(byKey(checklistEmpty, "domain").status).toBe("PENDING");
    expect(byKey(checklistEmpty, "products").status).toBe("PENDING");
    expect(byKey(checklistEmpty, "categories").status).toBe("NOT_APPLICABLE");
    expect(byKey(checklistEmpty, "services").status).toBe("NOT_APPLICABLE");
    expect(byKey(checklistEmpty, "resources").status).toBe("NOT_APPLICABLE");
    expect(byKey(checklistEmpty, "availability").status).toBe("NOT_APPLICABLE");
    expect(byKey(checklistEmpty, "digital_files").status).toBe("NOT_APPLICABLE");
    expect(checklistEmpty.summary.pending).toBeGreaterThan(0);

    const taxConfig = { taxable: true, taxClass: "development-test", taxRateBps: 0, pricesIncludeTax: true };
    const product = await prisma.product.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, name: "Guía checklist", slug: `guia-${randomUUID().slice(0, 6)}`, type: "DIGITAL", priceCents: 1000, currency: "USD", taxConfig, status: "PUBLISHED", visible: true, publishedData: { name: "Guía checklist", visible: true, availability: "AVAILABLE", priceCents: 1000, currency: "USD", taxConfig, type: "DIGITAL", status: "PUBLISHED" } as never } });
    const category = await prisma.productCategory.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, name: "Guías", slug: "guias-checklist", status: "PUBLISHED" } });
    await prisma.productCategoryAssignment.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, productId: product.id, categoryId: category.id } });
    const checklistWithProduct = await getSetupChecklist(scope);
    expect(byKey(checklistWithProduct, "products").status).toBe("COMPLETED");
    expect(byKey(checklistWithProduct, "categories").status).toBe("COMPLETED");
    expect(byKey(checklistWithProduct, "taxes").status).toBe("COMPLETED");
    expect(byKey(checklistWithProduct, "digital_files").status).toBe("ATTENTION");
    expect(checklistWithProduct.businessModels).toContain("DIGITAL_STORE");
    expect(byKey(checklistWithProduct, "services").status).toBe("NOT_APPLICABLE");
    // El checklist de otro tenant no mezcla datos.
    const other = await createSiteFixture();
    const otherChecklist = await getSetupChecklist(other.scope);
    expect(byKey(otherChecklist, "products").status).toBe("PENDING");
  });

  it("redacta secretos en diagnóstico, aísla por tenant y reintenta solo trabajos fallidos propios", async () => {
    const a = await createSiteFixture();
    const b = await createSiteFixture();
    const outboxA = await prisma.outboxEvent.create({ data: { tenantId: a.scope.tenantId, siteId: a.scope.siteId, aggregateType: "Order", aggregateId: "agg-a", type: "TEST_EVENT", status: "FAILED", attempts: 5, lastError: "SMTP password=supersecret123 token=abcdef123456 Authorization: Bearer secretbearer" } });
    const outboxB = await prisma.outboxEvent.create({ data: { tenantId: b.scope.tenantId, siteId: b.scope.siteId, aggregateType: "Order", aggregateId: "agg-b", type: "TEST_EVENT", status: "FAILED", attempts: 5, lastError: "tenant B secret" } });
    const jobA = await prisma.notificationJob.create({ data: { tenantId: a.scope.tenantId, siteId: a.scope.siteId, event: "ORDER_RECEIVED", recipientEmail: "persona.privada@demo.invalid", status: "FAILED", attempts: 5, lastError: "api_key=jobsecret999 Bearer abcxyz123" } });
    const jobB = await prisma.notificationJob.create({ data: { tenantId: b.scope.tenantId, siteId: b.scope.siteId, event: "ORDER_RECEIVED", recipientEmail: "otro@demo.invalid", status: "FAILED", attempts: 5, lastError: "other" } });
    const diagnostics = await getWorkerDiagnostics(a.scope);
    const serialized = JSON.stringify(diagnostics);
    expect(serialized).not.toContain("supersecret123");
    expect(serialized).not.toContain("abcdef123456");
    expect(serialized).not.toContain("secretbearer");
    expect(serialized).not.toContain("jobsecret999");
    expect(serialized).not.toContain("abcxyz123");
    expect(serialized).not.toContain("persona.privada@demo.invalid");
    expect(serialized).not.toContain(outboxB.id);
    expect(serialized).not.toContain(jobB.id);
    expect(diagnostics.outbox.failed.some((row) => row.id === outboxA.id)).toBe(true);
    expect(diagnostics.notifications.failed.some((row) => row.id === jobA.id)).toBe(true);
    expect(diagnostics.notifications.failed.find((row) => row.id === jobA.id)?.recipientEmailMasked).toMatch(/^p\*\*\*@demo\.invalid$/);
    await expect(retryFailedWork(a.scope, "admin-test", { outboxIds: [outboxA.id, outboxB.id], notificationJobIds: [jobA.id, jobB.id] })).resolves.toEqual({ outboxRetried: 1, notificationJobsRetried: 1 });
    expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: outboxA.id } })).status).toBe("PENDING");
    expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: outboxB.id } })).status).toBe("FAILED");
    expect((await prisma.notificationJob.findUniqueOrThrow({ where: { id: jobA.id } })).status).toBe("PENDING");
    expect((await prisma.notificationJob.findUniqueOrThrow({ where: { id: jobB.id } })).status).toBe("FAILED");
  });
});
