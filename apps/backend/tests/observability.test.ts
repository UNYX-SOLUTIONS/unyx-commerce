import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signToken } from "../src/middleware/auth.js";
import { getSuperAdminOverview, retryFailedWorkGlobal } from "../src/modules/system/system.service.js";

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];

afterAll(async () => {
  if (createdUserIds.length) await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => undefined);
  if (createdTenantIds.length) await prisma.tenant.deleteMany({ where: { id: { in: createdTenantIds } } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("Fase 9A - observabilidad y panel superadmin", () => {
  it("el endpoint de overview está reservado a superadministradores", async () => {
    const suffix = randomUUID().slice(0, 8);
    const tenant = await prisma.tenant.create({ data: { name: `Observability ${suffix}`, slug: `observability-${suffix}`, status: "ACTIVE", contactEmail: "obs@demo.invalid" } });
    createdTenantIds.push(tenant.id);
    const superAdmin = await prisma.user.create({ data: { email: `super-${suffix}@demo.invalid`, passwordHash: "x", name: "Super Test", role: "SUPER_ADMIN" } });
    const clientAdmin = await prisma.user.create({ data: { email: `client-${suffix}@demo.invalid`, passwordHash: "x", name: "Client Test", role: "CLIENT_ADMIN", tenantId: tenant.id } });
    createdUserIds.push(superAdmin.id, clientAdmin.id);
    const superToken = signToken({ id: superAdmin.id, email: superAdmin.email, role: "SUPER_ADMIN", tenantId: null });
    const clientToken = signToken({ id: clientAdmin.id, email: clientAdmin.email, role: "CLIENT_ADMIN", tenantId: tenant.id });
    expect((await request(app).get("/api/v1/admin/system/overview")).status).toBe(401);
    expect((await request(app).get("/api/v1/admin/system/overview").set("Authorization", `Bearer ${clientToken}`)).status).toBe(403);
    const ok = await request(app).get("/api/v1/admin/system/overview").set("Authorization", `Bearer ${superToken}`);
    expect(ok.status).toBe(200);
    expect(["development", "staging", "production"]).toContain(ok.body.environment.appEnv);
    expect(ok.body.database.status).toBe("up");
    expect(ok.body.storage.provider).toBe("local");
    expect(JSON.stringify(ok.body)).not.toContain("JWT_SECRET");
    expect(JSON.stringify(ok.body)).not.toContain("PAYMENT_ENCRYPTION_KEY");
  });

  it("resume alertas redactadas y reintenta trabajos globales solo de superadmin", async () => {
    const suffix = randomUUID().slice(0, 8);
    const tenant = await prisma.tenant.create({ data: { name: `Obs Queue ${suffix}`, slug: `obs-queue-${suffix}`, status: "ACTIVE", contactEmail: "obsq@demo.invalid" } });
    createdTenantIds.push(tenant.id);
    const site = await prisma.site.create({ data: { tenantId: tenant.id, name: `Obs Site ${suffix}`, slug: `obs-site-${suffix}`, timezone: "America/Guayaquil", status: "ACTIVE" } });
    const failed = await prisma.outboxEvent.create({ data: { tenantId: tenant.id, siteId: site.id, aggregateType: "Order", aggregateId: "agg-obs", type: "OBS_EVENT", status: "FAILED", attempts: 5, lastError: "Authorization: Bearer supersecrettoken password=otraclave" } });
    const job = await prisma.notificationJob.create({ data: { tenantId: tenant.id, siteId: site.id, event: "ORDER_RECEIVED", recipientEmail: "privado.obs@demo.invalid", status: "FAILED", attempts: 5, lastError: "token=secretjobtoken" } });
    const overview = await getSuperAdminOverview();
    const serialized = JSON.stringify(overview);
    expect(serialized).not.toContain("supersecrettoken");
    expect(serialized).not.toContain("otraclave");
    expect(serialized).not.toContain("secretjobtoken");
    expect(serialized).not.toContain("privado.obs@demo.invalid");
    expect(overview.alerts.some((alert) => alert.code === "OUTBOX_FAILED")).toBe(true);
    expect(overview.queues.outbox.failed.some((row) => row.id === failed.id)).toBe(true);
    expect(overview.queues.notifications.failed.some((row) => row.id === job.id && row.recipientEmailMasked === "p***@demo.invalid")).toBe(true);
    const result = await retryFailedWorkGlobal("super-test", { outboxIds: [failed.id], notificationJobIds: [job.id] });
    expect(result).toMatchObject({ outboxRetried: 1, notificationJobsRetried: 1, affectedScopes: 1 });
    expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: failed.id } })).status).toBe("PENDING");
    expect((await prisma.notificationJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("PENDING");
    const audit = await prisma.notificationEvent.findFirst({ where: { tenantId: tenant.id, siteId: site.id, type: "WORKER_RETRY_REQUESTED" } });
    expect(audit).toBeTruthy();
  });
});
