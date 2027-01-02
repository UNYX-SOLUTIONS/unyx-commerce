import { createHmac, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { decryptSecretJson } from "../payments/payments.crypto.js";
import type { SiteScope } from "../cms/scope.js";
import { buildCartContexts, resolveCartByToken } from "./commerce.cart.service.js";
import { computeCartState } from "./commerce.checkout.js";
import { computeLineTax } from "./commerce.tax.js";
import { deriveOrderAccessToken, sha256 } from "./commerce.tokens.js";
import { publicOrder } from "./commerce.orders.service.js";
import {
  assertProviderEnvironmentAllowed,
  getPaymentProvider,
  PaymentProviderConnectionError,
  PaymentProviderTimeoutError,
  sensitiveCardKeys,
  validateDatafastCredentials,
  type PaymentProviderConfigContext,
} from "../payments/payments.adapters.js";

export interface CheckoutSnapshotItem {
  cartItemId: string;
  productId: string;
  variantId: string | null;
  productName: string;
  productType: string;
  sku: string | null;
  imageUrl: string | null;
  unitPriceCents: number | null;
  currency: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  taxConfig: unknown;
  digitalAssetId: string | null;
  digitalAssetVersion: number | null;
  quantity: number;
}

export interface CheckoutTaxBreakdown {
  base0Cents: number;
  baseImpCents: number;
  ivaCents: number;
  totalCents: number;
}

export function computeCheckoutTaxBreakdown(lines: Array<{ subtotalCents: number; discountCents?: number; taxCents: number; totalCents: number; taxConfig: unknown }>): CheckoutTaxBreakdown {
  let base0Cents = 0;
  let baseImpCents = 0;
  let ivaCents = 0;
  let totalCents = 0;
  for (const line of lines) {
    const net = Math.max(0, line.subtotalCents - (line.discountCents ?? 0));
    const expected = computeLineTax(net, line.taxConfig);
    if (expected.issue) throw new AppError(409, expected.issue, "La configuración tributaria del producto está incompleta.");
    if (expected.taxCents !== line.taxCents || expected.totalCents !== line.totalCents) {
      throw new AppError(409, "TAX_CONFIG_INVALID", "El desglose tributario del carrito no coincide con el total");
    }
    base0Cents += expected.base0Cents;
    baseImpCents += expected.baseImpCents;
    ivaCents += expected.ivaCents;
    totalCents += expected.totalCents;
  }
  if (base0Cents + baseImpCents + ivaCents !== totalCents) {
    throw new AppError(409, "TAX_CONFIG_INVALID", "El desglose tributario del carrito no coincide con el total");
  }
  return { base0Cents, baseImpCents, ivaCents, totalCents };
}

function checkoutTokenFor(siteId: string, idempotencyKey: string): string {
  return createHmac("sha256", env.JWT_SECRET).update(`checkout:${siteId}:${idempotencyKey}`).digest("base64url");
}
function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function parseItems(value: unknown): CheckoutSnapshotItem[] {
  return Array.isArray(value) ? value as CheckoutSnapshotItem[] : [];
}
function parseBuyer(value: unknown) {
  const buyer = objectValue(value);
  return {
    firstName: String(buyer.firstName ?? ""),
    lastName: String(buyer.lastName ?? ""),
    email: String(buyer.email ?? ""),
    phone: String(buyer.phone ?? ""),
    country: String(buyer.country ?? ""),
    idType: String(buyer.idType ?? ""),
    idNumber: String(buyer.idNumber ?? ""),
  };
}
function providerConfigContext(config: { id: string; tenantId: string; siteId: string; provider: string; environment: "SANDBOX" | "PRODUCTION"; accountReference: string | null; credentialsCiphertext: string | null }): PaymentProviderConfigContext {
  return {
    id: config.id,
    tenantId: config.tenantId,
    siteId: config.siteId,
    provider: config.provider,
    environment: config.environment,
    accountReference: config.accountReference,
    credentials: config.credentialsCiphertext ? decryptSecretJson(config.credentialsCiphertext) : {},
  };
}
async function resolveProviderConfig(scope: { tenantId: string; siteId: string }, providerConfigId: string | undefined, currency: string) {
  const config = providerConfigId
    ? await prisma.paymentProviderConfig.findFirst({ where: { id: providerConfigId, tenantId: scope.tenantId, siteId: scope.siteId } })
    : await prisma.paymentProviderConfig.findFirst({
        where: { tenantId: scope.tenantId, siteId: scope.siteId, environment: "SANDBOX", enabled: true, provider: { in: ["datafast", "sandbox_local"] }, currencies: { has: currency.toUpperCase() } },
        orderBy: { priority: "asc" },
      });
  if (!config) throw new AppError(404, "PAYMENT_CONFIG_NOT_FOUND", "No hay un método de pago configurado y habilitado para el sitio");
  if (!config.enabled) throw new AppError(409, "PAYMENT_CONFIG_DISABLED", "El método de pago está deshabilitado");
  assertProviderEnvironmentAllowed(config.environment);
  if (!config.currencies.map((c) => c.toUpperCase()).includes(currency.toUpperCase())) throw new AppError(400, "CURRENCY_NOT_SUPPORTED", "El método de pago no admite la moneda del carrito");
  const provider = getPaymentProvider(config.provider);
  if (!provider) throw new AppError(400, "PAYMENT_PROVIDER_UNAVAILABLE", "Proveedor de pago no disponible");
  const ctx = providerConfigContext(config);
  if (config.provider === "datafast") {
    const missing = validateDatafastCredentials(ctx.credentials);
    if (missing.length > 0) throw new AppError(400, "PAYMENT_CONFIG_INVALID", `Configuración Datafast incompleta: ${missing.join(", ")}`);
  }
  return { config, provider, ctx };
}

type SessionWithPayments = Prisma.CheckoutSessionGetPayload<{ include: { payments: true } }>;

export function checkoutSessionView(scope: { tenantId: string; siteId: string }, session: SessionWithPayments, options: { checkoutToken?: string } = {}) {
  const items = parseItems(session.items);
  const payments = [...session.payments].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const paid = payments.find((p) => p.status === "PAID");
  const latest = paid ?? payments.at(-1) ?? null;
  const meta = objectValue(latest?.metadata);
  const buyer = parseBuyer(session.buyer);
  return {
    status: session.status,
    provider: session.provider,
    environment: session.environment,
    currency: session.currency,
    subtotalCents: session.subtotalCents,
    discountCents: session.discountCents,
    taxCents: session.taxCents,
    base0Cents: session.base0Cents,
    baseImpCents: session.baseImpCents,
    ivaCents: session.ivaCents,
    totalCents: session.totalCents,
    taxIncluded: session.taxCents > 0 && session.subtotalCents - session.discountCents === session.totalCents,
    itemCount: session.itemCount,
    expiresAt: session.expiresAt.toISOString(),
    items: items.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      productType: item.productType,
      imageUrl: item.imageUrl,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents ?? 0,
      subtotalCents: item.subtotalCents,
      taxCents: item.taxCents,
      totalCents: item.totalCents,
      currency: item.currency,
    })),
    buyer: { firstName: buyer.firstName, lastName: buyer.lastName, email: buyer.email },
    payment: {
      status: latest?.status ?? null,
      requiresAction: Boolean(latest && latest.status === "PENDING" && typeof meta.checkoutId === "string" && meta.checkoutId),
      checkoutId: typeof meta.checkoutId === "string" ? meta.checkoutId : null,
      widgetBaseUrl: typeof meta.widgetBaseUrl === "string" ? meta.widgetBaseUrl : null,
      shopperResultUrl: typeof meta.shopperResultUrl === "string" ? meta.shopperResultUrl : null,
      sandbox: session.environment === "SANDBOX" && session.provider === "sandbox_local",
      failureCode: latest?.status === "FAILED" ? "PAYMENT_REJECTED" : latest?.status === "EXPIRED" ? "PAYMENT_EXPIRED" : null,
    },
    order: session.orderId ? { orderNumber: null, accessToken: null } : null,
    ...(options.checkoutToken ? { checkoutToken: options.checkoutToken } : {}),
  };
}

