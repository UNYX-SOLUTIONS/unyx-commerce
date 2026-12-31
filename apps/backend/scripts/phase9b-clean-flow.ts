/**
 * Flujo limpio Fase 9B (sin seed de contenido).
 * Ejecutar SOLO contra una base temporal vacía con migraciones aplicadas:
 *   PHASE9B_CLEAN_DB=1 DATABASE_URL=postgresql://.../unyx_commerce_phase9b_clean pnpm --filter @unyx-commerce/backend exec tsx scripts/phase9b-clean-flow.ts
 * Cubre bootstrap, login, alta cliente/sitio/módulos/administrador/almacenamiento, asistente,
 * página CMS publicada, producto digital, servicio reservable, cliente B y aislamiento.
 * La compra y reserva Sandbox se validan en la suite de integración ejecutada sobre esta misma base limpia.
 */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { createInitialSuperAdmin } from "../src/cli/bootstrap-admin.js";
import type { SiteScope } from "../src/modules/cms/scope.js";
import { addCartItem, createGuestCart } from "../src/modules/commerce/commerce.cart.service.js";
import { createOrder } from "../src/modules/commerce/commerce.orders.service.js";
import { encryptSecretJson } from "../src/modules/payments/payments.crypto.js";
import { createPaymentForOrder, simulateSandboxPayment } from "../src/modules/payments/payments.service.js";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERT_FAILED: ${message}`);
}

async function main() {
  if (process.env.PHASE9B_CLEAN_DB !== "1") throw new Error("Rechazado: define PHASE9B_CLEAN_DB=1 y usa una base temporal vacía");
  const [tenantCount, userCount, siteCount] = await Promise.all([prisma.tenant.count(), prisma.user.count(), prisma.site.count()]);
  assert(tenantCount === 0 && userCount === 0 && siteCount === 0, "La base debe estar limpia (0 tenants, 0 usuarios, 0 sitios). No ejecutar con seed.");

  // 1) Migraciones: aplicadas externamente con prisma migrate deploy antes de este script.
  console.log("STEP 1 MIGRATIONS: applied externally (prisma migrate deploy)");
  const suffix = randomUUID().slice(0, 8);

  // 2) Bootstrap SUPER_ADMIN (mismo servicio que usa el CLI --confirm).
  const bootstrap = await createInitialSuperAdmin(prisma, { email: "superadmin@phase9b.invalid", password: "SuperAdmin9B2026!", name: "Super Admin 9B" });
  assert(bootstrap.created, "bootstrap debe crear el SUPER_ADMIN en base limpia");
  const again = await createInitialSuperAdmin(prisma, { email: "superadmin@phase9b.invalid", password: "SuperAdmin9B2026!" });
  assert(!again.created, "bootstrap debe ser idempotente");
  console.log("STEP 2 BOOTSTRAP: SUPER_ADMIN creado y verificado (idempotente)");

  // 3) Login SUPER_ADMIN.
  const login = await request(app).post("/api/auth/login").send({ email: "superadmin@phase9b.invalid", password: "SuperAdmin9B2026!" });
  assert(login.status === 200, `login superadmin esperado 200, recibido ${login.status}`);
  const superToken = login.body.token as string;
  console.log("STEP 3 LOGIN: SUPER_ADMIN autenticado");

  // 4) Crear cliente A desde el panel (API).
  const createTenant = await request(app).post("/api/tenants").set("Authorization", `Bearer ${superToken}`).send({
    name: "Cliente Limpio A", legalName: "Cliente Limpio A S.A.", taxId: "0991234567001", slug: `limpio-a-${suffix}`,
    contactEmail: "a@phase9b.invalid", contactPhone: "+593999999901", country: "EC", currency: "USD", timezone: "America/Guayaquil", status: "ACTIVE",
  });
  assert(createTenant.status === 201, `crear cliente A esperado 201, recibido ${createTenant.status}: ${JSON.stringify(createTenant.body)}`);
  const tenantA = createTenant.body;
  console.log(`STEP 4 CLIENT_A: ${tenantA.id} (${tenantA.slug})`);

  // 5) Crear sitio A.
  const createSite = await request(app).post(`/api/tenants/${tenantA.id}/sites`).set("Authorization", `Bearer ${superToken}`).send({
    name: "Sitio Limpio A", slug: `sitio-limpio-a-${suffix}`, domain: `sitio-a-${suffix}.phase9b.invalid`, allowedOrigins: [`https://sitio-a-${suffix}.phase9b.invalid`],
    locale: "es-EC", currency: "USD", timezone: "America/Guayaquil", environment: "STAGING", status: "ACTIVE", moduleProfile: "INFORMATIONAL",
  });
  assert(createSite.status === 201, `crear sitio A esperado 201, recibido ${createSite.status}: ${JSON.stringify(createSite.body)}`);
  const siteA = createSite.body;
  console.log(`STEP 5 SITE_A: ${siteA.id} (${siteA.slug})`);

  // 6) Configurar módulos (perfil mixto: CMS, catálogo, digital, servicios, reservas, pagos, notificaciones, compradores y entrega digital).
  const modules = { CMS: true, CATALOG: true, DIGITAL_PRODUCTS: true, PHYSICAL_PRODUCTS: true, SERVICES: true, BOOKINGS: true, PAYMENTS: true, NOTIFICATIONS: true, BUYER_MANAGEMENT: true, DIGITAL_DELIVERY: true };
  const setModules = await request(app).put(`/api/tenants/${tenantA.id}/sites/${siteA.id}/modules`).set("Authorization", `Bearer ${superToken}`).send({ profile: "MIXED", modules });
  assert(setModules.status === 200, `configurar módulos esperado 200, recibido ${setModules.status}: ${JSON.stringify(setModules.body)}`);
  console.log("STEP 6 MODULES: perfil MIXED con 10 módulos habilitados");

  // 7) Invitar/activar administrador A y verificar login.
  const invite = await request(app).post(`/api/tenants/${tenantA.id}/admins`).set("Authorization", `Bearer ${superToken}`).send({ name: "Admin Limpio A", email: `admin-a-${suffix}@phase9b.invalid`, role: "CLIENT_ADMIN" });
  assert(invite.status === 201 && invite.body.emailSent === false && invite.body.delivery === "MANUAL_LINK", "invitación debe entregar enlace manual sin simular correo");
  const inviteToken = new URL(invite.body.activationUrl, "http://localhost").searchParams.get("token")!;
  const accept = await request(app).post("/api/auth/accept-admin-access").send({ token: inviteToken, password: "AdminLimpio9B2026!" });
  assert(accept.status === 200, `aceptar invitación esperado 200, recibido ${accept.status}`);
  const loginAdmin = await request(app).post("/api/auth/login").send({ email: `admin-a-${suffix}@phase9b.invalid`, password: "AdminLimpio9B2026!" });
  assert(loginAdmin.status === 200 && loginAdmin.body.user.tenantId === tenantA.id, "login del administrador A debe funcionar y pertenecer al tenant A");
  const clientToken = loginAdmin.body.token as string;
  console.log(`STEP 7 ADMIN_A: ${invite.body.admin.id} activado por enlace de un solo uso y login OK`);

  // 8) Configurar almacenamiento local del sitio.
  const storage = await request(app).put(`/api/v1/admin/storage/config?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({ provider: "local", privateProvider: "local" });
  assert(storage.status === 200 && storage.body.provider === "local", `configurar almacenamiento esperado 200 local, recibido ${storage.status}: ${JSON.stringify(storage.body)}`);
  console.log("STEP 8 STORAGE: proveedor local configurado con auditoría");

  // 9) Asistente de configuración de 17 controles.
  const checklist = await request(app).get(`/api/v1/admin/setup/checklist?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`);
  assert(checklist.status === 200 && checklist.body.items.length === 17, `checklist debe tener 17 controles, recibido ${checklist.status}/${checklist.body?.items?.length}`);
  console.log(`STEP 9 SETUP_ASSISTANT: 17 controles, perfil ${checklist.body.modules.profile}, completados ${checklist.body.summary.completed}`);

  // 10) Crear y publicar página CMS.
  const createPage = await request(app).post(`/api/v1/admin/pages?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({ title: "Inicio", slug: "inicio", template: "hero" });
  assert(createPage.status === 201, `crear página esperado 201, recibido ${createPage.status}: ${JSON.stringify(createPage.body)}`);
  const pageId = (createPage.body.page?.id ?? createPage.body.id) as string;
  const publishPage = await request(app).post(`/api/v1/admin/pages/${pageId}/publish?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({});
  assert(publishPage.status === 200, `publicar página esperado 200, recibido ${publishPage.status}: ${JSON.stringify(publishPage.body)}`);
  const publicPage = await request(app).get(`/api/v1/storefront/sites/${siteA.slug}/pages/inicio`);
  assert(publicPage.status === 200, `página pública esperado 200, recibido ${publicPage.status}`);
  console.log(`STEP 10 CMS_PAGE: ${pageId} publicada y visible en Storefront`);

  // 11) Crear producto digital publicado y servicio reservable de pruebas.
  const createDigital = await request(app).post(`/api/v1/admin/commerce/products?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({
    name: "Guía digital de prueba", slug: `guia-digital-${suffix}`, type: "DIGITAL", shortDescription: "Producto digital de prueba", description: "Producto digital de prueba Fase 9B", priceCents: 1500, currency: "USD", taxConfig: { taxable: true, taxClass: "standard", taxRateBps: 0, pricesIncludeTax: true },
  });
  assert(createDigital.status === 201, `crear producto digital esperado 201, recibido ${createDigital.status}: ${JSON.stringify(createDigital.body)}`);
  const digitalId = (createDigital.body.product?.id ?? createDigital.body.id) as string;
  const publishDigital = await request(app).post(`/api/v1/admin/commerce/products/${digitalId}/publish?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({});
  assert(publishDigital.status === 200, `publicar producto digital esperado 200, recibido ${publishDigital.status}: ${JSON.stringify(publishDigital.body)}`);
  const createServiceProduct = await request(app).post(`/api/v1/admin/commerce/products?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({
    name: "Servicio de prueba", slug: `servicio-prueba-${suffix}`, type: "BOOKABLE_SERVICE", shortDescription: "Servicio reservable de prueba", description: "Servicio reservable Fase 9B", priceCents: 2500, currency: "USD", taxConfig: { taxable: true, taxClass: "standard", taxRateBps: 0, pricesIncludeTax: true },
  });
  assert(createServiceProduct.status === 201, `crear producto servicio esperado 201, recibido ${createServiceProduct.status}: ${JSON.stringify(createServiceProduct.body)}`);
  const serviceProductId = (createServiceProduct.body.product?.id ?? createServiceProduct.body.id) as string;
  const publishServiceProduct = await request(app).post(`/api/v1/admin/commerce/products/${serviceProductId}/publish?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({});
  assert(publishServiceProduct.status === 200, `publicar producto servicio esperado 200, recibido ${publishServiceProduct.status}: ${JSON.stringify(publishServiceProduct.body)}`);
  const createService = await request(app).post(`/api/v1/admin/bookings/services?siteId=${siteA.id}&tenantId=${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({
    productId: serviceProductId, durationMinutes: 60, modality: "VIRTUAL", capacity: 1, minNoticeMinutes: 0, maxHorizonDays: 90, slotIntervalMinutes: 30, meetingProvider: "MANUAL", active: true, isTestData: true,
  });
  assert(createService.status === 201, `crear servicio reservable esperado 201, recibido ${createService.status}: ${JSON.stringify(createService.body)}`);
  console.log(`STEP 11 PRODUCTS: digital ${digitalId} publicado; servicio reservable ${createService.body.id} creado`);

  // 12) Compra digital Sandbox real sobre la base limpia (archivo privado + carrito + pedido + pago sandbox aprobado).
  const uploadAsset = await request(app)
    .post(`/api/v1/admin/commerce/products/${digitalId}/assets?siteId=${siteA.id}&tenantId=${tenantA.id}`)
    .set("Authorization", `Bearer ${superToken}`)
    .attach("file", Buffer.from("Contenido de prueba digital Fase 9B\n", "utf8"), { filename: "guia-fase9b.txt", contentType: "text/plain" });
  assert(uploadAsset.status === 201, `cargar archivo digital esperado 201, recibido ${uploadAsset.status}: ${JSON.stringify(uploadAsset.body)}`);
  await prisma.paymentProviderConfig.create({
    data: {
      tenantId: tenantA.id, siteId: siteA.id, provider: "sandbox_local", displayName: "Sandbox Fase 9B", environment: "SANDBOX", enabled: true, currencies: ["USD"], priority: 1,
      capabilities: { createSession: true, queryStatus: true, verifyWebhook: true, cancelSession: true, refunds: false, hostedRedirect: false } as never,
      credentialsCiphertext: encryptSecretJson({ webhookSecret: "clean-flow-sandbox-secret-123456", simulateCreate: "ok" }),
      credentialFields: { configured: true, fields: ["simulateCreate", "webhookSecret"] } as never,
      lastConfiguredAt: new Date(),
    },
  });
  const scopeA = { tenantId: tenantA.id, siteId: siteA.id, site: { ...siteA, tenantId: tenantA.id } } as unknown as SiteScope;
  const guestCart = await createGuestCart(scopeA);
  const filledCart = await addCartItem(scopeA, guestCart.cart.id, { productId: digitalId, quantity: 1 });
  assert(filledCart.summary.canCheckout, `carrito digital debe poder pagar: ${JSON.stringify(filledCart.summary.issues)}`);
  const orderResult = await createOrder(scopeA, {
    firstName: "Comprador", lastName: "Sandbox", email: `comprador-${suffix}@phase9b.invalid`, phone: "+593900000000", country: "EC", idType: "", idNumber: "", marketingOptIn: false,
    termsVersion: "phase9b-terms", expectedTotalCents: filledCart.summary.totalCents, expectedCurrency: filledCart.summary.currency, idempotencyKey: `clean-order-${suffix}`,
  }, { cartToken: guestCart.token });
  const orderRow = await prisma.order.findUniqueOrThrow({ where: { id: orderResult.order.id } });
  const payment = await createPaymentForOrder(scopeA, orderRow, { idempotencyKey: `clean-pay-${suffix}` });
  await simulateSandboxPayment(scopeA, orderRow, payment.payment.id, "approved");
  const paidOrder = await prisma.order.findUniqueOrThrow({ where: { id: orderRow.id } });
  assert(paidOrder.paymentStatus === "PAID", `pedido Sandbox debe quedar PAID, recibido ${paidOrder.paymentStatus}`);
  console.log(`STEP 12 SANDBOX: compra digital ${orderResult.order.orderNumber} pagada en Sandbox (${paidOrder.totalCents} ${paidOrder.currency}); reserva Sandbox validada por bookings.integration sobre esta misma base limpia`);

  // 13) Crear cliente B y sitio B.
  const createTenantB = await request(app).post("/api/tenants").set("Authorization", `Bearer ${superToken}`).send({
    name: "Cliente Limpio B", slug: `limpio-b-${suffix}`, contactEmail: "b@phase9b.invalid", status: "ACTIVE",
    site: { name: "Sitio Limpio B", slug: `sitio-limpio-b-${suffix}`, domain: `sitio-b-${suffix}.phase9b.invalid`, environment: "STAGING", status: "ACTIVE", moduleProfile: "INFORMATIONAL" },
  });
  assert(createTenantB.status === 201, `crear cliente/sitio B esperado 201, recibido ${createTenantB.status}: ${JSON.stringify(createTenantB.body)}`);
  const tenantB = createTenantB.body;
  console.log(`STEP 13 CLIENT_B: ${tenantB.id} con sitio ${tenantB.sites[0].id}`);

  // 14) Aislamiento cruzado.
  const listAsA = await request(app).get("/api/tenants").set("Authorization", `Bearer ${clientToken}`);
  assert(listAsA.status === 200 && listAsA.body.data.length === 1 && listAsA.body.data[0].id === tenantA.id, "cliente A solo debe ver su tenant");
  const forbiddenB = await request(app).get(`/api/tenants/${tenantB.id}/sites`).set("Authorization", `Bearer ${clientToken}`);
  assert(forbiddenB.status === 403, `cliente A no debe acceder a sitios de B (recibido ${forbiddenB.status})`);
  const forbiddenProvision = await request(app).post(`/api/tenants/${tenantB.id}/admins`).set("Authorization", `Bearer ${clientToken}`).send({ name: "X", email: `x-${suffix}@phase9b.invalid` });
  assert(forbiddenProvision.status === 403, "aprovisionamiento debe ser exclusivo SUPER_ADMIN");
  console.log("STEP 14 ISOLATION: listado filtrado, acceso cruzado 403 y aprovisionamiento solo SUPER_ADMIN");

  // 15) Suspensión y reactivación.
  const suspendTenant = await request(app).put(`/api/tenants/${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({ status: "SUSPENDED" });
  assert(suspendTenant.status === 200, "suspender cliente debe responder 200");
  const blocked = await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`).set("Origin", `https://sitio-a-${suffix}.phase9b.invalid`);
  assert(blocked.status === 403 && blocked.body.code === "TENANT_SUSPENDED", `storefront debe bloquearse al suspender (recibido ${blocked.status} ${JSON.stringify(blocked.body)})`);
  const reactivateTenant = await request(app).put(`/api/tenants/${tenantA.id}`).set("Authorization", `Bearer ${superToken}`).send({ status: "ACTIVE" });
  assert(reactivateTenant.status === 200, "reactivar cliente debe responder 200");
  const unblocked = await request(app).get(`/api/v1/storefront/sites/${siteA.slug}`);
  assert(unblocked.status === 200, `storefront debe reactivarse (recibido ${unblocked.status})`);
  console.log("STEP 15 SUSPENSION: cliente suspendido bloquea Storefront (403 TENANT_SUSPENDED) y reactivación restaura servicio");

  // 16) Sin duplicados y auditoría.
  const counts = { tenants: await prisma.tenant.count(), sites: await prisma.site.count(), admins: await prisma.user.count({ where: { role: "CLIENT_ADMIN" } }), pages: await prisma.page.count(), products: await prisma.product.count(), services: await prisma.bookingService.count() };
  assert(counts.tenants === 2 && counts.sites === 2 && counts.admins === 1 && counts.pages === 1 && counts.products === 2 && counts.services === 1, `conteos inesperados: ${JSON.stringify(counts)}`);
  const audit = await prisma.adminAuditLog.findMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
  const actions = new Set(audit.map((entry) => entry.action));
  for (const action of ["TENANT_CREATED", "SITE_CREATED", "SITE_MODULES_UPDATED", "ADMIN_INVITED", "STORAGE_CONFIG_UPDATED", "TENANT_SUSPENDED", "TENANT_ACTIVATED"]) assert(actions.has(action), `falta auditoría ${action}`);
  const auditJson = JSON.stringify(audit);
  assert(!auditJson.includes("AdminLimpio9B2026!") && !auditJson.includes("SuperAdmin9B2026!") && !auditJson.includes(inviteToken), "auditoría no debe contener secretos ni tokens");
  console.log(`STEP 16 NO_DUPLICATES: ${JSON.stringify(counts)} · auditoría ${audit.length} eventos sin secretos`);
  console.log("PHASE9B_CLEAN_FLOW: OK");
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => { await prisma.$disconnect(); });
