import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { getObject, streamObjectToTempFile } from "../../storage/storage.service.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sha256 } from "../commerce/commerce.tokens.js";
import { assertSiteModuleEnabled, isSiteModuleEnabled } from "../provisioning/siteModules.js";

export const DEFAULT_TEST_DIGITAL_POLICY = { maxDownloads: 3, accessPeriodDays: 30, linkTtlMinutes: 60, isDefaultTestPolicy: true } as const;

export interface ResolvedDigitalPolicy {
  maxDownloads: number | null;
  accessPeriodDays: number | null;
  linkTtlMinutes: number;
  isDefaultTestPolicy: boolean;
}

function parsePolicyNumber(value: unknown, fallback: number | null): number | null {
  if (value === null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.floor(value));
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return Math.max(0, Math.floor(parsed));
  }
  return fallback;
}

/**
 * Política efectiva de entrega digital.
 * - `maxDownloads`: null/ilimitado; 0 = sin descargas; N = límite de descargas del comprador.
 * - `accessPeriodDays`: null/sin vencimiento; 0 = vence inmediatamente; N = días desde la emisión.
 * Prioridad: attributes.digitalPolicy del producto -> columnas del DigitalAsset (compatibilidad) -> política de prueba por defecto.
 */
export function resolveDigitalPolicy(
  productAttributes: Record<string, unknown> | null | undefined,
  assetPolicy?: { maxDownloads?: number | null; accessPeriodDays?: number | null }
): ResolvedDigitalPolicy {
  const configured = productAttributes && typeof productAttributes === "object" ? productAttributes.digitalPolicy : undefined;
  if (configured && typeof configured === "object" && !Array.isArray(configured)) {
    const policy = configured as Record<string, unknown>;
    return {
      maxDownloads: parsePolicyNumber(policy.maxDownloads, DEFAULT_TEST_DIGITAL_POLICY.maxDownloads),
      accessPeriodDays: parsePolicyNumber(policy.accessPeriodDays, DEFAULT_TEST_DIGITAL_POLICY.accessPeriodDays),
      linkTtlMinutes: typeof policy.linkTtlMinutes === "number" && Number.isFinite(policy.linkTtlMinutes)
        ? Math.min(1440, Math.max(5, Math.floor(policy.linkTtlMinutes)))
        : DEFAULT_TEST_DIGITAL_POLICY.linkTtlMinutes,
      isDefaultTestPolicy: false,
    };
  }
  if (assetPolicy && (assetPolicy.maxDownloads !== undefined && assetPolicy.maxDownloads !== null || assetPolicy.accessPeriodDays !== undefined && assetPolicy.accessPeriodDays !== null)) {
    return {
      maxDownloads: parsePolicyNumber(assetPolicy.maxDownloads ?? undefined, DEFAULT_TEST_DIGITAL_POLICY.maxDownloads),
      accessPeriodDays: parsePolicyNumber(assetPolicy.accessPeriodDays ?? undefined, DEFAULT_TEST_DIGITAL_POLICY.accessPeriodDays),
      linkTtlMinutes: DEFAULT_TEST_DIGITAL_POLICY.linkTtlMinutes,
      isDefaultTestPolicy: false,
    };
  }
  return { ...DEFAULT_TEST_DIGITAL_POLICY };
}

export interface FulfillmentGrantSummary { id: string; orderItemId: string; productId: string; productName: string; assetVersion: number; status: string; environment: string; maxDownloads: number | null; downloadsUsed: number; accessStartsAt: string; accessExpiresAt: string | null; lastDownloadAt: string | null; revokedAt: string | null; }