async function sessionOrderView(scope: { tenantId: string; siteId: string }, session: SessionWithPayments, checkoutToken?: string) {
  const base = checkoutSessionView(scope, session, checkoutToken ? { checkoutToken } : {});
  if (!session.orderId) return base;
  const order = await prisma.order.findFirst({ where: { id: session.orderId, tenantId: scope.tenantId, siteId: scope.siteId }, include: { items: true, history: true } });
  if (!order) return base;
  return {
    ...base,
    order: {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      fulfillmentStatus: order.fulfillmentStatus,
      accessToken: deriveOrderAccessToken(scope.siteId, `checkout:${session.id}`),
    },
  };
}

async function loadSessionByToken(scope: { tenantId: string; siteId: string }, token: string | undefined) {
  if (!token) throw new AppError(404, "CHECKOUT_SESSION_NOT_FOUND", "Sesión de checkout no encontrada");
  const session = await prisma.checkoutSession.findFirst({
    where: { tenantId: scope.tenantId, siteId: scope.siteId, publicTokenHash: sha256(token) },
    include: { payments: true },
  });
  if (!session) throw new AppError(404, "CHECKOUT_SESSION_NOT_FOUND", "Sesión de checkout no encontrada");
  return session;
}

async function updateSessionStatus(tx: Prisma.TransactionClient, session: { id: string; tenantId: string; siteId: string; status: string }, toStatus: Prisma.CheckoutSessionUpdateInput["status"] & string, note?: string) {
  const fromStatus = session.status as Prisma.CheckoutSessionUpdateInput["status"];
  if (fromStatus === toStatus) return;
  await tx.checkoutSession.update({ where: { id: session.id }, data: { status: toStatus } });
  await tx.checkoutSessionHistory.create({ data: { checkoutSessionId: session.id, tenantId: session.tenantId, siteId: session.siteId, fromStatus: fromStatus as never, toStatus: toStatus as never, note: note?.slice(0, 500) ?? null } });
}

