import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { assertValidOrigins } from "../tenants/tenants.service.js";

function hashKey(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function serializeCredential(row: {
  id: string;
  name: string;
  keyPrefix: string;
  status: string;
  allowedOrigins: string[];
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.keyPrefix,
    status: row.status as "ACTIVE" | "REVOKED",
    allowedOrigins: row.allowedOrigins ?? [],
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function assertSite(tenantId: string, siteId: string) {
  const site = await prisma.site.findFirst({ where: { id: siteId, tenantId }, include: { tenant: { select: { id: true } } } });
  if (!site) throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
  return site;
}

export async function listCredentials(tenantId: string, siteId: string) {
  await assertSite(tenantId, siteId);
  const rows = await prisma.storefrontCredential.findMany({ where: { tenantId, siteId }, orderBy: [{ createdAt: "desc" }] });
  return rows.map(serializeCredential);
}

export async function createCredential(tenantId: string, siteId: string, input: { name: string; allowedOrigins?: string[] }, actorId: string) {
  const site = await assertSite(tenantId, siteId);
  const allowedOrigins = assertValidOrigins(input.allowedOrigins ?? [], site.environment);
  const prefix = `unyx_sf_${randomBytes(6).toString("hex")}`;
  const secret = randomBytes(24).toString("base64url");
  const fullKey = `${prefix}.${secret}`;
  const keyHash = hashKey(fullKey);
  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.storefrontCredential.create({
      data: { tenantId, siteId, name: input.name.trim(), keyPrefix: prefix, keyHash, allowedOrigins, createdById: actorId },
    });
    await tx.adminAuditLog.create({
      data: {
        action: "STOREFRONT_CREDENTIAL_CREATED",
        actor: "admin",
        actorUserId: actorId,
        tenantId,
        siteId,
        metadata: { credentialId: row.id, name: row.name, keyPrefix: prefix, allowedOrigins },
      },
    });
    return row;
  });
  return {
    credential: serializeCredential(created),
    publicKey: prefix,
    secretOnce: fullKey,
    notice: "La clave privada se muestra una sola vez. Guárdala en el backend del sitio externo (nunca en variables VITE_/NEXT_PUBLIC_); en el servidor se almacena solo su hash.",
  };
}

export async function rotateCredential(tenantId: string, siteId: string, credentialId: string, input: { allowedOrigins?: string[] }, actorId: string) {
  const site = await assertSite(tenantId, siteId);
  const existing = await prisma.storefrontCredential.findFirst({ where: { id: credentialId, tenantId, siteId } });
  if (!existing) throw new AppError(404, "CREDENTIAL_NOT_FOUND", "Credencial Storefront no encontrada");
  if (existing.status !== "ACTIVE") throw new AppError(409, "CREDENTIAL_REVOKED", "La credencial ya está revocada; crea una nueva");
  const allowedOrigins = input.allowedOrigins !== undefined ? assertValidOrigins(input.allowedOrigins, site.environment) : existing.allowedOrigins;
  const prefix = `unyx_sf_${randomBytes(6).toString("hex")}`;
  const secret = randomBytes(24).toString("base64url");
  const fullKey = `${prefix}.${secret}`;
  const keyHash = hashKey(fullKey);
  const created = await prisma.$transaction(async (tx) => {
    await tx.storefrontCredential.update({ where: { id: existing.id }, data: { status: "REVOKED", revokedAt: new Date() } });
    const row = await tx.storefrontCredential.create({
      data: { tenantId, siteId, name: existing.name, keyPrefix: prefix, keyHash, allowedOrigins, createdById: actorId },
    });
    await tx.adminAuditLog.create({
      data: {
        action: "STOREFRONT_CREDENTIAL_ROTATED",
        actor: "admin",
        actorUserId: actorId,
        tenantId,
        siteId,
        metadata: { previousCredentialId: existing.id, credentialId: row.id, keyPrefix: prefix },
      },
    });
    return row;
  });
  return {
    credential: serializeCredential(created),
    publicKey: prefix,
    secretOnce: fullKey,
    notice: "Credencial rotada: la anterior quedó revocada. La nueva clave privada se muestra una sola vez.",
  };
}

export async function revokeCredential(tenantId: string, siteId: string, credentialId: string, actorId: string) {
  await assertSite(tenantId, siteId);
  const existing = await prisma.storefrontCredential.findFirst({ where: { id: credentialId, tenantId, siteId } });
  if (!existing) throw new AppError(404, "CREDENTIAL_NOT_FOUND", "Credencial Storefront no encontrada");
  if (existing.status === "REVOKED") return serializeCredential(existing);
  const revoked = await prisma.$transaction(async (tx) => {
    const row = await tx.storefrontCredential.update({ where: { id: existing.id }, data: { status: "REVOKED", revokedAt: new Date() } });
    await tx.adminAuditLog.create({
      data: {
        action: "STOREFRONT_CREDENTIAL_REVOKED",
        actor: "admin",
        actorUserId: actorId,
        tenantId,
        siteId,
        metadata: { credentialId: existing.id, keyPrefix: existing.keyPrefix },
      },
    });
    return row;
  });
  return serializeCredential(revoked);
}