export async function processPaymentConfirmed(tenantId: string, siteId: string, payload: { orderId?: string; paymentId?: string }): Promise<{ fulfilled: boolean; reason?: string; grants: Array<{ id: string; productName: string; }> }> {
  if (!payload.orderId || !payload.paymentId) return { fulfilled: false, reason: "INVALID_PAYLOAD", grants: [] };
  const order = await prisma.order.findFirst({ where: { id: payload.orderId, tenantId, siteId }, include: { items: true } });
  const payment = await prisma.payment.findFirst({ where: { id: payload.paymentId, orderId: payload.orderId, tenantId, siteId }, include: { reconciliations: true, providerConfig: true } });
  if (!order || !payment) return { fulfilled: false, reason: "ORDER_OR_PAYMENT_NOT_FOUND", grants: [] };
  if (payment.status !== "PAID" || order.paymentStatus !== "PAID") return { fulfilled: false, reason: "PAYMENT_NOT_CAPTURED", grants: [] };
  if (order.status === "CANCELLED" || order.status === "COMPLETED") return { fulfilled: false, reason: "ORDER_NOT_FULFILLABLE", grants: [] };
  if (payment.confirmedAmountCents !== order.totalCents || payment.currency !== order.currency) return { fulfilled: false, reason: "PAYMENT_AMOUNT_MISMATCH", grants: [] };
  if (payment.reconciliations.some((r) => r.status === "INCIDENT")) return { fulfilled: false, reason: "FINANCIAL_INCIDENT", grants: [] };
  if (payment.environment === "SANDBOX" && !env.PAYMENTS_SANDBOX_ENABLED) return { fulfilled: false, reason: "SANDBOX_FULFILLMENT_DISABLED", grants: [] };
  if (payment.environment === "PRODUCTION" && payment.providerConfig.environment !== "PRODUCTION") return { fulfilled: false, reason: "ENVIRONMENT_MISMATCH", grants: [] };
  const digitalItems = order.items.filter((item) => item.productType === "DIGITAL");
  if (digitalItems.length === 0) return { fulfilled: false, reason: "NO_DIGITAL_ITEMS", grants: [] };
if (!(await isSiteModuleEnabled(siteId, tenantId, "DIGITAL_DELIVERY"))) return { fulfilled: false, reason: "DIGITAL_DELIVERY_DISABLED", grants: [] };
  const results: Array<{ id: string; productName: string }> = [];
  for (const item of digitalItems) {
    const existingGrant = await prisma.downloadGrant.findUnique({ where: { orderItemId: item.id } });
    if (existingGrant) {
      if (!existingGrant.revokedAt) results.push({ id: existingGrant.id, productName: existingGrant.productName });
      continue;
    }
    try {
      if (!item.digitalAssetId || !item.digitalAssetVersion) {
        await prisma.digitalFulfillment.upsert({ where: { orderItemId: item.id }, update: { status: "ERROR", error: "MISSING_DIGITAL_ASSET_SNAPSHOT", environment: payment.environment }, create: { tenantId, siteId, orderId: order.id, orderItemId: item.id, status: "ERROR", error: "MISSING_DIGITAL_ASSET_SNAPSHOT", environment: payment.environment } });
        continue;
      }
      const asset = await prisma.digitalAsset.findFirst({ where: { id: item.digitalAssetId, productId: item.productId, tenantId, siteId } });
      if (!asset || asset.version !== item.digitalAssetVersion || !asset.active) throw new AppError(409, "DIGITAL_ASSET_VERSION_MISMATCH", "La versión del archivo digital adquirido no está disponible");
      const buffer = await getObject({ tenantId, siteId }, "private", `${tenantId}/${siteId}/${item.productId}/${asset.fileName}`);
      if (createHash("sha256").update(buffer).digest("hex") !== asset.checksum) throw new AppError(409, "ASSET_CORRUPTED", "Checksum del archivo digital no coincide");
      const product = await prisma.product.findFirst({ where: { id: item.productId, tenantId, siteId } });
      const attrs = (product?.attributes ?? {}) as Record<string, unknown>;
      const policy = resolveDigitalPolicy(attrs, { maxDownloads: asset.maxDownloads, accessPeriodDays: asset.accessPeriodDays });
      const buyer = order.buyer as { email?: string; firstName?: string; lastName?: string };
      const buyerEmail = (buyer.email ?? "").trim().toLowerCase();
      const now = new Date();
      const accessExpiresAt = policy.accessPeriodDays === null ? null : new Date(now.getTime() + policy.accessPeriodDays * 86400000);
      await prisma.$transaction(async (tx) => {
        const grant = await tx.downloadGrant.create({ data: { tenantId, siteId, orderId: order.id, orderItemId: item.id, customerId: order.customerId, buyerEmail, productId: item.productId, productName: item.productName, digitalAssetId: asset.id, assetVersion: asset.version, fileName: asset.fileName, status: "ENABLED", environment: payment.environment, policySnapshot: policy as unknown as Prisma.InputJsonValue, maxDownloads: policy.maxDownloads, accessStartsAt: now, accessExpiresAt } });
        await tx.digitalFulfillment.upsert({ where: { orderItemId: item.id }, update: { status: "ENABLED", emailStatus: "PENDING", enabledAt: now, environment: payment.environment, error: null }, create: { tenantId, siteId, orderId: order.id, orderItemId: item.id, status: "ENABLED", emailStatus: "PENDING", enabledAt: now, environment: payment.environment } });
        await tx.fulfillmentEvent.create({ data: { tenantId, siteId, orderId: order.id, type: "GRANT_ENABLED", payload: { grantId: grant.id, orderItemId: item.id, assetVersion: asset.version, environment: payment.environment } as Prisma.InputJsonValue } });
        results.push({ id: grant.id, productName: item.productName });
      });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : "Fulfillment error";
      await prisma.digitalFulfillment.upsert({ where: { orderItemId: item.id }, update: { status: "ERROR", error: message, environment: payment.environment }, create: { tenantId, siteId, orderId: order.id, orderItemId: item.id, status: "ERROR", error: message, environment: payment.environment } });
      await prisma.fulfillmentEvent.create({ data: { tenantId, siteId, orderId: order.id, type: "FULFILLMENT_ERROR", payload: { orderItemId: item.id, error: message } as Prisma.InputJsonValue } });
    }
  }
  const allDigital = order.items.every((i) => i.productType === "DIGITAL");
  if (allDigital && results.length === digitalItems.length && digitalItems.length > 0) {
    const fulfillments = await prisma.digitalFulfillment.findMany({ where: { orderId: order.id, tenantId, siteId } });
    if (fulfillments.every((f) => f.status === "ENABLED")) {
      await prisma.order.update({ where: { id: order.id }, data: { fulfillmentStatus: "DELIVERED" } });
      await prisma.orderStatusHistory.create({ data: { orderId: order.id, tenantId, siteId, fulfillmentFrom: order.fulfillmentStatus, fulfillmentTo: "DELIVERED", note: "Acceso digital habilitado para todas las líneas" } });
    }
  }
  return { fulfilled: results.length > 0, grants: results };
}