async function createPaymentAttempt(scope: { tenantId: string; siteId: string }, session: SessionWithPayments, config: { id: string; provider: string; environment: "SANDBOX" | "PRODUCTION"; accountReference: string | null; credentialsCiphertext: string | null }, attemptNumber: number, buyer: ReturnType<typeof parseBuyer>, billing: Record<string, unknown>, clientIp?: string) {
  const { provider, ctx } = await resolveProviderConfig(scope, config.id, session.currency);
  const paymentId = randomUUID();
  const merchantTransactionId = `UNYX-${paymentId}`;
  const payment = await prisma.payment.create({
    data: {
      id: paymentId,
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      orderId: null,
      checkoutSessionId: session.id,
      providerConfigId: config.id,
      provider: config.provider,
      environment: config.environment,
      status: "PENDING",
      amountCents: session.totalCents,
      currency: session.currency,
      idempotencyKey: `${session.idempotencyKey}:attempt:${attemptNumber}`,
      metadata: { checkoutSessionId: session.id, merchantTransactionId, buyerEmail: buyer.email } as Prisma.InputJsonValue,
      attempts: { create: { tenantId: scope.tenantId, siteId: scope.siteId, attemptNumber, status: "PENDING" } },
    },
  });
  await prisma.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, toStatus: "PENDING", note: `Intento de pago ${attemptNumber} creado; pedido aún no generado` } });
  const items = parseItems(session.items);
  let result;
  try {
    result = await provider.createSession({
      config: ctx,
      order: { orderId: session.id, orderNumber: session.id, amountCents: session.totalCents, currency: session.currency, buyerEmail: buyer.email },
      paymentId: payment.id,
      idempotencyKey: payment.idempotencyKey,
      metadata: { merchantTransactionId, checkoutSessionId: session.id },
      buyer: {
        firstName: buyer.firstName, lastName: buyer.lastName, email: buyer.email, phone: buyer.phone,
        idType: buyer.idType, idNumber: buyer.idNumber, country: buyer.country,
      },
      billing: { street1: typeof billing.street1 === "string" ? billing.street1 : undefined, country: typeof billing.country === "string" ? billing.country : buyer.country },
      items: items.map((item) => ({ productName: item.productName, quantity: item.quantity, unitPriceCents: item.unitPriceCents ?? 0, currency: item.currency, sku: item.sku })),
      totals: { base0Cents: session.base0Cents, baseImpCents: session.baseImpCents, ivaCents: session.ivaCents, totalCents: session.totalCents },
      clientIp,
      merchantCustomerId: session.customerId ?? undefined,
    });
  } catch (error) {
    if (error instanceof AppError && error.status < 500) {
      await prisma.$transaction(async (tx) => {
        await tx.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureCode: error.code, failureMessage: error.message.slice(0, 300), attempts: { updateMany: { where: { paymentId: payment.id }, data: { status: "FAILED", errorCode: error.code, errorMessage: error.message.slice(0, 300), finishedAt: new Date() } } } } });
        await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: "PENDING", toStatus: "FAILED", note: error.code } });
        await updateSessionStatus(tx, session, "FAILED", `No se pudo iniciar el pago: ${error.code}`);
      });
      throw error;
    }
    const timeout = error instanceof PaymentProviderTimeoutError;
    const code = timeout ? "PROVIDER_TIMEOUT" : error instanceof PaymentProviderConnectionError ? "PROVIDER_CONNECTION_ERROR" : "PROVIDER_UNCERTAIN";
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({ where: { id: payment.id }, data: { status: timeout ? "UNCERTAIN" : "PENDING_RECONCILIATION", failureCode: code, failureMessage: "Respuesta incierta del proveedor al iniciar el pago", attempts: { updateMany: { where: { paymentId: payment.id }, data: { status: "UNCERTAIN", errorCode: code, finishedAt: new Date() } } } } });
      await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: "PENDING", toStatus: timeout ? "UNCERTAIN" : "PENDING_RECONCILIATION", note: code } });
      await tx.paymentReconciliation.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, issueType: "PROVIDER_CREATE_UNCERTAIN", status: "PENDING", expectedAmountCents: session.totalCents, expectedCurrency: session.currency, notes: "Creación de checkout con respuesta incierta; verificar antes de reintentar" } });
      await updateSessionStatus(tx, session, "NEEDS_RECONCILIATION", "Respuesta incierta al iniciar el pago");
    });
    throw new AppError(502, "PAYMENT_PROVIDER_UNAVAILABLE", "No fue posible iniciar el pago en el proveedor. No se realizó ningún cobro confirmado; espera unos segundos y reintenta.");
  }
  const meta = result.checkoutId || result.widgetBaseUrl || result.shopperResultUrl ? {
    ...(payment.metadata as Record<string, unknown>),
    checkoutId: result.checkoutId ?? result.externalReference ?? null,
    widgetBaseUrl: result.widgetBaseUrl ?? null,
    shopperResultUrl: result.shopperResultUrl ?? null,
  } : payment.metadata;
  if (result.status === "FAILED") {
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureCode: "PAYMENT_PROVIDER_REJECTED", failureMessage: (result.message ?? "El pago fue rechazado por el proveedor").slice(0, 300), metadata: meta as Prisma.InputJsonValue, attempts: { updateMany: { where: { paymentId: payment.id }, data: { status: "FAILED", errorCode: "PAYMENT_PROVIDER_REJECTED", finishedAt: new Date() } } } } });
      await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: "PENDING", toStatus: "FAILED", note: "PAYMENT_PROVIDER_REJECTED" } });
      await updateSessionStatus(tx, session, "REJECTED", "El proveedor rechazó el inicio del pago");
    });
  } else {
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({ where: { id: payment.id }, data: { externalReference: result.externalReference || null, metadata: meta as Prisma.InputJsonValue, attempts: { updateMany: { where: { paymentId: payment.id }, data: { status: result.requiresAction ? "REQUIRES_ACTION" : "PROCESSING", externalReference: result.externalReference || null, responsePayload: { requiresAction: Boolean(result.requiresAction), message: result.message ?? null } as Prisma.InputJsonValue } } } } });
      await updateSessionStatus(tx, session, "PAYMENT_PENDING", "Checkout iniciado; pendiente de confirmación del proveedor");
    });
  }
  const refreshed = await loadSessionByToken(scope, checkoutTokenFor(scope.siteId, session.idempotencyKey));
  return refreshed;
}

