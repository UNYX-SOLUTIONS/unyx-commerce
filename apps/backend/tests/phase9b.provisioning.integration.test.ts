import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signToken } from "../src/middleware/auth.js";

const createdTenants: string[] = [];
const createdUsers: string[] = [];

function modulesMap(overrides: Record<string, boolean> = {}) {
  const base = {
    CMS: true, CATALOG: false, DIGITAL_PRODUCTS: false, PHYSICAL_PRODUCTS: false,
    SERVICES: false, BOOKINGS: false, PAYMENTS: false, NOTIFICATIONS: false,
    BUYER_MANAGEMENT: false, DIGITAL_DELIVERY: false,
  };
  return { ...base, ...overrides };
}

async function makeSuperAdmin() {
  const suffix = randomUUID().slice(0, 8);
  const user = await prisma.user.create({ data: { email: `super-p9b-${suffix}@demo.invalid`, passwordHash: "x", name: "Super 9B", role: "SUPER_ADMIN" } });
  createdUsers.push(user.id);
  return { user, token: signToken(user) };
}

afterAll(async () => {
  if (createdTenants.length) {
    await prisma.adminAuditLog.deleteMany({ where: { tenantId: { in: createdTenants } } }).catch(() => undefined);
    await prisma.tenant.deleteMany({ where: { id: { in: createdTenants } } }).catch(() => undefined);
  }
  if (createdUsers.length) await prisma.user.deleteMany({ where: { id: { in: createdUsers } } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("Fase 9B - aprovisionamiento multitenant, módulos, administradores y credenciales", () => {
  it("completa el ciclo de cliente/sitio/módulos/administrador/credenciales con auditoría, aislamiento y suspensión", async () => {
    const { user: superUser, token: superToken } = await makeSuperAdmin();
    const suffix = randomUUID().slice(0, 8);
    const slugA = `cliente-a-${suffix}`;
    const domainA = `sitio-a-${suffix}.demo.invalid`;
    const siteSlugA = `sitio-a-${suffix}`;

    // 1) Crear cliente A y sitio A con perfil mixto explícito.
    const createTenantRes = await request(app)
      .post("/api/tenants")
      .set("Authorization", `Bearer ${superToken}`)
      .send({
        name: `Cliente A ${suffix}`,
        legalName: `Cliente A S.A. ${suffix}`,
        taxId: "0990000000001",
        slug: slugA,
        contactEmail: `contacto-a-${suffix}@demo.invalid`,
        contactPhone: "+593990000001",
        country: "EC",
        currency: "USD",
        timezone: "America/Guayaquil",
        status: "ACTIVE",
        site: {
          name: `Sitio A ${suffix}`,
          slug: siteSlugA,
          domain: domainA,
          allowedOrigins: [`https://${domainA}`],
          locale: "es-EC",
          currency: "USD",
          timezone: "America/Guayaquil",
          environment: "STAGING",
          status: "ACTIVE",
          moduleProfile: "MIXED",
        },
      });
    expect(createTenantRes.status).toBe(201);
    expect(createTenantRes.body).toMatchObject({
      name: `Cliente A ${suffix}`,
      legalName: `Cliente A S.A. ${suffix}`,
      taxId: "0990000000001",
      slug: slugA,
      country: "EC",
      currency: "USD",
      timezone: "America/Guayaquil",
      status: "ACTIVE",
      usersCount: 0,
      adminsCount: 0,
    });
    const tenantA = createTenantRes.body;
    createdTenants.push(tenantA.id);
    expect(tenantA.sites).toHaveLength(1);
    expect(tenantA.sites[0]).toMatchObject({ slug: siteSlugA, domain: domainA, status: "ACTIVE", environment: "STAGING", moduleConfigSource: "site" });
    expect(tenantA.sites[0].modules.moduleProfile ?? tenantA.sites[0].modules.profile).toBe("MIXED");
    expect(tenantA.sites[0].modules.modules.CMS).toBe(true);
    expect(tenantA.sites[0].modules.modules.BOOKINGS).toBe(true);
    const siteA = tenantA.sites[0];

    // 2) Duplicados de slug y dominio.
    const dupTenant = await request(app).post("/api/tenants").set("Authorization", `Bearer ${superToken}`).send({ name: "Duplicado", slug: slugA });
    expect(dupTenant.status).toBe(409);
    expect(dupTenant.body.code).toBe("TENANT_SLUG_EXISTS");
    const dupSite = await request(app).post(`/api/tenants/${tenantA.id}/sites`).set("Authorization", `Bearer ${superToken}`).send({ name: "Sitio duplicado", slug: `otro-${suffix}`, domain: domainA, moduleProfile: "INFORMATIONAL" });
    expect(dupSite.status).toBe(409);
    expect(dupSite.body.code).toBe("SITE_DOMAIN_EXISTS");
    expect(await prisma.tenant.count({ where: { slug: slugA } })).toBe(1);
    expect(await prisma.site.count({ where: { domain: domainA } })).toBe(1);

    // 3) Invitar administrador A sin contraseña predeterminada.
    const inviteRes = await request(app)
      .post(`/api/tenants/${tenantA.id}/admins`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({ name: "Admin A", email: `admin-a-${suffix}@demo.invalid`, role: "CLIENT_ADMIN" });
    expect(inviteRes.status).toBe(201);
    expect(inviteRes.body).toMatchObject({ delivery: "MANUAL_LINK", emailSent: false });
    expect(inviteRes.body.activationUrl).toContain("/activar-admin?token=");
    expect(JSON.stringify(inviteRes.body.notice)).not.toContain(inviteRes.body.activationUrl.split("token=")[1]);
    const adminAId = inviteRes.body.admin.id as string;
    createdUsers.push(adminAId);
    const inactiveUser = await prisma.user.findUniqueOrThrow({ where: { id: adminAId } });
    expect(inactiveUser.active).toBe(false);
    expect(inactiveUser.role).toBe("CLIENT_ADMIN");
    expect(inactiveUser.tenantId).toBe(tenantA.id);
    const inviteToken = new URL(inviteRes.body.activationUrl, "http://localhost").searchParams.get("token")!;
    const storedToken = await prisma.adminAccessToken.findFirstOrThrow({ where: { userId: adminAId, purpose: "ACTIVATION" } });
    expect(storedToken.tokenHash).not.toBe(inviteToken);
    expect(JSON.stringify(storedToken)).not.toContain(inviteToken);
    expect(JSON.stringify(await prisma.adminAuditLog.findMany({ where: { tenantId: tenantA.id } }))).not.toContain(inviteToken);

    // Invitación duplicada rechazada.
    const dupInvite = await request(app).post(`/api/tenants/${tenantA.id}/admins`).set("Authorization", `Bearer ${superToken}`).send({ name: "Otro", email: `admin-a-${suffix}@demo.invalid` });
    expect(dupInvite.status).toBe(409);

    // 4) Aceptar invitación: política de contraseña, un solo uso y login.
    expect((await request(app).post("/api/auth/accept-admin-access").send({ token: inviteToken, password: "debil" })).status).toBe(400);
    const accepted = await request(app).post("/api/auth/accept-admin-access").send({ token: inviteToken, password: "AdminFase9B2026!" });
    expect(accepted.status).toBe(200);
    expect((await request(app).post("/api/auth/accept-admin-access").send({ token: inviteToken, password: "AdminFase9B2026!" })).status).toBe(400);
    const loginA = await request(app).post("/api/auth/login").send({ email: `admin-a-${suffix}@demo.invalid`, password: "AdminFase9B2026!" });
    expect(loginA.status).toBe(200);
    const clientToken1 = loginA.body.token as string;
    expect(loginA.body.user).toMatchObject({ role: "CLIENT_ADMIN", tenantId: tenantA.id });

    // 5) Desactivar/reactivar invalida sesiones previas.
    const deactivate = await request(app).patch(`/api/tenants/${tenantA.id}/admins/${adminAId}`).set("Authorization", `Bearer ${superToken}`).send({ active: false });
    expect(deactivate.status).toBe(200);
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${clientToken1}`)).status).toBe(401);
    expect((await request(app).post("/api/auth/login").send({ email: `admin-a-${suffix}@demo.invalid`, password: "AdminFase9B2026!" })).status).toBe(401);
    const reactivate = await request(app).patch(`/api/tenants/${tenantA.id}/admins/${adminAId}`).set("Authorization", `Bearer ${superToken}`).send({ active: true });
    expect(reactivate.status).toBe(200);
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${clientToken1}`)).status).toBe(401);
    const loginA2 = await request(app).post("/api/auth/login").send({ email: `admin-a-${suffix}@demo.invalid`, password: "AdminFase9B2026!" });
    expect(loginA2.status).toBe(200);

    // 6) Enlace de restablecimiento: invalida sesión y permite nueva contraseña.
    const reset = await request(app).post(`/api/tenants/${tenantA.id}/admins/${adminAId}/reset-link`).set("Authorization", `Bearer ${superToken}`).send({});
    expect(reset.status).toBe(201);
    expect(reset.body.emailSent).toBe(false);
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${loginA2.body.token}`)).status).toBe(401);
    const resetToken = new URL(reset.body.activationUrl, "http://localhost").searchParams.get("token")!;
    expect((await request(app).post("/api/auth/accept-admin-access").send({ token: resetToken, password: "NuevaClave9B2026!" })).status).toBe(200);
    const loginA3 = await request(app).post("/api/auth/login").send({ email: `admin-a-${suffix}@demo.invalid`, password: "NuevaClave9B2026!" });
    expect(loginA3.status).toBe(200);
    const clientToken = loginA3.body.token as string;

    // 7) Sitio B con perfil informativo (CMS-only) y validación de dependencias.
    const createSiteB = await request(app).post(`/api/tenants/${tenantA.id}/sites`).set("Authorization", `Bearer ${superToken}`).send({
      name: `Sitio informativo ${suffix}`, slug: `sitio-info-${suffix}`, domain: `info-${suffix}.demo.invalid`, environment: "STAGING", status: "ACTIVE", moduleProfile: "INFORMATIONAL",
    });
    expect(createSiteB.status).toBe(201);
    const siteInfo = createSiteB.body;
    expect(siteInfo.modules.modules.CMS).toBe(true);
    expect(siteInfo.modules.modules.CATALOG).toBe(false);
    expect(siteInfo.modules.modules.BOOKINGS).toBe(false);
    const invalidModules = await request(app).put(`/api/tenants/${tenantA.id}/sites/${siteInfo.id}/modules`).set("Authorization", `Bearer ${superToken}`).send({ profile: "CUSTOM", modules: modulesMap({ DIGITAL_PRODUCTS: true, CATALOG: false }) });
    expect(invalidModules.status).toBe(400);
    expect(invalidModules.body.code).toBe("MODULE_DEPENDENCY_INVALID");
    const validModules = await request(app).put(`/api/tenants/${tenantA.id}/sites/${siteInfo.id}/modules`).set("Authorization", `Bearer ${superToken}`).send({ profile: "INFORMATIONAL", modules: modulesMap({ CMS: true }) });
    expect(validModules.status).toBe(200);
    expect(validModules.body.modules.CMS).toBe(true);
    expect(validModules.body.modules.CATALOG).toBe(false);

    // Backend aplica módulos: CMS público permitido, catálogo/servicios bloqueados; checklist adapta no aplicables.
    expect((await request(app).get(`/api/v1/storefront/sites/${siteInfo.id}`)).status).toBe(200);
    const catalogBlocked = await request(app).get(`/api/v1/storefront/sites/${siteInfo.id}/catalog`);
    expect(catalogBlocked.status).toBe(403);
    expect(catalogBlocked.body.code).toBe("MODULE_DISABLED");
    const bookingsBlocked = await request(app).get(`/api/v1/storefront/sites/${siteInfo.id}/bookings/services`);
    expect(bookingsBlocked.status).toBe(403);
    expect(bookingsBlocked.body.code).toBe("MODULE_DISABLED");
    const commerceAdminBlocked = await request(app).get(`/api/v1/admin/commerce/products?siteId=${siteInfo.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`);
    expect(commerceAdminBlocked.status).toBe(403);
    expect(commerceAdminBlocked.body.code).toBe("MODULE_DISABLED");
    const checklist = await request(app).get(`/api/v1/admin/setup/checklist?siteId=${siteInfo.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`);
    expect(checklist.status).toBe(200);
    expect(checklist.body.items.find((item: { key: string }) => item.key === "products").status).toBe("NOT_APPLICABLE");
    expect(checklist.body.items.find((item: { key: string }) => item.key === "payments").status).toBe("NOT_APPLICABLE");
    expect(checklist.body.items.find((item: { key: string }) => item.key === "visual_identity").status).not.toBe("NOT_APPLICABLE");

    // 8) Credenciales Storefront: secreto una vez, hash, auth, rotación y revocación.
    const credCreate = await request(app).post(`/api/tenants/${tenantA.id}/sites/${siteA.id}/storefront-credentials`).set("Authorization", `Bearer ${superToken}`).send({ name: "Storefront A", allowedOrigins: [`https://${domainA}`] });
    expect(credCreate.status).toBe(201);
    const key1 = credCreate.body.secretOnce as string;
    expect(credCreate.body.publicKey).toMatch(/^unyx_sf_/);
    expect(key1.startsWith(`${credCreate.body.publicKey}.`)).toBe(true);
    expect(credCreate.body.credential.keyPrefix).toBe(credCreate.body.publicKey);
    expect(JSON.stringify(credCreate.body.credential)).not.toContain(key1);
    const credRow = await prisma.storefrontCredential.findUniqueOrThrow({ where: { id: credCreate.body.credential.id } });
    expect(credRow.keyHash).not.toContain(key1.split(".")[1]);
    expect(JSON.stringify(await prisma.adminAuditLog.findMany({ where: { tenantId: tenantA.id } }))).not.toContain(key1);

    const listCreds = await request(app).get(`/api/tenants/${tenantA.id}/sites/${siteA.id}/storefront-credentials`).set("Authorization", `Bearer ${superToken}`);
    expect(listCreds.status).toBe(200);
    expect(JSON.stringify(listCreds.body)).not.toContain(key1);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`)).status).toBe(401);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", "unyx_sf_invalid.secret")).status).toBe(401);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key1)).status).toBe(200);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key1).set("Origin", "https://otro.invalid")).status).toBe(403);

    const rotated = await request(app).post(`/api/tenants/${tenantA.id}/sites/${siteA.id}/storefront-credentials/${credCreate.body.credential.id}/rotate`).set("Authorization", `Bearer ${superToken}`).send({});
    expect(rotated.status).toBe(200);
    const key2 = rotated.body.secretOnce as string;
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key1)).status).toBe(401);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key2)).status).toBe(200);

    const revoked = await request(app).post(`/api/tenants/${tenantA.id}/sites/${siteA.id}/storefront-credentials/${rotated.body.credential.id}/revoke`).set("Authorization", `Bearer ${superToken}`).send({});
    expect(revoked.status).toBe(200);
    expect(revoked.body.status).toBe("REVOKED");
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key2)).status).toBe(401);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`)).status).toBe(401);
    const credNew = await request(app).post(`/api/tenants/${tenantA.id}/sites/${siteA.id}/storefront-credentials`).set("Authorization", `Bearer ${superToken}`).send({ name: "Storefront A v3" });
    expect(credNew.status).toBe(201);
    const key3 = credNew.body.secretOnce as string;
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key3)).status).toBe(200);

    // 9) Almacenamiento local por sitio y auditoría.
    const storageSave = await request(app).put(`/api/v1/admin/storage/config?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({ provider: "local", privateProvider: "local" });
    expect(storageSave.status).toBe(200);
    expect(storageSave.body).toMatchObject({ provider: "local", privateProvider: "local", source: "site" });
    const storageOverview = await request(app).get(`/api/v1/admin/storage/overview?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`);
    expect(storageOverview.status).toBe(200);
    expect(storageOverview.body.provider).toBe("local");

    // 10) Suspensión de sitio y cliente: Storefront bloqueado, historial/lectura administrativa conservado, reactivación.
    expect((await request(app).put(`/api/tenants/${tenantA.id}/sites/${siteA.id}`).set("Authorization", `Bearer ${superToken}`).send({ status: "SUSPENDED" })).status).toBe(200);
    const suspendedStorefront = await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key3);
    expect(suspendedStorefront.status).toBe(403);
    expect(suspendedStorefront.body.code).toBe("SITE_SUSPENDED");
    expect((await request(app).get(`/api/v1/admin/setup/checklist?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`)).status).toBe(200);
    const suspendedAdminWrite = await request(app).put(`/api/v1/admin/storage/config?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({ provider: "local" });
    expect(suspendedAdminWrite.status).toBe(200); // almacenamiento no es operación comercial; sigue permitido
    expect((await request(app).put(`/api/tenants/${tenantA.id}/sites/${siteA.id}`).set("Authorization", `Bearer ${superToken}`).send({ status: "ACTIVE" })).status).toBe(200);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key3)).status).toBe(200);

    expect((await request(app).put(`/api/tenants/${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({ status: "SUSPENDED" })).status).toBe(200);
    const tenantSuspended = await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key3);
    expect(tenantSuspended.status).toBe(403);
    expect(tenantSuspended.body.code).toBe("TENANT_SUSPENDED");
    expect((await request(app).put(`/api/tenants/${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({ status: "ACTIVE" })).status).toBe(200);

    // 11) Cliente B, aislamiento cruzado y permisos de aprovisionamiento.
    const createTenantB = await request(app).post("/api/tenants").set("Authorization", `Bearer ${superToken}`).send({
      name: `Cliente B ${suffix}`, slug: `cliente-b-${suffix}`, status: "ACTIVE", contactEmail: `b-${suffix}@demo.invalid`,
      site: { name: `Sitio B ${suffix}`, slug: `sitio-b-${suffix}`, domain: `sitio-b-${suffix}.demo.invalid`, environment: "STAGING", status: "ACTIVE", moduleProfile: "INFORMATIONAL" },
    });
    expect(createTenantB.status).toBe(201);
    const tenantB = createTenantB.body;
    const siteOfB = tenantB.sites[0];
    createdTenants.push(tenantB.id);
    const listAsA = await request(app).get("/api/tenants").set("Authorization", `Bearer ${clientToken}`);
    expect(listAsA.status).toBe(200);
    expect(listAsA.body.data.map((item: { id: string }) => item.id)).toEqual([tenantA.id]);
    expect((await request(app).get(`/api/tenants/${tenantB.id}`).set("Authorization", `Bearer ${clientToken}`)).status).toBe(403);
    expect((await request(app).get(`/api/tenants/${tenantB.id}/sites`).set("Authorization", `Bearer ${clientToken}`)).status).toBe(403);
    expect((await request(app).post(`/api/tenants/${tenantB.id}/sites`).set("Authorization", `Bearer ${clientToken}`).send({ name: "Intruso", slug: "intruso", moduleProfile: "INFORMATIONAL" })).status).toBe(403);
    expect((await request(app).post(`/api/tenants/${tenantA.id}/admins`).set("Authorization", `Bearer ${clientToken}`).send({ name: "No", email: `nope-${suffix}@demo.invalid` })).status).toBe(403);
    expect((await request(app).get("/api/tenants/meta/profiles").set("Authorization", `Bearer ${clientToken}`)).status).toBe(403);
    expect((await request(app).get(`/api/v1/admin/setup/checklist?siteId=${siteOfB.id}&tenantId=${tenantB.id}`).set("Authorization", `Bearer ${superToken}`)).status).toBe(200);
    // Aislamiento de credenciales: la clave de A no autentica en B y la de B no autentica en A.
    expect((await request(app).get(`/api/v1/storefront/sites/${siteInfo.id}`)).status).toBe(200);
    const credB = await request(app).post(`/api/tenants/${tenantB.id}/sites/${siteOfB.id}/storefront-credentials`).set("Authorization", `Bearer ${superToken}`).send({ name: "Storefront B" });
    expect(credB.status).toBe(201);
    const keyB = credB.body.secretOnce as string;
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", key3)).status).toBe(200);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("x-storefront-key", keyB)).status).toBe(401);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteOfB.id}`).set("x-storefront-key", keyB)).status).toBe(200);
    expect((await request(app).get(`/api/v1/storefront/sites/${siteOfB.id}`).set("x-storefront-key", key3)).status).toBe(401);

    // 12) Auditoría completa sin secretos y sin duplicados.
    const audit = await prisma.adminAuditLog.findMany({ where: { OR: [{ tenantId: tenantA.id }, { tenantId: tenantB.id }] } });
    const actions = new Set(audit.map((entry) => entry.action));
    for (const expected of ["TENANT_AND_SITE_CREATED", "SITE_CREATED", "SITE_MODULES_UPDATED", "ADMIN_INVITED", "ADMIN_DEACTIVATED", "ADMIN_ACTIVATED", "ADMIN_RESET_LINK_CREATED", "STOREFRONT_CREDENTIAL_CREATED", "STOREFRONT_CREDENTIAL_ROTATED", "STOREFRONT_CREDENTIAL_REVOKED", "STORAGE_CONFIG_UPDATED", "SITE_SUSPENDED", "SITE_REACTIVATED", "TENANT_SUSPENDED", "TENANT_ACTIVATED"]) {
      expect(actions.has(expected), `falta auditoría ${expected}`).toBe(true);
    }
    const auditText = JSON.stringify(audit);
    expect(auditText).not.toContain("AdminFase9B2026!");
    expect(auditText).not.toContain("NuevaClave9B2026!");
    expect(auditText).not.toContain(inviteToken);
    expect(auditText).not.toContain(resetToken);
    expect(auditText).not.toContain(key1);
    expect(auditText).not.toContain(key2);
    expect(auditText).not.toContain(key3);
    expect(await prisma.tenant.count({ where: { slug: slugA } })).toBe(1);
    expect(await prisma.site.count({ where: { slug: siteSlugA } })).toBe(1);
    expect(await prisma.user.count({ where: { email: `admin-a-${suffix}@demo.invalid` } })).toBe(1);
    expect(superUser.email).toContain("super-p9b-");
  });
});

