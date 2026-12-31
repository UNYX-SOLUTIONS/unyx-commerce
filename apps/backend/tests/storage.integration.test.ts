import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.js";
import { signToken } from "../src/middleware/auth.js";
import { LocalStorageProvider } from "../src/storage/storage.provider.js";
import {
  deleteObject,
  getObject,
  getStorageOverview,
  putObject,
  saveStorageConfiguration,
  testStorageConnection,
} from "../src/storage/storage.service.js";
import { dryRunStorageMigration, rollbackStorageMigration, runStorageMigration } from "../src/storage/storage.migration.js";
import { startUnyxStorageMock, type UnyxMockState } from "./helpers/unyxStorageMock.js";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const PROJECT_B = "22222222-2222-4222-8222-222222222222";
const PROJECT_C = "33333333-3333-4333-8333-333333333333";
const KEY_A = "unyx_dev_storage_key_a";
const KEY_B = "unyx_dev_storage_key_b";
const KEY_C = "unyx_dev_storage_key_c";
const previousUrl = env.UNYX_STORAGE_API_URL;

let mock: UnyxMockState;
const createdTenants: string[] = [];
const createdUserIds: string[] = [];
const localFiles: Array<{ visibility: "public" | "private"; key: string }> = [];
const local = new LocalStorageProvider();

function sha256(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

async function createScopeFixture(name: string) {
  const suffix = randomUUID().slice(0, 8);
  const tenant = await prisma.tenant.create({ data: { name: `${name} ${suffix}`, slug: `${name.toLowerCase()}-${suffix}`, status: "ACTIVE", contactEmail: `${name.toLowerCase()}@demo.invalid` } });
  createdTenants.push(tenant.id);
  const site = await prisma.site.create({ data: { tenantId: tenant.id, name: `${name} Site`, slug: `${name.toLowerCase()}-site-${suffix}`, timezone: "America/Guayaquil", status: "ACTIVE" } });
  return { tenant, site, scope: { tenantId: tenant.id, siteId: site.id, site } };
}

async function writeLocalFixture(scope: { tenantId: string; siteId: string }, visibility: "public" | "private", key: string, data: Buffer) {
  await local.put(visibility, key, data);
  localFiles.push({ visibility, key });
}

beforeAll(async () => {
  mock = await startUnyxStorageMock({ apiKeys: { [KEY_A]: PROJECT_A, [KEY_B]: PROJECT_B, [KEY_C]: PROJECT_C } });
  (env as { UNYX_STORAGE_API_URL: string }).UNYX_STORAGE_API_URL = mock.url;
});
afterAll(async () => {
  for (const file of localFiles) await local.delete(file.visibility, file.key).catch(() => undefined);
  if (createdUserIds.length) await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => undefined);
  if (createdTenants.length) await prisma.tenant.deleteMany({ where: { id: { in: createdTenants } } }).catch(() => undefined);
  (env as { UNYX_STORAGE_API_URL: string }).UNYX_STORAGE_API_URL = previousUrl;
  await mock.close();
  await prisma.$disconnect();
});