export async function createCheckoutSession(
  scope: { tenantId: string; siteId: string },
  input: {
    firstName: string; lastName: string; email: string; phone?: string; country?: string; idType?: string; idNumber?: string;
    billing?: Record<string, unknown>; marketingOptIn?: boolean; termsVersion: string; termsAccepted: boolean;
    expectedTotalCents: number; expectedCurrency: string; idempotencyKey: string; providerConfigId?: string;
  },
  options: { customerId?: string | null; cartToken?: string; clientIp?: string } = {}
) {
  if (!input.termsAccepted) throw new AppError(400, "TERMS_NOT_ACCEPTED", "Debes aceptar los términos para continuar");
  if (sensitiveCardKeys(input as unknown as Record<string, unknown>).length > 0 || sensitiveCardKeys(input.billing ?? {}).length > 0) {
    throw new AppError(400, "CARD_DATA_NOT_ALLOWED", "No envíes datos de tarjeta al servidor; el pago se completa únicamente en el formulario seguro del proveedor");
  }
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey) throw new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Falta la clave de idempotencia del checkout");
  const existingSession = await prisma.checkoutSession.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey } }, include: { payments: true } });
  if (existingSession) {
    return { session: await sessionOrderView(scope, existingSession, checkoutTokenFor(scope.siteId, idempotencyKey)), reused: true };
  }
  const resolved = await resolveCartByToken(scope as SiteScope, options.cartToken, false, options.customerId ?? null);
  if (!resolved) throw new AppError(404, "CART_EMPTY", "No hay un carrito activo para continuar al pago");
  const cart = await prisma.cart.findFirst({ where: { id: resolved.cartId, tenantId: scope.tenantId, siteId: scope.siteId, status: "ACTIVE" }, include: { items: { orderBy: { createdAt: "asc" } } } });
  if (!cart || cart.items.length === 0) throw new AppError(409, "CART_EMPTY", "El carrito está vacío");
  const contexts = await buildCartContexts(scope as SiteScope, cart.items.map((i) => i.productId));
  const summary = computeCartState(cart.items.map((i) => ({ id: i.id, productId: i.productId, variantId: i.variantId, quantity: i.quantity, unitPriceCents: i.unitPriceCents, currency: i.currency })), contexts);
  if (summary.issues.length > 0) throw new AppError(409, summary.issues[0]!.code, summary.issues[0]!.message);
  if (summary.currency !== input.expectedCurrency.toUpperCase() || summary.totalCents !== input.expectedTotalCents) {
    throw new AppError(409, "CART_PRICE_CHANGED", "Los importes del carrito cambiaron; revisa y confirma nuevamente el resumen");
  }
  const tax = computeCheckoutTaxBreakdown(summary.lines);
  if (tax.totalCents !== summary.totalCents) throw new AppError(409, "TAX_CONFIG_INVALID", "El total tributario no coincide con el total del carrito");
  const items: CheckoutSnapshotItem[] = summary.lines.map((l) => ({
    cartItemId: l.cartItemId, productId: l.productId, variantId: l.variantId, productName: l.productName, productType: l.productType, sku: l.sku, imageUrl: l.imageUrl,
    unitPriceCents: l.unitPriceCents, currency: l.currency, subtotalCents: l.subtotalCents, discountCents: l.discountCents, taxCents: l.taxCents, totalCents: l.totalCents,
    taxConfig: l.taxConfig ?? null, digitalAssetId: l.digitalAssetId, digitalAssetVersion: l.digitalAssetVersion, quantity: l.quantity,
  }));
  const buyer = parseBuyer(input);
  buyer.email = buyer.email.toLowerCase();
  const billing = objectValue(input.billing);
  const { config } = await resolveProviderConfig(scope, input.providerConfigId, summary.currency);
  const publicToken = checkoutTokenFor(scope.siteId, idempotencyKey);
  let session: SessionWithPayments;
  try {
    session = await prisma.$transaction(async (tx) => {
      const created = await tx.checkoutSession.create({
        data: {
          tenantId: scope.tenantId, siteId: scope.siteId, status: "PAYMENT_PENDING", provider: config.provider, environment: config.environment, providerConfigId: config.id,
          publicTokenHash: sha256(publicToken), cartId: cart.id, customerId: options.customerId ?? null,
          buyer: buyer as unknown as Prisma.InputJsonValue, billing: billing as Prisma.InputJsonValue,
          termsVersion: input.termsVersion, termsAcceptedAt: new Date(), currency: summary.currency,
          subtotalCents: summary.subtotalCents, discountCents: summary.discountCents, taxCents: summary.taxCents,
          base0Cents: tax.base0Cents, baseImpCents: tax.baseImpCents, ivaCents: tax.ivaCents, totalCents: summary.totalCents, itemCount: summary.itemCount,
          items: items as unknown as Prisma.InputJsonValue, idempotencyKey, expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      });
      await tx.checkoutSessionHistory.create({ data: { checkoutSessionId: created.id, tenantId: scope.tenantId, siteId: scope.siteId, toStatus: "PAYMENT_PENDING", note: "Sesión de checkout creada con snapshot del carrito" } });
      return tx.checkoutSession.findUniqueOrThrow({ where: { id: created.id }, include: { payments: true } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "P2002") {
      const replay = await prisma.checkoutSession.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey } }, include: { payments: true } });
      if (replay) return { session: await sessionOrderView(scope, replay, publicToken), reused: true };
    }
    throw error;
  }
  const withPayment = await createPaymentAttempt(scope, session, config, 1, buyer, billing, options.clientIp);
  return { session: await sessionOrderView(scope, withPayment, publicToken), reused: false };
}