export async function createDownloadToken(grantId: string, options: { replaceExisting?: boolean; ttlMinutes?: number } = {}) {
  const grant = await prisma.downloadGrant.findUnique({ where: { id: grantId } });
  if (!grant) throw new AppError(404, "GRANT_NOT_FOUND", "Permiso de descarga no encontrado");
  await assertSiteModuleEnabled({ tenantId: grant.tenantId, siteId: grant.siteId }, "DIGITAL_DELIVERY");
  if (grant.status !== "ENABLED" || grant.revokedAt) throw new AppError(403, "GRANT_REVOKED", "El permiso de descarga no está vigente");
  const policy = (grant.policySnapshot ?? {}) as { linkTtlMinutes?: number };
  const ttl = options.ttlMinutes ?? (typeof policy.linkTtlMinutes === "number" ? policy.linkTtlMinutes : 60);
  const raw = randomBytes(32).toString("base64url");
  const now = new Date();
  if (options.replaceExisting) await prisma.downloadToken.updateMany({ where: { grantId: grant.id, revokedAt: null }, data: { revokedAt: now } });
  const token = await prisma.downloadToken.create({ data: { tenantId: grant.tenantId, siteId: grant.siteId, grantId: grant.id, tokenHash: sha256(raw), scope: "DOWNLOAD", expiresAt: new Date(now.getTime() + ttl * 60000) } });
  return { token: raw, tokenId: token.id, expiresAt: token.expiresAt, grant };
}

export async function resolveDownloadToken(tenantId: string, siteId: string, rawToken: string) {
  const token = await prisma.downloadToken.findUnique({ where: { tokenHash: sha256(rawToken) } });
  if (!token || token.tenantId !== tenantId || token.siteId !== siteId || token.scope !== "DOWNLOAD") throw new AppError(404, "DOWNLOAD_TOKEN_INVALID", "Enlace de descarga inválido");
  if (token.revokedAt) throw new AppError(410, "DOWNLOAD_TOKEN_REVOKED", "El enlace de descarga fue revocado");
  if (token.expiresAt < new Date()) throw new AppError(410, "DOWNLOAD_TOKEN_EXPIRED", "El enlace de descarga expiró");
  const grant = await prisma.downloadGrant.findUnique({ where: { id: token.grantId } });
  if (!grant || grant.tenantId !== tenantId || grant.siteId !== siteId) throw new AppError(404, "GRANT_NOT_FOUND", "Permiso no encontrado");
  if (grant.status !== "ENABLED" || grant.revokedAt) throw new AppError(403, "GRANT_REVOKED", "El acceso a la descarga fue revocado");
  if (grant.accessExpiresAt && grant.accessExpiresAt < new Date()) throw new AppError(410, "ACCESS_EXPIRED", "El período de acceso expiró");
  const unlimited = grant.maxDownloads === null;
  const remaining = unlimited ? null : Math.max(0, grant.maxDownloads! - grant.downloadsUsed);
  return { token, grant, remaining, unlimited, canDownload: unlimited || (remaining ?? 0) > 0 };
}

