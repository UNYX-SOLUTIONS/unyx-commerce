import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";
import { validateAdminPassword } from "../../utils/adminPassword.js";

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function makeToken() {
  return randomBytes(32).toString("base64url");
}

function activationUrl(token: string) {
  const base = env.CORS_ORIGIN.replace(/\/+$/, "");
  return `${base}/activar-admin?token=${encodeURIComponent(token)}`;
}

function serializeAdmin(user: {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  tenantId: string | null;
  createdAt: Date;
  updatedAt: Date;
  accessTokens?: Array<{ createdAt: Date }>;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    active: user.active,
    tenantId: user.tenantId,
    lastAccessTokenAt: user.accessTokens?.[0]?.createdAt.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

async function assertTenant(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, status: true } });
  if (!tenant) throw new AppError(404, "TENANT_NOT_FOUND", "Cliente no encontrado");
  return tenant;
}

export async function listAdmins(tenantId: string) {
  await assertTenant(tenantId);
  const users = await prisma.user.findMany({
    where: { tenantId, role: "CLIENT_ADMIN" },
    include: { accessTokens: { orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: [{ name: "asc" }],
  });
  return users.map(serializeAdmin);
}

export async function inviteAdmin(tenantId: string, input: { name: string; email: string }, actorId: string) {
  await assertTenant(tenantId);
  const email = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(400, "INVALID_ADMIN_EMAIL", "Correo electrónico inválido");
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw new AppError(409, "ADMIN_EMAIL_EXISTS", "Ya existe un usuario administrativo con ese correo");

  const unusablePassword = `${randomBytes(32).toString("base64url")}Aa1`;
  const passwordHash = await bcrypt.hash(unusablePassword, 10);
  const token = makeToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: { name: input.name.trim(), email, role: "CLIENT_ADMIN", tenantId, active: false, passwordHash, sessionVersion: 1 },
    });
    await tx.adminAccessToken.create({
      data: { userId: created.id, purpose: "ACTIVATION", tokenHash, expiresAt, createdById: actorId },
    });
    await tx.adminAuditLog.create({
      data: {
        action: "ADMIN_INVITED",
        actor: "admin",
        actorUserId: actorId,
        tenantId,
        targetUserId: created.id,
        metadata: { email, role: "CLIENT_ADMIN", delivery: "MANUAL_LINK", expiresAt: expiresAt.toISOString() },
      },
    });
    return created;
  });
  return {
    admin: serializeAdmin({ ...user, accessTokens: [{ createdAt: new Date() }] }),
    activationUrl: activationUrl(token),
    expiresAt: expiresAt.toISOString(),
    delivery: "MANUAL_LINK" as const,
    emailSent: false as const,
    notice: "SMTP no está configurado para envío de invitaciones: entrega este enlace de activación de forma segura. No se envió ningún correo. El enlace se muestra una sola vez y expira en 72 horas.",
  };
}

export async function updateAdmin(tenantId: string, userId: string, input: { name?: string; active?: boolean }, actorId: string) {
  await assertTenant(tenantId);
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId, role: "CLIENT_ADMIN" } });
  if (!user) throw new AppError(404, "ADMIN_NOT_FOUND", "Administrador no encontrado");
  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.user.update({
      where: { id: userId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        sessionVersion: { increment: 1 },
      },
      include: { accessTokens: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    if (input.active !== undefined && input.active !== user.active) {
      await tx.adminAuditLog.create({
        data: {
          action: input.active ? "ADMIN_ACTIVATED" : "ADMIN_DEACTIVATED",
          actor: "admin",
          actorUserId: actorId,
          tenantId,
          targetUserId: userId,
          metadata: { active: input.active },
        },
      });
    } else {
      await tx.adminAuditLog.create({
        data: { action: "ADMIN_UPDATED", actor: "admin", actorUserId: actorId, tenantId, targetUserId: userId, metadata: { active: input.active ?? user.active } },
      });
    }
    return next;
  });
  return serializeAdmin(updated);
}

export async function createResetLink(tenantId: string, userId: string, actorId: string) {
  await assertTenant(tenantId);
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId, role: "CLIENT_ADMIN" } });
  if (!user) throw new AppError(404, "ADMIN_NOT_FOUND", "Administrador no encontrado");
  if (!user.active) throw new AppError(409, "ADMIN_INACTIVE", "Reactiva al administrador antes de generar un enlace de restablecimiento");
  const token = makeToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
  await prisma.$transaction(async (tx) => {
    await tx.adminAccessToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.adminAccessToken.create({
      data: { userId, purpose: "PASSWORD_RESET", tokenHash, expiresAt, createdById: actorId },
    });
    await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
    await tx.adminAuditLog.create({
      data: {
        action: "ADMIN_RESET_LINK_CREATED",
        actor: "admin",
        actorUserId: actorId,
        tenantId,
        targetUserId: userId,
        metadata: { delivery: "MANUAL_LINK", expiresAt: expiresAt.toISOString() },
      },
    });
  });
  return {
    admin: serializeAdmin({ ...user, accessTokens: [{ createdAt: new Date() }] }),
    activationUrl: activationUrl(token),
    expiresAt: expiresAt.toISOString(),
    delivery: "MANUAL_LINK" as const,
    emailSent: false as const,
    notice: "Enlace de restablecimiento generado manualmente; no se envió correo. Se muestra una sola vez, expira en 2 horas e invalida las sesiones activas del administrador.",
  };
}

export async function acceptAdminAccess(input: { token: string; password: string }) {
  const passwordError = validateAdminPassword(input.password);
  if (passwordError) throw new AppError(400, "WEAK_PASSWORD", passwordError);
  const tokenHash = hashToken(input.token.trim());
  const token = await prisma.adminAccessToken.findUnique({ where: { tokenHash }, include: { user: true } });
  if (!token || token.usedAt || token.expiresAt.getTime() <= Date.now() || !["ACTIVATION", "PASSWORD_RESET"].includes(token.purpose)) {
    throw new AppError(400, "INVALID_OR_EXPIRED_TOKEN", "El enlace de activación o restablecimiento es inválido o expiró");
  }
  if (token.user.role !== "CLIENT_ADMIN" || !token.user.tenantId) {
    throw new AppError(400, "INVALID_OR_EXPIRED_TOKEN", "El enlace no corresponde a un administrador de cliente válido");
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  await prisma.$transaction(async (tx) => {
    await tx.adminAccessToken.updateMany({ where: { userId: token.userId, usedAt: null }, data: { usedAt: new Date() } });
    await tx.user.update({
      where: { id: token.userId },
      data: { passwordHash, active: true, sessionVersion: { increment: 1 } },
    });
    await tx.adminAuditLog.create({
      data: {
        action: token.purpose === "ACTIVATION" ? "ADMIN_ACTIVATED_BY_LINK" : "ADMIN_PASSWORD_RESET_BY_LINK",
        actor: "admin-link",
        actorUserId: token.userId,
        tenantId: token.user.tenantId,
        targetUserId: token.userId,
        metadata: { purpose: token.purpose },
      },
    });
  });
  return {
    ok: true,
    email: token.user.email,
    message: token.purpose === "ACTIVATION" ? "Cuenta activada. Ya puedes iniciar sesión con tu nueva contraseña." : "Contraseña restablecida. Ya puedes iniciar sesión con tu nueva contraseña.",
  };
}