describe("Fase 9A.1 - almacenamiento multicliente, UNYX Storage y migración", () => {
  it("configura UNYX Storage por sitio con credenciales cifradas, valida proyecto y prueba conexión", async () => {
    const a = await createScopeFixture("StorageConfigA");
    const b = await createScopeFixture("StorageConfigB");
    const overviewA = await saveStorageConfiguration(a.scope, "super-test", { provider: "unyx", privateProvider: "unyx", projectId: PROJECT_A, projectName: "Proyecto A", credentials: { apiKey: KEY_A } });
    expect(overviewA).toMatchObject({ provider: "unyx", privateProvider: "unyx", projectId: PROJECT_A, credentialsConfigured: true, credentialsSource: "site-encrypted" });
    expect(JSON.stringify(overviewA)).not.toContain(KEY_A);
    const configA = await prisma.storageConfiguration.findUniqueOrThrow({ where: { siteId: a.site.id } });
    expect(configA.credentialsCiphertext).toBeTruthy();
    expect(configA.credentialsCiphertext).not.toContain(KEY_A);
    const configEvent = await prisma.notificationEvent.findFirst({ where: { tenantId: a.scope.tenantId, siteId: a.scope.siteId, type: "STORAGE_CONFIG_UPDATED" } });
    expect(configEvent).toBeTruthy();
    expect(JSON.stringify(configEvent?.payload)).not.toContain(KEY_A);
    const testA = await testStorageConnection(a.scope);
    expect(testA.ok).toBe(true);
    expect(testA.projectId).toBe(PROJECT_A);
    expect(JSON.stringify(testA)).not.toContain(KEY_A);

    // Proyecto incorrecto: la API Key pertenece a otro proyecto -> fallo explícito.
    await saveStorageConfiguration(b.scope, "super-test", { provider: "unyx", projectId: "99999999-9999-4999-8999-999999999999", projectName: "Proyecto equivocado", credentials: { apiKey: KEY_B } });
    const wrong = await testStorageConnection(b.scope);
    expect(wrong.ok).toBe(false);
    // Corregir proyecto conservando la API Key cifrada existente (sin reenviarla).
    await saveStorageConfiguration(b.scope, "super-test", { provider: "unyx", projectId: PROJECT_B, projectName: "Proyecto B" });
    const fixed = await testStorageConnection(b.scope);
    expect(fixed.ok).toBe(true);
    expect(fixed.projectId).toBe(PROJECT_B);
  });

  it("aísla proyectos UNYX Storage entre tenants/sitios y mantiene el control de descargas privadas", async () => {
    const a = await createScopeFixture("StorageIsoA");
    const b = await createScopeFixture("StorageIsoB");
    await saveStorageConfiguration(a.scope, "super-test", { provider: "unyx", privateProvider: "unyx", projectId: PROJECT_A, projectName: "A", credentials: { apiKey: KEY_A } });
    await saveStorageConfiguration(b.scope, "super-test", { provider: "unyx", privateProvider: "unyx", projectId: PROJECT_B, projectName: "B", credentials: { apiKey: KEY_B } });
    const keyA = `${a.scope.tenantId}/${a.scope.siteId}/img.png`;
    const image = Buffer.from("png-ficticio-publico");
    const storedPublic = await putObject(a.scope, "public", keyA, image, { contentType: "image/png", originalName: "img.png", externalEntityType: "media_asset", externalEntityId: "media-a" });
    expect(storedPublic.provider).toBe("unyx");
    expect(storedPublic.remoteId).toBeTruthy();
    expect(await getObject(a.scope, "public", keyA)).toEqual(image);
    const recordA = await prisma.storageObject.findUniqueOrThrow({ where: { tenantId_siteId_visibility_key: { tenantId: a.scope.tenantId, siteId: a.scope.siteId, visibility: "public", key: keyA } } });
    expect(recordA.provider).toBe("unyx");
    expect(recordA.remoteId).toBe(storedPublic.remoteId);
    // Sitio B no puede leer el objeto del sitio A (ni por misma clave lógica ni compartiendo remoteId).
    await expect(getObject(b.scope, "public", keyA)).rejects.toMatchObject({ code: "STORAGE_OBJECT_NOT_MIGRATED" });
    await deleteObject(b.scope, "public", keyA);
    expect(await prisma.storageObject.findUnique({ where: { id: recordA.id } })).toBeTruthy();

    // Privados: PDF soportado por UNYX Storage; ZIP no soportado -> error explícito (mantener local).
    const pdf = Buffer.from("%PDF-1.4\nprivado\n%%EOF\n");
    const pdfKey = `${a.scope.tenantId}/${a.scope.siteId}/prod/pdf.pdf`;
    const storedPdf = await putObject(a.scope, "private", pdfKey, pdf, { contentType: "application/pdf", originalName: "guide.pdf", externalEntityType: "digital_asset", externalEntityId: "asset-pdf" });
    expect(storedPdf.provider).toBe("unyx");
    expect(storedPdf.checksum).toBe(sha256(pdf));
    expect(await getObject(a.scope, "private", pdfKey)).toEqual(pdf);
    const zipKey = `${a.scope.tenantId}/${a.scope.siteId}/prod/archive.zip`;
    await expect(putObject(a.scope, "private", zipKey, Buffer.from("PK\u0003\u0004zip"), { contentType: "application/zip", originalName: "archive.zip" })).rejects.toMatchObject({ code: "UNYX_STORAGE_PRIVATE_UNSUPPORTED_TYPE" });
    const overview = await getStorageOverview(a.scope);
    expect(overview.inventory.storageObjects.byProvider.some((row) => row.provider === "unyx" && row.visibility === "private")).toBe(true);
    expect(overview.stats?.fileCount).toBeGreaterThanOrEqual(2);
  });

  it("migra archivos ficticios con dry-run, checksums, duplicados, reintentos y rollback sin borrar originales", async () => {
    const c = await createScopeFixture("StorageMigC");
    const { scope, tenant, site } = c;
    const product = await prisma.product.create({ data: { tenantId: tenant.id, siteId: site.id, name: "Producto migración", slug: `mig-${randomUUID().slice(0, 6)}`, type: "DIGITAL", priceCents: 1000, currency: "USD", status: "DRAFT", visible: false } });
    const png = Buffer.from("png-duplicado-ficticio");
    const pdf = Buffer.from("%PDF-1.4\nmigracion-ficticia\n%%EOF\n");
    const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("zip-ficticio")]);
    const pub1 = `${tenant.id}/${site.id}/mig-a.png`;
    const pub2 = `${tenant.id}/${site.id}/mig-b.png`;
    const privPdf = `${tenant.id}/${site.id}/${product.id}/mig.pdf`;
    const privZip = `${tenant.id}/${site.id}/${product.id}/mig.zip`;
    await writeLocalFixture(scope, "public", pub1, png);
    await writeLocalFixture(scope, "public", pub2, png);
    await writeLocalFixture(scope, "private", privPdf, pdf);
    await writeLocalFixture(scope, "private", privZip, zip);
    await prisma.mediaAsset.createMany({ data: [
      { tenantId: tenant.id, siteId: site.id, fileName: "mig-a.png", originalName: "a.png", mimeType: "image/png", kind: "IMAGE", sizeBytes: png.length, checksum: sha256(png), altText: "A" },
      { tenantId: tenant.id, siteId: site.id, fileName: "mig-b.png", originalName: "b.png", mimeType: "image/png", kind: "IMAGE", sizeBytes: png.length, checksum: sha256(png), altText: "B" },
    ] });
    await prisma.digitalAsset.create({ data: { tenantId: tenant.id, siteId: site.id, productId: product.id, fileName: "mig.pdf", originalName: "mig.pdf", mimeType: "application/pdf", sizeBytes: pdf.length, checksum: sha256(pdf), version: 1, active: true } });
    await prisma.digitalAsset.create({ data: { tenantId: tenant.id, siteId: site.id, productId: product.id, fileName: "mig.zip", originalName: "mig.zip", mimeType: "application/zip", sizeBytes: zip.length, checksum: sha256(zip), version: 2, active: false } });
    await saveStorageConfiguration(scope, "super-test", { provider: "unyx", privateProvider: "unyx", projectId: PROJECT_C, projectName: "Proyecto C", credentials: { apiKey: KEY_C } });

    const uploadsBeforePlan = mock.uploads.length;
    const plan = await dryRunStorageMigration(scope, { visibility: "all" });
    expect(plan.summary.total).toBe(4);
    expect(plan.summary.pending).toBe(3);
    expect(plan.summary.errors).toBe(1);
    expect(plan.summary.duplicates).toBe(1);
    expect(plan.errors.some((error) => error.key === privZip && /solo admite PDF/i.test(error.error ?? ""))).toBe(true);
    expect(mock.uploads.length).toBe(uploadsBeforePlan);
    expect(await prisma.storageObject.count({ where: { tenantId: tenant.id, siteId: site.id } })).toBe(0);

    mock.failNextUploads = 1;
    const uploadsBeforeRun = mock.uploads.length;
    const run = await runStorageMigration(scope, "super-test", { visibility: "all" });
    expect(run.summary.migrated).toBe(3);
    expect(run.summary.errors).toBe(1);
    expect(run.localOriginalsIntact).toBe(true);
    expect(run.batchId).toMatch(/^mig-/);
    expect(run.results.some((row) => row.status === "MIGRATED" && row.attempts === 2)).toBe(true);
    expect(mock.uploads.length).toBeGreaterThanOrEqual(uploadsBeforeRun + 3);
    const migratedRows = await prisma.storageObject.findMany({ where: { tenantId: tenant.id, siteId: site.id, provider: "unyx", migrationBatchId: run.batchId } });
    expect(migratedRows).toHaveLength(3);
    for (const row of migratedRows) {
      expect(row.remoteId).toBeTruthy();
      expect(row.sourceProvider).toBe("local");
      expect(row.checksum).toMatch(/^[a-f0-9]{64}$/);
    }
    // Originales locales intactos y lectura prioriza UNYX Storage cuando existe la referencia.
    expect(await local.get("public", pub1)).toEqual(png);
    expect(await local.get("private", privPdf)).toEqual(pdf);
    expect(await local.get("private", privZip)).toEqual(zip);
    expect(await getObject(scope, "public", pub1)).toEqual(png);
    expect(await getObject(scope, "private", privPdf)).toEqual(pdf);
    expect(await getObject(scope, "private", privZip)).toEqual(zip);

    const remoteCountBeforeRollback = [...mock.files.values()].filter((f) => f.projectId === PROJECT_C && !f.deletedAt).length;
    const rollback = await rollbackStorageMigration(scope, "super-test", run.batchId);
    expect(rollback.rolledBack).toBe(3);
    expect(rollback.remoteObjectsDeleted).toBe(0);
    expect(rollback.localOriginalsIntact).toBe(true);
    const remoteCountAfterRollback = [...mock.files.values()].filter((f) => f.projectId === PROJECT_C && !f.deletedAt).length;
    expect(remoteCountAfterRollback).toBe(remoteCountBeforeRollback);
    expect(await prisma.storageObject.count({ where: { tenantId: tenant.id, siteId: site.id } })).toBe(0);
    expect(await getObject(scope, "public", pub1)).toEqual(png);
    expect(await local.get("public", pub1)).toEqual(png);
    expect(await local.get("private", privPdf)).toEqual(pdf);
  });

  it("restringe configuración/migración a superadmin y oculta credenciales a administradores de cliente", async () => {
    const fixture = await createScopeFixture("StorageAuth");
    const suffix = randomUUID().slice(0, 8);
    const superAdmin = await prisma.user.create({ data: { email: `storage-super-${suffix}@demo.invalid`, passwordHash: "x", name: "Super", role: "SUPER_ADMIN" } });
    const clientAdmin = await prisma.user.create({ data: { email: `storage-client-${suffix}@demo.invalid`, passwordHash: "x", name: "Client", role: "CLIENT_ADMIN", tenantId: fixture.tenant.id } });
    createdUserIds.push(superAdmin.id, clientAdmin.id);
    const superToken = signToken({ id: superAdmin.id, email: superAdmin.email, role: "SUPER_ADMIN", tenantId: null });
    const clientToken = signToken({ id: clientAdmin.id, email: clientAdmin.email, role: "CLIENT_ADMIN", tenantId: fixture.tenant.id });
    const siteQuery = `siteId=${fixture.site.id}&tenantId=${fixture.tenant.id}`;
    expect((await request(app).get(`/api/v1/admin/storage/overview?${siteQuery}`)).status).toBe(401);
    const clientView = await request(app).get(`/api/v1/admin/storage/overview?${siteQuery}`).set("Authorization", `Bearer ${clientToken}`);
    expect(clientView.status).toBe(200);
    expect(JSON.stringify(clientView.body)).not.toContain("credentialsCiphertext");
    const clientSave = await request(app).put(`/api/v1/admin/storage/config?${siteQuery}`).set("Authorization", `Bearer ${clientToken}`).send({ provider: "local" });
    expect(clientSave.status).toBe(403);
    const clientPlan = await request(app).get(`/api/v1/admin/storage/migration/plan?${siteQuery}`).set("Authorization", `Bearer ${clientToken}`);
    expect(clientPlan.status).toBe(403);
    const superSave = await request(app).put(`/api/v1/admin/storage/config?${siteQuery}`).set("Authorization", `Bearer ${superToken}`).send({ provider: "unyx", privateProvider: "local", projectId: PROJECT_A, projectName: "Auth", credentials: { apiKey: KEY_A } });
    expect(superSave.status).toBe(200);
    expect(superSave.body.provider).toBe("unyx");
    expect(JSON.stringify(superSave.body)).not.toContain(KEY_A);
    const superPlan = await request(app).get(`/api/v1/admin/storage/migration/plan?${siteQuery}`).set("Authorization", `Bearer ${superToken}`);
    expect(superPlan.status).toBe(200);
    expect(superPlan.body.dryRun).toBe(true);
  });
});
