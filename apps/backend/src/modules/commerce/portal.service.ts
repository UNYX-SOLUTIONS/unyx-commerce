import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { PaymentScope } from "../payments/payments.service.js";
import { encryptSecretJson } from "../payments/payments.crypto.js";
import { sha256 } from "../commerce/commerce.tokens.js";
import { createDownloadToken } from "../commerce/fulfillment.service.js";
import { enqueueNotification } from "../notifications/notifications.service.js";

export interface PortalCustomer { id: string; email: string; tenantId: string; siteId: string; firstName: string; lastName: string; sessionVersion: number; emailVerified: boolean }
function signCustomer(c: { id: string; email: string; tenantId: string; siteId: string; sessionVersion: number }) {
  return jwt.sign({ sub: c.id, email: c.email, aud: "customer", tenantId: c.tenantId, siteId: c.siteId, sv: c.sessionVersion }, env.JWT_SECRET, { expiresIn: "7d" });
}
export async function requirePortalCustomer(scope: PaymentScope, token: string): Promise<PortalCustomer> {
  let payload: jwt.JwtPayload;
  try { payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload; } catch { throw new AppError(401, "INVALID_TOKEN", "Sesión de cliente inválida o expirada"); }
  if (payload.aud !== "customer" || typeof payload.sub !== "string") throw new AppError(401, "INVALID_TOKEN", "Sesión de cliente inválida");
  const customer = await prisma.customer.findFirst({ where: { id: payload.sub, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!customer || customer.accountStatus !== "ACTIVE" || (payload.sv ?? 0) !== customer.sessionVersion) throw new AppError(401, "INVALID_TOKEN", "Sesión de cliente inválida o expirada");
  return { id: customer.id, email: customer.email, tenantId: customer.tenantId, siteId: customer.siteId, firstName: customer.firstName, lastName: customer.lastName, sessionVersion: customer.sessionVersion, emailVerified: Boolean(customer.emailVerifiedAt) };
}
async function issueVerification(customer: { id: string; tenantId: string; siteId: string; email: string; firstName: string; lastName: string }) {
  const token = (await import("node:crypto")).randomBytes(32).toString("base64url");
  await prisma.customer.update({ where: { id: customer.id }, data: { verificationTokenHash: sha256(token), verificationTokenExpiresAt: new Date(Date.now() + 24 * 3600000) } });
  await enqueueNotification({ tenantId: customer.tenantId, siteId: customer.siteId, event: "ACCOUNT_VERIFICATION", templateKey: "ACCOUNT_VERIFICATION", recipientEmail: customer.email, recipientName: `${customer.firstName} ${customer.lastName}`.trim(), payload: { encryptedToken: encryptSecretJson({ token }) }, dedupeKey: `verify:${customer.id}:${sha256(token).slice(0, 12)}` });
}
export async function portalRegister(scope: PaymentScope, input: { firstName: string; lastName: string; email: string; password: string; phone: string; marketingOptIn: boolean }) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email } } });
  if (existing && existing.accountStatus !== "GUEST") return { message: "Si el correo puede registrarse, recibirás instrucciones de verificación." };
  const passwordHash = await bcrypt.hash(input.password, 10);
  let customer;
  if (existing) {
    // Invitado con el mismo correo: la cuenta queda pendiente de verificación; no se permite acceso hasta verificar titularidad.
    customer = await prisma.customer.update({ where: { id: existing.id }, data: { firstName: input.firstName, lastName: input.lastName, phone: input.phone || existing.phone, passwordHash, accountStatus: "ACTIVE", emailVerifiedAt: null, marketingOptIn: input.marketingOptIn, sessionVersion: { increment: 1 } } });
  } else {
    customer = await prisma.customer.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, email, firstName: input.firstName, lastName: input.lastName, phone: input.phone || null, passwordHash, accountStatus: "ACTIVE", emailVerifiedAt: null, marketingOptIn: input.marketingOptIn } });
  }
  await issueVerification(customer);
  return { message: "Revisa tu correo para verificar la cuenta antes de iniciar sesión." };
}
export async function portalResendVerification(scope: PaymentScope, email: string) {
  const customer = await prisma.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email: email.trim().toLowerCase() } } });
  if (customer && customer.accountStatus === "ACTIVE" && !customer.emailVerifiedAt) await issueVerification(customer);
  return { message: "Si el correo existe y está pendiente de verificación, enviaremos un nuevo enlace." };
}
export async function portalVerifyEmail(scope: PaymentScope, token: string) {
  const customer = await prisma.customer.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, verificationTokenHash: sha256(token) } });
  if (!customer || !customer.verificationTokenExpiresAt || customer.verificationTokenExpiresAt < new Date()) throw new AppError(400, "INVALID_VERIFICATION_TOKEN", "El enlace de verificación es inválido o expiró");
  await prisma.customer.update({ where: { id: customer.id }, data: { emailVerifiedAt: new Date(), verificationTokenHash: null, verificationTokenExpiresAt: null, sessionVersion: { increment: 1 } } });
  return { verified: true, message: "Correo verificado. Ya puedes iniciar sesión." };
}
export async function portalLogin(scope: PaymentScope, input: { email: string; password: string }) {
  const customer = await prisma.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email: input.email.trim().toLowerCase() } } });
  const ok = customer?.passwordHash ? await bcrypt.compare(input.password, customer.passwordHash) : false;
  if (!customer || !ok || customer.accountStatus !== "ACTIVE") throw new AppError(401, "INVALID_CREDENTIALS", "Credenciales inválidas");
  if (!customer.emailVerifiedAt) throw new AppError(403, "EMAIL_NOT_VERIFIED", "Verifica tu correo electrónico antes de iniciar sesión");
  await prisma.customer.update({ where: { id: customer.id }, data: { lastActivityAt: new Date() } });
  const token = signCustomer({ id: customer.id, email: customer.email, tenantId: scope.tenantId, siteId: scope.siteId, sessionVersion: customer.sessionVersion });
  return { token, customer: { id: customer.id, email: customer.email, firstName: customer.firstName, lastName: customer.lastName, phone: customer.phone, marketingOptIn: customer.marketingOptIn } };
}
export async function portalRecover(scope: PaymentScope, email: string) {
  const customer = await prisma.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email: email.trim().toLowerCase() } } });
  if (customer && customer.accountStatus === "ACTIVE" && customer.emailVerifiedAt) {
    const token = (await import("node:crypto")).randomBytes(32).toString("base64url");
    await prisma.customer.update({ where: { id: customer.id }, data: { passwordResetTokenHash: sha256(token), passwordResetTokenExpiresAt: new Date(Date.now() + 3600000) } });
    await enqueueNotification({ tenantId: customer.tenantId, siteId: customer.siteId, event: "PASSWORD_RESET", templateKey: "PASSWORD_RESET", recipientEmail: customer.email, recipientName: `${customer.firstName} ${customer.lastName}`.trim(), payload: { encryptedToken: encryptSecretJson({ token }) }, dedupeKey: `reset:${customer.id}:${sha256(token).slice(0, 12)}` });
  }
  return { message: "Si el correo está registrado, recibirás instrucciones de recuperación." };
}
export async function portalResetPassword(scope: PaymentScope, token: string, newPassword: string) {
  if (newPassword.length < 8) throw new AppError(400, "WEAK_PASSWORD", "La contraseña debe tener al menos 8 caracteres");
  const customer = await prisma.customer.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, passwordResetTokenHash: sha256(token) } });
  if (!customer || !customer.passwordResetTokenExpiresAt || customer.passwordResetTokenExpiresAt < new Date()) throw new AppError(400, "INVALID_RESET_TOKEN", "El enlace de recuperación es inválido o expiró");
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.customer.update({ where: { id: customer.id }, data: { passwordHash, passwordResetTokenHash: null, passwordResetTokenExpiresAt: null, sessionVersion: { increment: 1 }, emailVerifiedAt: customer.emailVerifiedAt ?? new Date() } });
  await enqueueNotification({ tenantId: customer.tenantId, siteId: customer.siteId, event: "PASSWORD_CHANGED", templateKey: "PASSWORD_CHANGED", recipientEmail: customer.email, recipientName: `${customer.firstName} ${customer.lastName}`.trim(), dedupeKey: `pwd-changed:${customer.id}:${Date.now()}` });
  return { message: "Contraseña actualizada. Inicia sesión con tu nueva contraseña." };
}
export async function portalChangePassword(scope: PaymentScope, customer: PortalCustomer, currentPassword: string, newPassword: string) {
  if (newPassword.length < 8) throw new AppError(400, "WEAK_PASSWORD", "La nueva contraseña debe tener al menos 8 caracteres");
  const row = await prisma.customer.findFirst({ where: { id: customer.id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!row?.passwordHash || !(await bcrypt.compare(currentPassword, row.passwordHash))) throw new AppError(400, "INVALID_PASSWORD", "La contraseña actual no es correcta");
  const passwordHash = await bcrypt.hash(newPassword, 10);
  const updated = await prisma.customer.update({ where: { id: row.id }, data: { passwordHash, sessionVersion: { increment: 1 } } });
  await enqueueNotification({ tenantId: row.tenantId, siteId: row.siteId, event: "PASSWORD_CHANGED", templateKey: "PASSWORD_CHANGED", recipientEmail: row.email, recipientName: `${row.firstName} ${row.lastName}`.trim(), dedupeKey: `pwd-changed:${row.id}:${Date.now()}` });
  return { token: signCustomer({ id: row.id, email: row.email, tenantId: row.tenantId, siteId: row.siteId, sessionVersion: updated.sessionVersion }) };
}
export async function portalAccount(scope: PaymentScope, customer: PortalCustomer) {
  const row = await prisma.customer.findFirst({ where: { id: customer.id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!row) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Cliente no encontrado");
  const orders = await prisma.order.findMany({ where: { customerId: customer.id, tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { createdAt: "desc" }, include: { items: true } });
  const grants = await prisma.downloadGrant.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, OR: [{ customerId: customer.id }, { buyerEmail: customer.email }], status: { not: "REVOKED" } }, orderBy: { createdAt: "desc" } });
  return {
    profile: { id: row.id, firstName: row.firstName, lastName: row.lastName, email: row.email, phone: row.phone, marketingOptIn: row.marketingOptIn, emailVerified: Boolean(row.emailVerifiedAt), createdAt: row.createdAt.toISOString() },
    orders: orders.map((o) => ({ id: o.id, orderNumber: o.orderNumber, createdAt: o.createdAt.toISOString(), status: o.status, paymentStatus: o.paymentStatus, fulfillmentStatus: o.fulfillmentStatus, totalCents: o.totalCents, currency: o.currency, items: o.items.map((i) => ({ productName: i.productName, quantity: i.quantity, totalCents: i.totalCents, productType: i.productType })) })),
    downloads: grants.map((g) => ({ grantId: g.id, orderId: g.orderId, productName: g.productName, assetVersion: g.assetVersion, environment: g.environment, status: g.status, accessExpiresAt: g.accessExpiresAt?.toISOString() ?? null, maxDownloads: g.maxDownloads, downloadsUsed: g.downloadsUsed, canDownload: g.status === "ENABLED" && (!g.accessExpiresAt || g.accessExpiresAt > new Date()) && (g.maxDownloads === null || g.downloadsUsed < g.maxDownloads) })),
  };
}
export async function portalUpdateProfile(scope: PaymentScope, customer: PortalCustomer, input: { firstName: string; lastName: string; phone?: string; marketingOptIn: boolean }) {
  const updated = await prisma.customer.update({ where: { id: customer.id }, data: { firstName: input.firstName, lastName: input.lastName, phone: input.phone?.trim() || null, marketingOptIn: input.marketingOptIn } });
  return { id: updated.id, firstName: updated.firstName, lastName: updated.lastName, phone: updated.phone, marketingOptIn: updated.marketingOptIn };
}
export async function portalGrantToken(scope: PaymentScope, customer: PortalCustomer, grantId: string) {
  const grant = await prisma.downloadGrant.findFirst({ where: { id: grantId, tenantId: scope.tenantId, siteId: scope.siteId, OR: [{ customerId: customer.id }, { buyerEmail: customer.email }] } });
  if (!grant) throw new AppError(404, "GRANT_NOT_FOUND", "Descarga no encontrada");
  if (grant.status !== "ENABLED" || grant.revokedAt) throw new AppError(403, "GRANT_REVOKED", "Acceso revocado");
  if (grant.accessExpiresAt && grant.accessExpiresAt < new Date()) throw new AppError(410, "ACCESS_EXPIRED", "Acceso expirado");
  if (grant.maxDownloads !== null && grant.downloadsUsed >= grant.maxDownloads) throw new AppError(429, "DOWNLOAD_LIMIT_REACHED", "Límite de descargas alcanzado");
  const tok = await createDownloadToken(grant.id);
  return { token: tok.token, expiresAt: tok.expiresAt, grantId: grant.id };
}
export async function portalRecoverDownloads(scope: PaymentScope, email: string) {
  const normalized = email.trim().toLowerCase();
  const grants = await prisma.downloadGrant.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, buyerEmail: normalized, status: "ENABLED" } });
  if (grants.length > 0) {
    const order = await prisma.order.findFirst({ where: { id: grants[0]!.orderId, tenantId: scope.tenantId, siteId: scope.siteId } });
    const buyer = (order?.buyer ?? {}) as { firstName?: string; lastName?: string };
    await enqueueNotification({ tenantId: scope.tenantId, siteId: scope.siteId, event: "DOWNLOAD_ACCESS_RENEWED", templateKey: "DOWNLOAD_ACCESS_RENEWED", orderId: grants[0]!.orderId, recipientEmail: normalized, recipientName: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim(), payload: { grantIds: grants.map((g) => g.id), grantIdsByOrder: true }, dedupeKey: `recover-downloads:${normalized}:${Date.now()}` });
  }
  return { message: "Si el correo tiene compras con acceso vigente, enviaremos las instrucciones de descarga." };
}