export async function getCheckoutSession(scope: { tenantId: string; siteId: string }, token: string | undefined) {
  const session = await loadSessionByToken(scope, token);
  if (session.status === "PAYMENT_PENDING" && session.expiresAt.getTime() < Date.now() && !session.payments.some((p) => p.status === "PAID")) {
    await prisma.$transaction(async (tx) => {
      await tx.checkoutSession.update({ where: { id: session.id }, data: { status: "EXPIRED" } });
      await tx.checkoutSessionHistory.create({ data: { checkoutSessionId: session.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: "PAYMENT_PENDING", toStatus: "EXPIRED", note: "Sesión de checkout expirada" } });
    });
    session.status = "EXPIRED";
  }
  return sessionOrderView(scope, session);
}

async function markPaymentStatus(session: SessionWithPayments, payment: SessionWithPayments["payments"][number], toStatus: "FAILED" | "EXPIRED" | "PENDING_RECONCILIATION" | "UNCERTAIN" | "PROCESSING", note: string, failureCode?: string) {
  await prisma.$transaction(async (tx) => {
    const fresh = await tx.payment.findUnique({ where: { id: payment.id } });
    if (!fresh || fresh.status === "PAID" || fresh.status === toStatus) return;
    await tx.payment.update({ where: { id: payment.id }, data: { status: toStatus, failureCode: failureCode ?? null, failureMessage: failureCode ? note.slice(0, 300) : null } });
    await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: session.tenantId, siteId: session.siteId, fromStatus: fresh.status, toStatus, note: note.slice(0, 300) } });
    await tx.paymentAttempt.updateMany({ where: { paymentId: payment.id }, data: { status: toStatus === "FAILED" ? "FAILED" : toStatus === "EXPIRED" ? "EXPIRED" : toStatus === "PROCESSING" ? "PROCESSING" : "UNCERTAIN", errorCode: failureCode ?? null, finishedAt: ["FAILED", "EXPIRED"].includes(toStatus) ? new Date() : null } });
    if (toStatus === "PENDING_RECONCILIATION" || toStatus === "UNCERTAIN") {
      await tx.paymentReconciliation.create({ data: { paymentId: payment.id, tenantId: session.tenantId, siteId: session.siteId, issueType: failureCode ?? "UNCERTAIN_RESULT", status: "PENDING", expectedAmountCents: payment.amountCents, expectedCurrency: payment.currency, notes: note.slice(0, 300) } });
    }
  });
}