export async function prepareBuyerGrantDownload(tenantId: string, siteId: string, grantId: string, rawToken: string, context: { ipHash?: string } = {}) {
  await assertSiteModuleEnabled({ tenantId, siteId }, "DIGITAL_DELIVERY");
  const resolved = await resolveDownloadToken(tenantId, siteId, rawToken);
  if (resolved.grant.id !== grantId) throw new AppError(403, "TOKEN_GRANT_MISMATCH", "El enlace no corresponde al archivo solicitado");
  if (!resolved.canDownload) throw new AppError(429, "DOWNLOAD_LIMIT_REACHED", "Se alcanzó el límite de descargas de este producto");
  const asset = await prisma.digitalAsset.findFirst({ where: { id: resolved.grant.digitalAssetId, productId: resolved.grant.productId, tenantId, siteId } });
  if (!asset || asset.version !== resolved.grant.assetVersion) throw new AppError(409, "ASSET_VERSION_MISMATCH", "La versión adquirida del archivo no está disponible");
  let streamed: Awaited<ReturnType<typeof streamObjectToTempFile>>;
  try {
    streamed = await streamObjectToTempFile({ tenantId, siteId }, "private", `${tenantId}/${siteId}/${resolved.grant.productId}/${resolved.grant.fileName}`, asset.checksum);
  } catch (error) {
    await logDownload(tenantId, siteId, resolved.grant, resolved.token.id, "DENIED", error instanceof AppError ? error.code : "FILE_NOT_FOUND", null, context.ipHash);
    if (error instanceof AppError) throw error;
    throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
  }
  let granted = false;
  try {
    for (let attempt = 0; attempt < 4 && !granted; attempt += 1) {
      try {
        await prisma.$transaction(async (tx) => {
          const fresh = await tx.downloadGrant.findUnique({ where: { id: resolved.grant.id } });
          if (!fresh || fresh.status !== "ENABLED" || fresh.revokedAt) throw new AppError(403, "GRANT_REVOKED", "Permiso revocado");
          if (fresh.accessExpiresAt && fresh.accessExpiresAt < new Date()) throw new AppError(410, "ACCESS_EXPIRED", "Acceso expirado");
          if (fresh.maxDownloads !== null && fresh.downloadsUsed >= fresh.maxDownloads) throw new AppError(429, "DOWNLOAD_LIMIT_REACHED", "Se alcanzó el límite de descargas");
          await tx.downloadGrant.update({ where: { id: fresh.id }, data: { downloadsUsed: { increment: 1 }, lastDownloadAt: new Date() } });
          await tx.downloadLog.create({ data: { tenantId, siteId, grantId: fresh.id, orderId: fresh.orderId, orderItemId: fresh.orderItemId, tokenId: resolved.token.id, status: "SUCCESS", bytes: streamed.sizeBytes, ipHash: context.ipHash ?? null } });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        granted = true;
      } catch (error) {
        if (error instanceof AppError) throw error;
        if (typeof error === "object" && error && "code" in error && String((error as { code?: string }).code) === "P2034") continue;
        throw error;
      }
    }
  } catch (error) {
    await streamed.cleanup();
    throw error;
  }
  if (!granted) {
    await streamed.cleanup();
    throw new AppError(409, "DOWNLOAD_CONFLICT", "No fue posible registrar la descarga; intenta nuevamente");
  }
  return { ...streamed, fileName: asset.originalName, mimeType: asset.mimeType, grant: resolved.grant };
}

export async function downloadGrantFile(tenantId: string, siteId: string, grantId: string, rawToken: string, context: { ipHash?: string } = {}) {
  await assertSiteModuleEnabled({ tenantId, siteId }, "DIGITAL_DELIVERY");
  const resolved = await resolveDownloadToken(tenantId, siteId, rawToken);
  if (resolved.grant.id !== grantId) throw new AppError(403, "TOKEN_GRANT_MISMATCH", "El enlace no corresponde al archivo solicitado");
  if (!resolved.canDownload) throw new AppError(429, "DOWNLOAD_LIMIT_REACHED", "Se alcanzó el límite de descargas de este producto");
  const asset = await prisma.digitalAsset.findFirst({ where: { id: resolved.grant.digitalAssetId, productId: resolved.grant.productId, tenantId, siteId } });
  if (!asset || asset.version !== resolved.grant.assetVersion) throw new AppError(409, "ASSET_VERSION_MISMATCH", "La versión adquirida del archivo no está disponible");
  let buffer: Buffer;
  try {
    buffer = await getObject({ tenantId, siteId }, "private", `${tenantId}/${siteId}/${resolved.grant.productId}/${resolved.grant.fileName}`);
  } catch {
    await logDownload(tenantId, siteId, resolved.grant, resolved.token.id, "DENIED", "FILE_NOT_FOUND", null, context.ipHash);
    throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
  }
  if (createHash("sha256").update(buffer).digest("hex") !== asset.checksum) { await logDownload(tenantId, siteId, resolved.grant, resolved.token.id, "DENIED", "CHECKSUM_MISMATCH", null, context.ipHash); throw new AppError(409, "ASSET_CORRUPTED", "El archivo no supera la verificación de integridad"); }
  // Incremento atómico con control de concurrencia (Serializable + reintento)
  let granted = false;
  for (let attempt = 0; attempt < 4 && !granted; attempt += 1) {
    try {
      await prisma.$transaction(async (tx) => {
        const fresh = await tx.downloadGrant.findUnique({ where: { id: resolved.grant.id } });
        if (!fresh || fresh.status !== "ENABLED" || fresh.revokedAt) throw new AppError(403, "GRANT_REVOKED", "Permiso revocado");
        if (fresh.accessExpiresAt && fresh.accessExpiresAt < new Date()) throw new AppError(410, "ACCESS_EXPIRED", "Acceso expirado");
        if (fresh.maxDownloads !== null && fresh.downloadsUsed >= fresh.maxDownloads) throw new AppError(429, "DOWNLOAD_LIMIT_REACHED", "Se alcanzó el límite de descargas");
        await tx.downloadGrant.update({ where: { id: fresh.id }, data: { downloadsUsed: { increment: 1 }, lastDownloadAt: new Date() } });
        await tx.downloadLog.create({ data: { tenantId, siteId, grantId: fresh.id, orderId: fresh.orderId, orderItemId: fresh.orderItemId, tokenId: resolved.token.id, status: "SUCCESS", bytes: buffer.length, ipHash: context.ipHash ?? null } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      granted = true;
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (typeof error === "object" && error && "code" in error && String((error as { code?: string }).code) === "P2034") continue;
      throw error;
    }
  }
  if (!granted) throw new AppError(409, "DOWNLOAD_CONFLICT", "No fue posible registrar la descarga; intenta nuevamente");
  return { buffer, fileName: asset.originalName, mimeType: asset.mimeType, grant: resolved.grant };
}
async function logDownload(tenantId: string, siteId: string, grant: { id: string; orderId: string; orderItemId: string }, tokenId: string | null, status: string, reason: string, bytes: number | null, ipHash?: string) {
  await prisma.downloadLog.create({ data: { tenantId, siteId, grantId: grant.id, orderId: grant.orderId, orderItemId: grant.orderItemId, tokenId, status, reason, bytes, ipHash: ipHash ?? null } }).catch(() => undefined);
}

export async function listOrderFulfillment(tenantId: string, siteId: string, orderId: string) {
  const order = await prisma.order.findFirst({ where: { id: orderId, tenantId, siteId }, include: { items: true } });
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  const fulfillments = await prisma.digitalFulfillment.findMany({ where: { orderId, tenantId, siteId } });
  const grants = await prisma.downloadGrant.findMany({ where: { orderId, tenantId, siteId }, include: { logs: { orderBy: { createdAt: "desc" }, take: 20 }, tokens: { orderBy: { createdAt: "desc" } } } });
  return order.items.filter((i) => i.productType === "DIGITAL").map((item) => {
    const fulfillment = fulfillments.find((f) => f.orderItemId === item.id);
    const grant = grants.find((g) => g.orderItemId === item.id);
    const lastDownload = grant?.logs.find((l) => l.status === "SUCCESS");
    const activeTokens = grant?.tokens.filter((t) => !t.revokedAt && t.expiresAt > new Date()).length ?? 0;
    return { orderItemId: item.id, productName: item.productName, assetVersion: item.digitalAssetVersion ?? grant?.assetVersion ?? null, fulfillmentStatus: fulfillment?.status ?? "PENDING", emailStatus: fulfillment?.emailStatus ?? "PENDING", enabledAt: grant?.accessStartsAt.toISOString() ?? null, accessExpiresAt: grant?.accessExpiresAt?.toISOString() ?? null, grantStatus: grant?.status ?? "PENDING", environment: grant?.environment ?? fulfillment?.environment ?? "SANDBOX", maxDownloads: grant?.maxDownloads ?? null, downloadsUsed: grant?.downloadsUsed ?? 0, lastDownloadAt: grant?.lastDownloadAt?.toISOString() ?? null, lastDownloadStatus: lastDownload?.status ?? null, activeTokens, error: fulfillment?.error ?? null, grantId: grant?.id ?? null, logs: (grant?.logs ?? []).map((l) => ({ id: l.id, status: l.status, reason: l.reason, bytes: l.bytes, createdAt: l.createdAt.toISOString() })) };
  });
}

export async function adminResendFulfillment(tenantId: string, siteId: string, orderId: string, grantId: string, generateNewLinks: boolean) {
  const grant = await prisma.downloadGrant.findFirst({ where: { id: grantId, orderId, tenantId, siteId } });
  if (!grant) throw new AppError(404, "GRANT_NOT_FOUND", "Permiso no encontrado");
  if (grant.status !== "ENABLED" || grant.revokedAt) throw new AppError(409, "GRANT_REVOKED", "El permiso está revocado o expirado");
  if (generateNewLinks) await prisma.downloadToken.updateMany({ where: { grantId: grant.id, revokedAt: null }, data: { revokedAt: new Date() } });
  await prisma.fulfillmentEvent.create({ data: { tenantId, siteId, orderId, type: generateNewLinks ? "ADMIN_LINKS_REGENERATED" : "ADMIN_RESEND_REQUESTED", payload: { grantId, admin: true } as Prisma.InputJsonValue } });
  const { enqueueNotification } = await import("../notifications/notifications.service.js");
  const order = await prisma.order.findFirst({ where: { id: orderId, tenantId, siteId } });
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  const buyer = order.buyer as { email?: string; firstName?: string; lastName?: string };
  await enqueueNotification({ tenantId, siteId, event: "DOWNLOAD_ACCESS_RENEWED", templateKey: "DOWNLOAD_ACCESS_RENEWED", orderId, recipientEmail: (buyer.email ?? grant.buyerEmail).toLowerCase(), recipientName: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim(), payload: { grantIds: [grant.id], forceNewLinks: generateNewLinks }, dedupeKey: `admin-renew:${grant.id}:${Date.now()}` });
  await prisma.digitalFulfillment.updateMany({ where: { orderItemId: grant.orderItemId, tenantId, siteId }, data: { emailStatus: "PENDING" } });
  return { ok: true, message: "Instrucciones de acceso encoladas para envío." };
}

export async function adminRevokeGrant(tenantId: string, siteId: string, orderId: string, grantId: string, reason: string) {
  const grant = await prisma.downloadGrant.findFirst({ where: { id: grantId, orderId, tenantId, siteId } });
  if (!grant) throw new AppError(404, "GRANT_NOT_FOUND", "Permiso no encontrado");
  await prisma.$transaction([
    prisma.downloadGrant.update({ where: { id: grant.id }, data: { status: "REVOKED", revokedAt: new Date(), revocationReason: reason.slice(0, 300) } }),
    prisma.downloadToken.updateMany({ where: { grantId: grant.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.fulfillmentEvent.create({ data: { tenantId, siteId, orderId, type: "GRANT_REVOKED", payload: { grantId: grant.id, reason: reason.slice(0, 300) } as Prisma.InputJsonValue } }),
  ]);
  return { ok: true };
}