async function materializeOrderFromSession(scope: { tenantId: string; siteId: string }, sessionId: string) {
  return prisma.$transaction(async (tx) => {
    const session = await tx.checkoutSession.findFirst({ where: { id: sessionId, tenantId: scope.tenantId, siteId: scope.siteId }, include: { payments: true } });
    if (!session) throw new AppError(404, "CHECKOUT_SESSION_NOT_FOUND", "Sesión de checkout no encontrada");
    if (session.orderId) {
      const existing = await tx.order.findUnique({ where: { id: session.orderId }, include: { items: true, history: true } });
      if (existing) return existing;
    }
    const paidPayment = session.payments.find((p) => p.status === "PAID");
    if (!paidPayment) throw new AppError(409, "PAYMENT_NOT_CONFIRMED", "El pago aún no está confirmado");
    const existingByKey = await tx.order.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey: `checkout:${session.id}` } }, include: { items: true, history: true } });
    if (existingByKey) {
      await tx.checkoutSession.update({ where: { id: session.id }, data: { orderId: existingByKey.id, status: "APPROVED" } });
      return existingByKey;
    }
    const buyer = parseBuyer(session.buyer);
    const billing = objectValue(session.billing);
    const items = parseItems(session.items);
    let customerId: string | null = session.customerId ?? null;
    if (!customerId) {
      let customer = await tx.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email: buyer.email } } });
      if (!customer) {
        customer = await tx.customer.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, email: buyer.email, firstName: buyer.firstName, lastName: buyer.lastName, phone: buyer.phone || null, country: buyer.country || null, idType: buyer.idType || null, idNumber: buyer.idNumber || null, accountStatus: "GUEST", lastActivityAt: new Date() } });
        customerId = customer.id;
      } else if (customer.accountStatus === "GUEST") {
        await tx.customer.update({ where: { id: customer.id }, data: { firstName: buyer.firstName, lastName: buyer.lastName, phone: buyer.phone || null, country: buyer.country || null, idType: buyer.idType || null, idNumber: buyer.idNumber || null, lastActivityAt: new Date() } });
        customerId = customer.id;
      }
      // Cuenta ACTIVE existente: un invitado no se vincula por correo sin verificación.
    }
    const year = new Date().getFullYear();
    const sequence = await tx.orderSequence.upsert({ where: { siteId_year: { siteId: scope.siteId, year } }, update: { lastNumber: { increment: 1 } }, create: { siteId: scope.siteId, year, lastNumber: 1 } });
    const orderNumber = `ORD-${year}-${String(sequence.lastNumber).padStart(6, "0")}`;
    const allNonPhysical = items.every((item) => item.productType !== "PHYSICAL");
    const accessToken = deriveOrderAccessToken(scope.siteId, `checkout:${session.id}`);
    const order = await tx.order.create({
      data: {
        tenantId: scope.tenantId, siteId: scope.siteId, customerId, orderNumber,
        buyer: buyer as unknown as Prisma.InputJsonValue, billing: billing as unknown as Prisma.InputJsonValue, currency: session.currency,
        subtotalCents: session.subtotalCents, discountCents: session.discountCents, taxCents: session.taxCents, totalCents: session.totalCents,
        status: "CONFIRMED", paymentStatus: "PAID", fulfillmentStatus: allNonPhysical ? "NOT_APPLICABLE" : "PENDING",
        termsVersion: session.termsVersion, termsAcceptedAt: session.termsAcceptedAt, marketingOptIn: false,
        idempotencyKey: `checkout:${session.id}`, publicTokenHash: sha256(accessToken),
        paymentProvider: paidPayment.provider, paymentReference: paidPayment.externalReference,
        items: { create: items.map((item) => ({ tenantId: scope.tenantId, siteId: scope.siteId, productId: item.productId, variantId: item.variantId, productName: item.productName, sku: item.sku, productType: item.productType as never, imageUrl: item.imageUrl, quantity: item.quantity, unitPriceCents: item.unitPriceCents ?? 0, subtotalCents: item.subtotalCents, discountCents: item.discountCents, taxCents: item.taxCents, totalCents: item.totalCents, currency: item.currency, taxConfig: (item.taxConfig ?? null) as Prisma.InputJsonValue, digitalAssetId: item.digitalAssetId, digitalAssetVersion: item.digitalAssetVersion, metadata: { variantId: item.variantId } as Prisma.InputJsonValue })) },
      },
      include: { items: true, history: true },
    });
    await tx.payment.update({ where: { id: paidPayment.id }, data: { orderId: order.id, confirmedAmountCents: session.totalCents } });
    await tx.orderStatusHistory.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, toStatus: "CONFIRMED", paymentTo: "PAID", fulfillmentTo: allNonPhysical ? "NOT_APPLICABLE" : "PENDING", note: `Pago confirmado vía ${paidPayment.provider} (${paidPayment.environment}); pedido generado`, changedById: customerId } });
    await tx.orderEvent.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "ORDER_CREATED", payload: { totalCents: session.totalCents, currency: session.currency, source: "checkout_session" } as Prisma.InputJsonValue } });
    await tx.orderEvent.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "PAYMENT_CONFIRMED", payload: { paymentId: paidPayment.id, amountCents: session.totalCents, currency: session.currency, environment: paidPayment.environment } as Prisma.InputJsonValue } });
    const digitalItems = order.items.filter((item) => item.productType === "DIGITAL");
    const paymentPayload = {
      orderId: order.id, orderNumber: order.orderNumber, paymentId: paidPayment.id, customerId: order.customerId, environment: paidPayment.environment,
      confirmedAt: new Date().toISOString(), amountCents: session.totalCents, currency: session.currency,
      digitalItems: digitalItems.map((item) => ({ orderItemId: item.id, productId: item.productId, productName: item.productName, digitalAssetId: item.digitalAssetId, digitalAssetVersion: item.digitalAssetVersion, quantity: item.quantity })),
    };
    await tx.outboxEvent.upsert({ where: { dedupeKey: `order-received:${order.id}` }, update: {}, create: { tenantId: scope.tenantId, siteId: scope.siteId, aggregateType: "Order", aggregateId: order.id, type: "ORDER_RECEIVED", dedupeKey: `order-received:${order.id}`, payload: { orderId: order.id } as Prisma.InputJsonValue } });
    await tx.outboxEvent.upsert({ where: { dedupeKey: `payment-confirmed:${paidPayment.id}` }, update: {}, create: { tenantId: scope.tenantId, siteId: scope.siteId, aggregateType: "Payment", aggregateId: paidPayment.id, type: "PAYMENT_CONFIRMED", dedupeKey: `payment-confirmed:${paidPayment.id}`, payload: paymentPayload as Prisma.InputJsonValue } });
    if (session.cartId) await tx.cart.updateMany({ where: { id: session.cartId, tenantId: scope.tenantId, siteId: scope.siteId, status: "ACTIVE" }, data: { status: "CONVERTED" } });
    await tx.checkoutSession.update({ where: { id: session.id }, data: { orderId: order.id, status: "APPROVED" } });
    await tx.checkoutSessionHistory.create({ data: { checkoutSessionId: session.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: session.status, toStatus: "APPROVED", note: `Pedido ${orderNumber} generado tras pago confirmado` } });
    return order;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

async function confirmPaidPayment(scope: { tenantId: string; siteId: string }, session: SessionWithPayments, payment: SessionWithPayments["payments"][number], result: { amountCents?: number | null; currency?: string | null; environment?: "SANDBOX" | "PRODUCTION" | null }) {
  const amountMismatch = (result.amountCents ?? null) !== payment.amountCents || (result.currency ? result.currency !== payment.currency : true);
  const environmentMismatch = (result.environment ?? null) !== payment.environment;
  if (amountMismatch || environmentMismatch) {
    await markPaymentStatus(session, payment, "PENDING_RECONCILIATION", amountMismatch ? "AMOUNT_OR_CURRENCY_MISMATCH" : "ENVIRONMENT_MISMATCH", amountMismatch ? "AMOUNT_CURRENCY_MISMATCH" : "ENVIRONMENT_MISMATCH");
    await prisma.$transaction(async (tx) => { await updateSessionStatus(tx, session, "NEEDS_RECONCILIATION", "Pago con importe/moneda/ambiente inconsistente"); });
    return;
  }
  // Fase 1 durable: registrar el pago confirmado aunque falle la creación del pedido.
  await prisma.$transaction(async (tx) => {
    const fresh = await tx.payment.findUnique({ where: { id: payment.id } });
    if (!fresh) return;
    if (fresh.status !== "PAID") {
      await tx.payment.update({ where: { id: payment.id }, data: { status: "PAID", confirmedAmountCents: payment.amountCents, failureCode: null, failureMessage: null } });
      await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: fresh.status, toStatus: "PAID", note: "Pago verificado servidor a servidor" } });
      await tx.paymentAttempt.updateMany({ where: { paymentId: payment.id }, data: { status: "SUCCEEDED", finishedAt: new Date() } });
      const existingEvent = await tx.paymentEvent.findFirst({ where: { siteId: scope.siteId, provider: payment.provider, environment: payment.environment, externalEventId: `verify:${payment.id}:paid` } });
      if (!existingEvent) {
        await tx.paymentEvent.create({ data: { paymentId: payment.id, orderId: null, tenantId: scope.tenantId, siteId: scope.siteId, provider: payment.provider, environment: payment.environment, externalEventId: `verify:${payment.id}:paid`, type: "PAID", normalizedStatus: "PAID", payload: { amountCents: payment.amountCents, currency: payment.currency, environment: payment.environment } as Prisma.InputJsonValue, result: "CONFIRMED" } });
      }
    }
    await updateSessionStatus(tx, session, "PROCESSING", "Pago confirmado; generando pedido");
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  try {
    return await materializeOrderFromSession(scope, session.id);
  } catch (error) {
    await prisma.$transaction(async (tx) => {
      await tx.paymentReconciliation.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, issueType: "ORDER_CREATION_FAILED", status: "INCIDENT", expectedAmountCents: payment.amountCents, expectedCurrency: payment.currency, notes: error instanceof Error ? error.message.slice(0, 300) : "Fallo generando pedido" } });
      const current = await tx.checkoutSession.findUnique({ where: { id: session.id } });
      if (current && !current.orderId) await updateSessionStatus(tx, current, "NEEDS_RECONCILIATION", "Pago aprobado; pedido pendiente de recuperación");
    }).catch(() => undefined);
    throw error;
  }
}

export async function verifyCheckoutSession(scope: { tenantId: string; siteId: string }, token: string | undefined) {
  let session = await loadSessionByToken(scope, token);
  if (session.orderId) return sessionOrderView(scope, session);
  const candidates = [...session.payments].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const active = candidates.find((p) => ["PENDING", "PROCESSING", "AUTHORIZED", "UNCERTAIN", "PENDING_RECONCILIATION"].includes(p.status))
    ?? candidates.find((p) => p.status === "PAID");
  if (!active) return sessionOrderView(scope, session);
  if (active.status === "PAID") {
    try { await materializeOrderFromSession(scope, session.id); } catch { /* reconciliación pendiente */ }
    session = await loadSessionByToken(scope, token);
    return sessionOrderView(scope, session);
  }
  const config = await prisma.paymentProviderConfig.findFirst({ where: { id: active.providerConfigId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!config) {
    await markPaymentStatus(session, active, "PENDING_RECONCILIATION", "No se encontró la configuración del proveedor para verificar", "CONFIG_NOT_FOUND");
    return sessionOrderView(scope, await loadSessionByToken(scope, token));
  }
  const provider = getPaymentProvider(active.provider);
  if (!provider || !active.externalReference) {
    await markPaymentStatus(session, active, "PENDING_RECONCILIATION", "El pago no tiene referencia externa para verificar", "EXTERNAL_REFERENCE_MISSING");
    return sessionOrderView(scope, await loadSessionByToken(scope, token));
  }
  let result;
  try {
    result = await provider.queryTransaction(providerConfigContext(config), active.externalReference);
  } catch (error) {
    if (error instanceof PaymentProviderTimeoutError || error instanceof PaymentProviderConnectionError) {
      await prisma.paymentAttempt.updateMany({ where: { paymentId: active.id }, data: { status: "PROCESSING" } }).catch(() => undefined);
      await prisma.$transaction(async (tx) => { await updateSessionStatus(tx, session, "PROCESSING", "Verificación temporalmente no disponible; reintentar"); });
      return sessionOrderView(scope, await loadSessionByToken(scope, token));
    }
    throw error;
  }
  if (result.status === "PAID") {
    await confirmPaidPayment(scope, session, active, result);
    return sessionOrderView(scope, await loadSessionByToken(scope, token));
  }
  if (result.status === "FAILED" || result.status === "CANCELLED" || result.status === "EXPIRED") {
    const mapped = result.status === "EXPIRED" ? "EXPIRED" : "FAILED";
    await markPaymentStatus(session, active, mapped, "El proveedor informó que el pago no fue completado", mapped === "EXPIRED" ? "PAYMENT_EXPIRED" : "PAYMENT_REJECTED");
    await prisma.$transaction(async (tx) => {
      const current = await tx.checkoutSession.findUnique({ where: { id: session.id } });
      if (!current || current.orderId) return;
      await updateSessionStatus(tx, current, mapped === "EXPIRED" ? "EXPIRED" : "REJECTED", mapped === "EXPIRED" ? "Checkout expirado" : "Pago rechazado; el carrito se conserva");
    });
  } else if (result.status === "UNCERTAIN") {
    await markPaymentStatus(session, active, "PENDING_RECONCILIATION", "Resultado del proveedor incierto; requiere conciliación", "UNCERTAIN_RESULT");
    await prisma.$transaction(async (tx) => { const current = await tx.checkoutSession.findUnique({ where: { id: session.id } }); if (current && !current.orderId) await updateSessionStatus(tx, current, "NEEDS_RECONCILIATION", "Resultado incierto del proveedor"); });
  } else if (result.status === "PENDING" || result.status === "AUTHORIZED" || result.status === "PROCESSING") {
    await markPaymentStatus(session, active, "PROCESSING", "Pago pendiente de confirmación del proveedor");
    await prisma.$transaction(async (tx) => { const current = await tx.checkoutSession.findUnique({ where: { id: session.id } }); if (current && !current.orderId) await updateSessionStatus(tx, current, "PROCESSING", "Esperando confirmación del proveedor"); });
  }
  return sessionOrderView(scope, await loadSessionByToken(scope, token));
}

export async function retryCheckoutSession(scope: { tenantId: string; siteId: string }, token: string | undefined, clientIp?: string) {
  const session = await loadSessionByToken(scope, token);
  if (session.orderId) return sessionOrderView(scope, session);
  if (session.expiresAt.getTime() < Date.now()) throw new AppError(409, "CHECKOUT_SESSION_EXPIRED", "La sesión de pago expiró; vuelve al carrito para continuar");
  const config = await prisma.paymentProviderConfig.findFirst({ where: { id: session.providerConfigId ?? undefined, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!config) throw new AppError(404, "PAYMENT_CONFIG_NOT_FOUND", "No hay método de pago configurado para reintentar");
  const active = session.payments.find((p) => ["PENDING", "PROCESSING", "AUTHORIZED", "UNCERTAIN", "PENDING_RECONCILIATION", "PAID"].includes(p.status));
  if (active) {
    if (active.status === "PAID") {
      try { await materializeOrderFromSession(scope, session.id); } catch { /* reconciliación */ }
      return sessionOrderView(scope, await loadSessionByToken(scope, token));
    }
    if (["PENDING", "PROCESSING", "AUTHORIZED"].includes(active.status)) return sessionOrderView(scope, session);
    throw new AppError(409, "PAYMENT_NEEDS_RECONCILIATION", "El pago anterior requiere revisión; no se inició un nuevo cobro");
  }
  const attemptNumber = session.payments.length + 1;
  const buyer = parseBuyer(session.buyer);
  const billing = objectValue(session.billing);
  const withPayment = await createPaymentAttempt(scope, session, config, attemptNumber, buyer, billing, clientIp);
  return sessionOrderView(scope, withPayment);
}

export async function simulateSandboxCheckoutPayment(scope: { tenantId: string; siteId: string }, token: string | undefined, outcome: "approved" | "rejected" | "pending") {
  if (!env.PAYMENTS_SANDBOX_ENABLED) throw new AppError(403, "PAYMENTS_SANDBOX_DISABLED", "Sandbox no habilitado");
  const session = await loadSessionByToken(scope, token);
  if (session.orderId) return sessionOrderView(scope, session);
  if (session.provider !== "sandbox_local" || session.environment !== "SANDBOX") throw new AppError(400, "PAYMENT_NOT_SANDBOX", "La sesión no usa Sandbox local");
  const active = [...session.payments].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).find((p) => p.status === "PENDING" || p.status === "PROCESSING");
  if (!active) throw new AppError(409, "PAYMENT_NOT_READY", "No hay un pago Sandbox pendiente");
  if (outcome === "pending") return sessionOrderView(scope, session);
  if (outcome === "rejected") {
    await markPaymentStatus(session, active, "FAILED", "Pago Sandbox rechazado", "PAYMENT_REJECTED");
    await prisma.$transaction(async (tx) => { const current = await tx.checkoutSession.findUnique({ where: { id: session.id } }); if (current && !current.orderId) await updateSessionStatus(tx, current, "REJECTED", "Pago Sandbox rechazado; carrito conservado"); });
    return sessionOrderView(scope, await loadSessionByToken(scope, token));
  }
  await confirmPaidPayment(scope, session, active, { amountCents: active.amountCents, currency: active.currency, environment: active.environment });
  return sessionOrderView(scope, await loadSessionByToken(scope, token));
}

export async function reconcileApprovedCheckoutSessions(scope: { tenantId: string; siteId: string }) {
  const sessions = await prisma.checkoutSession.findMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId, orderId: null, status: { in: ["PROCESSING", "NEEDS_RECONCILIATION", "APPROVED"] }, payments: { some: { status: "PAID" } } },
    include: { payments: true }, take: 50, orderBy: { updatedAt: "asc" },
  });
  let recovered = 0;
  for (const session of sessions) {
    try { const order = await materializeOrderFromSession(scope, session.id); if (order) recovered += 1; } catch { /* queda para revisión */ }
  }
  return { checked: sessions.length, recovered };
}

export { publicOrder };






