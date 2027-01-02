import { Prisma, type Order, type PaymentEnvironment, type PaymentProviderConfig, type PaymentStatus } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
export type PaymentScope = { tenantId: string; siteId: string };
import { randomUUID } from "node:crypto";
import { assertProviderEnvironmentAllowed, getPaymentProvider, listImplementedProviders, PaymentProviderConnectionError, PaymentProviderTimeoutError, sandboxSignature, validateDatafastCredentials, type NormalizedProviderEvent, type PaymentProviderConfigContext } from "./payments.adapters.js";
import { decryptSecretJson, encryptSecretJson, maskCredentialFields, sanitizeForStorage } from "./payments.crypto.js";
import { canTransitionPayment, ORDER_PAYMENT_STATUS_MAP, PAYMENT_ACTIVE_STATUSES } from "./payments.state.js";

const paymentInclude = {
  order: { select: { id: true, orderNumber: true, status: true, paymentStatus: true, fulfillmentStatus: true, totalCents: true, currency: true, customerId: true, buyer: true, createdAt: true } },
  checkoutSession: { select: { id: true, status: true, buyer: true, customerId: true, totalCents: true, currency: true, orderId: true } },
  providerConfig: { select: { id: true, provider: true, displayName: true, environment: true, accountReference: true } },
  attempts: { orderBy: { attemptNumber: "asc" as const } },
  events: { orderBy: { createdAt: "desc" as const } },
  history: { orderBy: { createdAt: "desc" as const } },
  reconciliations: { orderBy: { createdAt: "desc" as const } },
} satisfies Prisma.PaymentInclude;
type PaymentRecord = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

function configContext(config: PaymentProviderConfig): PaymentProviderConfigContext {
  return { id: config.id, tenantId: config.tenantId, siteId: config.siteId, provider: config.provider, environment: config.environment, accountReference: config.accountReference, credentials: decryptSecretJson(config.credentialsCiphertext) };
}
function serializeConfig(c: PaymentProviderConfig) {
  const creds = decryptSecretJson(c.credentialsCiphertext);
  return { id: c.id, provider: c.provider, displayName: c.displayName, environment: c.environment, enabled: c.enabled, currencies: c.currencies, accountReference: c.accountReference, priority: c.priority, capabilities: c.capabilities, validatedAt: c.validatedAt?.toISOString() ?? null, lastConfiguredAt: c.lastConfiguredAt.toISOString(), updatedAt: c.updatedAt.toISOString(), credentials: maskCredentialFields(creds) };
}
function serializePayment(p: PaymentRecord) {
  return {
    id: p.id,
    orderId: p.orderId ?? null,
    orderNumber: p.order?.orderNumber ?? null,
    orderStatus: p.order?.status ?? null,
    orderPaymentStatus: p.order?.paymentStatus ?? null,
    orderFulfillmentStatus: p.order?.fulfillmentStatus ?? null,
    checkoutSessionId: p.checkoutSessionId ?? null,
    checkoutSessionStatus: p.checkoutSession?.status ?? null,
    buyer: p.order?.buyer ?? p.checkoutSession?.buyer ?? {},
    customerId: p.order?.customerId ?? p.checkoutSession?.customerId ?? null,
    provider: p.provider, providerConfigId: p.providerConfigId, environment: p.environment, status: p.status,
    amountCents: p.amountCents, confirmedAmountCents: p.confirmedAmountCents, currency: p.currency,
    externalReference: p.externalReference, idempotencyKey: p.idempotencyKey, failureCode: p.failureCode, failureMessage: p.failureMessage,
    metadata: sanitizeForStorage(p.metadata), createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
    attempts: p.attempts.map((a) => ({ id: a.id, attemptNumber: a.attemptNumber, status: a.status, externalReference: a.externalReference, errorCode: a.errorCode, errorMessage: a.errorMessage, startedAt: a.startedAt.toISOString(), finishedAt: a.finishedAt?.toISOString() ?? null })),
    events: p.events.map((e) => ({ id: e.id, type: e.type, normalizedStatus: e.normalizedStatus, externalEventId: e.externalEventId, result: e.result, processedAt: e.processedAt?.toISOString() ?? null, createdAt: e.createdAt.toISOString() })),
    history: p.history.map((h) => ({ id: h.id, fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, createdAt: h.createdAt.toISOString() })),
    reconciliations: p.reconciliations.map((r) => ({ id: r.id, status: r.status, issueType: r.issueType, expectedAmountCents: r.expectedAmountCents, confirmedAmountCents: r.confirmedAmountCents, expectedCurrency: r.expectedCurrency, confirmedCurrency: r.confirmedCurrency, notes: r.notes, resolvedAt: r.resolvedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() })),
  };
}

// Configuración de proveedores
export async function listPaymentProviders(scope: PaymentScope) {
  const configs = await prisma.paymentProviderConfig.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: [{ priority: "asc" }, { createdAt: "desc" }] });
  const providers = listImplementedProviders().map((p) => ({ id: p.id, displayName: p.displayName, capabilities: p.capabilities }));
  return { providers, configs: configs.map(serializeConfig), sandboxEnabled: env.PAYMENTS_SANDBOX_ENABLED };
}
export async function upsertPaymentConfig(scope: PaymentScope, actorId: string, input: { provider: string; displayName: string; environment: PaymentEnvironment; enabled: boolean; currencies: string[]; accountReference?: string | null; credentials?: Record<string, unknown>; priority: number }, existingId?: string) {
  const provider = getPaymentProvider(input.provider);
  if (!provider) throw new AppError(400, "PAYMENT_PROVIDER_UNAVAILABLE", "Proveedor de pago no implementado o no habilitado en este entorno");
  if (input.environment === "PRODUCTION") throw new AppError(403, "PAYMENTS_PRODUCTION_BLOCKED", "La configuración/operación de pagos en producción está bloqueada hasta autorización explícita");
  if (input.enabled) assertProviderEnvironmentAllowed(input.environment);
  const currencies = [...new Set(input.currencies.map((c) => c.toUpperCase()))];
  let existing: PaymentProviderConfig | null = null;
  if (existingId) {
    existing = await prisma.paymentProviderConfig.findFirst({ where: { id: existingId, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (!existing) throw new AppError(404, "PAYMENT_CONFIG_NOT_FOUND", "Configuración de pago no encontrada");
  } else {
    existing = await prisma.paymentProviderConfig.findUnique({ where: { siteId_provider_environment: { siteId: scope.siteId, provider: input.provider, environment: input.environment } } });
  }
  let ciphertext = existing?.credentialsCiphertext ?? null;
  let credentialFields: unknown = existing?.credentialFields ?? {};
  if (input.credentials && Object.keys(input.credentials).length > 0) {
    if (provider.id === "sandbox_local" && typeof input.credentials.webhookSecret !== "string") throw new AppError(400, "INVALID_CREDENTIALS", "Sandbox local requiere webhookSecret en credentials");
    if (provider.id === "datafast") {
      const missing = validateDatafastCredentials(input.credentials);
      if (missing.length > 0) throw new AppError(400, "INVALID_CREDENTIALS", `Datafast requiere credenciales válidas: ${missing.join(", ")}`);
    }
    ciphertext = encryptSecretJson(input.credentials);
    const masked = maskCredentialFields(input.credentials);
    credentialFields = { configured: masked.configured, fields: masked.fields };
  }
  const data = { tenantId: scope.tenantId, siteId: scope.siteId, provider: input.provider, displayName: input.displayName, environment: input.environment, enabled: input.enabled, currencies, accountReference: input.accountReference ?? null, priority: input.priority, capabilities: provider.capabilities as unknown as Prisma.InputJsonValue, credentialsCiphertext: ciphertext, credentialFields: credentialFields as Prisma.InputJsonValue, lastConfiguredAt: new Date() };
  const saved = await prisma.$transaction(async (tx) => {
    const row = existing ? await tx.paymentProviderConfig.update({ where: { id: existing.id }, data }) : await tx.paymentProviderConfig.create({ data });
    await tx.paymentConfigHistory.create({ data: { configId: row.id, tenantId: scope.tenantId, siteId: scope.siteId, action: existing ? "UPDATED" : "CREATED", changedById: actorId, changes: { provider: input.provider, displayName: input.displayName, environment: input.environment, enabled: input.enabled, currencies, accountReference: input.accountReference ?? null, priority: input.priority, credentialsUpdated: Boolean(input.credentials && Object.keys(input.credentials).length > 0), credentialFields: (credentialFields as { fields?: string[] }).fields ?? [] } as Prisma.InputJsonValue } });
    return row;
  });
  return serializeConfig(saved);
}
export async function testPaymentConfigConnection(scope: PaymentScope, actorId: string, id: string) {
  const config = await prisma.paymentProviderConfig.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!config) throw new AppError(404, "PAYMENT_CONFIG_NOT_FOUND", "Configuración no encontrada");
  if (config.environment === "PRODUCTION") throw new AppError(403, "PAYMENTS_PRODUCTION_BLOCKED", "Producción bloqueada");
  const provider = getPaymentProvider(config.provider);
  if (!provider) throw new AppError(400, "PAYMENT_PROVIDER_UNAVAILABLE", "Proveedor no disponible");
  const result = await provider.checkConnection(configContext(config));
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.paymentProviderConfig.update({ where: { id: config.id }, data: { validatedAt: result.ok ? new Date() : config.validatedAt } });
    await tx.paymentConfigHistory.create({ data: { configId: config.id, tenantId: scope.tenantId, siteId: scope.siteId, action: "CONNECTION_CHECK", changedById: actorId, changes: { ok: result.ok, message: result.message } as Prisma.InputJsonValue } });
    return row;
  });
  return { ...result, config: serializeConfig(updated) };
}
export async function getPaymentConfigHistory(scope: PaymentScope, id: string) {
  const config = await prisma.paymentProviderConfig.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!config) throw new AppError(404, "PAYMENT_CONFIG_NOT_FOUND", "Configuración no encontrada");
  const rows = await prisma.paymentConfigHistory.findMany({ where: { configId: config.id }, orderBy: { createdAt: "desc" }, take: 50 });
  return rows.map((r) => ({ id: r.id, action: r.action, changes: sanitizeForStorage(r.changes), createdAt: r.createdAt.toISOString() }));
}

function providerTimeout<T>(promise: Promise<T>, ms = 5000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new PaymentProviderTimeoutError("Tiempo de espera agotado")), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

async function createReconciliation(tx: Prisma.TransactionClient, scope: PaymentScope, paymentId: string, issueType: string, fields: Partial<{ expectedAmountCents: number; confirmedAmountCents: number; expectedCurrency: string; confirmedCurrency: string; notes: string; status: "PENDING" | "INCIDENT" | "RESOLVED" }> = {}) {
  return tx.paymentReconciliation.create({ data: { paymentId, tenantId: scope.tenantId, siteId: scope.siteId, issueType, status: fields.status ?? "PENDING", expectedAmountCents: fields.expectedAmountCents ?? null, confirmedAmountCents: fields.confirmedAmountCents ?? null, expectedCurrency: fields.expectedCurrency ?? null, confirmedCurrency: fields.confirmedCurrency ?? null, notes: fields.notes ?? null } });
}

export async function createPaymentForOrder(scope: PaymentScope, order: Order, input: { providerConfigId?: string; idempotencyKey: string; metadata?: Record<string, unknown> }) {
  if (order.tenantId !== scope.tenantId || order.siteId !== scope.siteId) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  if (order.status === "CANCELLED" || order.status === "COMPLETED") throw new AppError(409, "ORDER_NOT_PAYABLE", "El pedido no puede recibir pagos en su estado actual");
  if (order.paymentStatus === "PAID") throw new AppError(409, "ORDER_ALREADY_PAID", "El pedido ya está pagado");
  if (order.status !== "PENDING_PAYMENT") throw new AppError(409, "ORDER_NOT_PAYABLE", "El pedido no está pendiente de pago");
  const byKey = await prisma.payment.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey: input.idempotencyKey } }, include: paymentInclude });
  if (byKey) return { payment: serializePayment(byKey), reused: true };
  const config = input.providerConfigId
    ? await prisma.paymentProviderConfig.findFirst({ where: { id: input.providerConfigId, tenantId: scope.tenantId, siteId: scope.siteId } })
    : await prisma.paymentProviderConfig.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, environment: "SANDBOX", enabled: true }, orderBy: { priority: "asc" } });
  if (!config) throw new AppError(404, "PAYMENT_CONFIG_NOT_FOUND", "No hay método de pago configurado y habilitado para el sitio");
  if (!config.enabled) throw new AppError(409, "PAYMENT_CONFIG_DISABLED", "El método de pago está deshabilitado");
  assertProviderEnvironmentAllowed(config.environment);
  if (!config.currencies.map((c) => c.toUpperCase()).includes(order.currency.toUpperCase())) throw new AppError(400, "CURRENCY_NOT_SUPPORTED", "El método de pago no admite la moneda del pedido");
  const provider = getPaymentProvider(config.provider);
  if (!provider) throw new AppError(400, "PAYMENT_PROVIDER_UNAVAILABLE", "Proveedor no disponible");
  const activePayment = await prisma.payment.findFirst({ where: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, providerConfigId: config.id, environment: config.environment, status: { in: PAYMENT_ACTIVE_STATUSES } }, include: paymentInclude });
  if (activePayment) return { payment: serializePayment(activePayment), reused: true };

  let payment: PaymentRecord;
  try {
    payment = await prisma.$transaction(async (tx) => {
      const fresh = await tx.order.findFirst({ where: { id: order.id, tenantId: scope.tenantId, siteId: scope.siteId } });
      if (!fresh || fresh.status !== "PENDING_PAYMENT" || fresh.paymentStatus === "PAID") throw new AppError(409, "ORDER_NOT_PAYABLE", "El pedido ya no puede recibir pagos");
      const existingActive = await tx.payment.findFirst({ where: { orderId: order.id, providerConfigId: config.id, environment: config.environment, status: { in: PAYMENT_ACTIVE_STATUSES } }, include: paymentInclude });
      if (existingActive) return existingActive;
      const created = await tx.payment.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, orderId: order.id, providerConfigId: config.id, provider: config.provider, environment: config.environment, status: "PENDING", amountCents: order.totalCents, currency: order.currency, idempotencyKey: input.idempotencyKey, metadata: { ...(input.metadata ?? {}), sandbox: config.environment === "SANDBOX" } as Prisma.InputJsonValue, attempts: { create: { tenantId: scope.tenantId, siteId: scope.siteId, attemptNumber: 1, status: "PENDING" } } } });
      await tx.paymentStatusHistory.create({ data: { paymentId: created.id, tenantId: scope.tenantId, siteId: scope.siteId, toStatus: "PENDING", note: "Intento de pago creado; importe tomado del snapshot del pedido" } });
      return tx.payment.findUniqueOrThrow({ where: { id: created.id }, include: paymentInclude });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (typeof e === "object" && e && "code" in e && String((e as { code?: string }).code) === "P2002") {
      const dup = await prisma.payment.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey: input.idempotencyKey } }, include: paymentInclude });
      if (dup) return { payment: serializePayment(dup), reused: true };
    }
    throw e;
  }
  // Llamada externa fuera de la transacción de base de datos
  const attempt = payment.attempts[0]!;
  try {
    const result = await providerTimeout(provider.createSession({ config: configContext(config), order: { orderId: order.id, orderNumber: order.orderNumber, amountCents: order.totalCents, currency: order.currency, buyerEmail: (order.buyer as { email?: string }).email ?? "" }, paymentId: payment.id, idempotencyKey: input.idempotencyKey, metadata: input.metadata ?? {} }));
    const updated = await prisma.$transaction(async (tx) => {
      await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: result.status === "FAILED" ? "FAILED" : result.status === "AUTHORIZED" ? "REQUIRES_ACTION" : "PROCESSING", externalReference: result.externalReference, responsePayload: sanitizeForStorage({ status: result.status, externalReference: result.externalReference, requiresAction: result.requiresAction, message: result.message }) as Prisma.InputJsonValue, finishedAt: new Date() } });
      return tx.payment.update({ where: { id: payment.id }, data: { status: result.status, externalReference: result.externalReference, failureCode: result.status === "FAILED" ? "PROVIDER_REJECTED" : null, failureMessage: result.status === "FAILED" ? result.message ?? null : null }, include: paymentInclude });
    });
    if (result.status !== "PENDING") await prisma.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: "PENDING", toStatus: result.status, note: `Respuesta inicial del proveedor ${config.provider} (${config.environment})` } });
    return { payment: serializePayment(updated), reused: false };
  } catch (error) {
    const isTimeout = error instanceof PaymentProviderTimeoutError;
    const isConnection = error instanceof PaymentProviderConnectionError;
    const status: PaymentStatus = "UNCERTAIN"; const uncertainRef = isTimeout && error instanceof PaymentProviderTimeoutError ? error.externalReference ?? null : (typeof (error as { externalReference?: unknown }).externalReference === "string" ? (error as { externalReference: string }).externalReference : null);
    const updated = await prisma.$transaction(async (tx) => {
      await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: "UNCERTAIN", externalReference: uncertainRef, errorCode: isTimeout ? "PROVIDER_TIMEOUT" : isConnection ? "PROVIDER_CONNECTION_ERROR" : "PROVIDER_UNCERTAIN", errorMessage: error instanceof Error ? error.message.slice(0, 300) : "Resultado incierto", finishedAt: new Date(), responsePayload: { uncertain: true } as Prisma.InputJsonValue } });
      const p = await tx.payment.update({ where: { id: payment.id }, data: { status, externalReference: uncertainRef, failureCode: isTimeout ? "PROVIDER_TIMEOUT" : isConnection ? "PROVIDER_CONNECTION_ERROR" : "PROVIDER_UNCERTAIN", failureMessage: "Resultado incierto; requiere conciliación antes de reintentar" }, include: paymentInclude });
      await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: "PENDING", toStatus: status, note: "Resultado incierto del proveedor; no se asume fallo" } });
      await createReconciliation(tx, scope, payment.id, isTimeout ? "PROVIDER_TIMEOUT" : isConnection ? "PROVIDER_CONNECTION_ERROR" : "PROVIDER_UNCERTAIN", { expectedAmountCents: order.totalCents, expectedCurrency: order.currency, notes: "Pendiente de consulta/reconciliación con el proveedor" });
      return p;
    });
    return { payment: serializePayment(updated), reused: false };
  }
}

interface ApplyEventParams {
  scope: PaymentScope;
  provider: string;
  environment: PaymentEnvironment;
  event: NormalizedProviderEvent;
  webhookEventId?: string;
}
async function applyNormalizedPaymentEvent(tx: Prisma.TransactionClient, params: ApplyEventParams): Promise<{ result: string; paymentId: string | null; orderId: string | null }> {
  const { scope, provider, environment, event } = params;
  const existingEvent = await tx.paymentEvent.findUnique({ where: { siteId_provider_environment_externalEventId: { siteId: scope.siteId, provider, environment, externalEventId: event.externalEventId } } });
  if (existingEvent) return { result: "DUPLICATE_EVENT", paymentId: existingEvent.paymentId, orderId: existingEvent.orderId };
  const payment = await tx.payment.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, provider, environment, externalReference: event.externalReference }, include: paymentInclude });
  if (!payment) return { result: "UNMATCHED_PAYMENT", paymentId: null, orderId: null };
  const order = payment.order as Order | null;
  if (!order) return { result: "PAYMENT_WITHOUT_ORDER", paymentId: payment.id, orderId: null };
  const baseEventData = { paymentId: payment.id, orderId: payment.orderId, tenantId: scope.tenantId, siteId: scope.siteId, provider, environment, externalEventId: event.externalEventId, type: event.type, normalizedStatus: event.status, payload: sanitizeForStorage({ type: event.type, status: event.status, amountCents: event.amountCents, currency: event.currency, environment: event.environment, occurredAt: event.occurredAt }) as Prisma.InputJsonValue };
  // Validación de entorno, importe y moneda antes de confirmar
  const mismatch: { issueType: string; notes: string } | null = event.environment && event.environment !== payment.environment ? { issueType: "ENVIRONMENT_MISMATCH", notes: `Evento ${event.environment} para pago ${payment.environment}` }
    : event.currency && event.currency.toUpperCase() !== payment.currency.toUpperCase() ? { issueType: "CURRENCY_MISMATCH", notes: `Esperado ${payment.currency}, recibido ${event.currency}` }
      : event.amountCents != null && event.amountCents !== payment.amountCents ? { issueType: "AMOUNT_MISMATCH", notes: `Esperado ${payment.amountCents}, recibido ${event.amountCents}` }
        : null;
  if (mismatch) {
    await tx.paymentEvent.create({ data: { ...baseEventData, result: `INCIDENT:${mismatch.issueType}` } });
    await createReconciliation(tx, scope, payment.id, mismatch.issueType, { status: "INCIDENT", expectedAmountCents: payment.amountCents, confirmedAmountCents: event.amountCents ?? undefined, expectedCurrency: payment.currency, confirmedCurrency: event.currency ?? undefined, notes: mismatch.notes });
    if (canTransitionPayment(payment.status, "PENDING_RECONCILIATION")) {
      await tx.payment.update({ where: { id: payment.id }, data: { status: "PENDING_RECONCILIATION", failureCode: mismatch.issueType, failureMessage: mismatch.notes } });
      await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: payment.status, toStatus: "PENDING_RECONCILIATION", note: mismatch.notes } });
      await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "PENDING_RECONCILIATION" } });
    }
    return { result: `INCIDENT:${mismatch.issueType}`, paymentId: payment.id, orderId: payment.orderId };
  }
  // Protección contra regresiones/eventos tardíos
  const regression = payment.status === "PAID" && event.status !== "PAID" && event.status !== "PARTIALLY_REFUNDED" && event.status !== "REFUNDED";
  if (regression || !canTransitionPayment(payment.status, event.status)) {
    await tx.paymentEvent.create({ data: { ...baseEventData, result: "IGNORED_OUT_OF_ORDER" } });
    return { result: "IGNORED_OUT_OF_ORDER", paymentId: payment.id, orderId: payment.orderId };
  }
  if (payment.status === "PAID" && event.status === "PAID") {
    await tx.paymentEvent.create({ data: { ...baseEventData, result: "IGNORED_ALREADY_PAID" } });
    return { result: "IGNORED_ALREADY_PAID", paymentId: payment.id, orderId: payment.orderId };
  }
  const newStatus = event.status;
  const confirmedAmountCents = newStatus === "PAID" ? (event.amountCents ?? payment.amountCents) : payment.confirmedAmountCents;
  await tx.payment.update({ where: { id: payment.id }, data: { status: newStatus, confirmedAmountCents, failureCode: ["FAILED", "CANCELLED", "EXPIRED"].includes(newStatus) ? event.type : null, failureMessage: ["FAILED", "CANCELLED", "EXPIRED"].includes(newStatus) ? `Evento ${event.type}` : null } });
  await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: payment.status, toStatus: newStatus, note: `Evento ${event.type} (${provider}/${environment})` } });
  const latestAttempt = await tx.paymentAttempt.findFirst({ where: { paymentId: payment.id }, orderBy: { attemptNumber: "desc" } });
  if (latestAttempt) await tx.paymentAttempt.update({ where: { id: latestAttempt.id }, data: { status: newStatus === "PAID" ? "SUCCEEDED" : newStatus === "FAILED" ? "FAILED" : newStatus === "CANCELLED" ? "CANCELLED" : newStatus === "EXPIRED" ? "EXPIRED" : newStatus === "AUTHORIZED" ? "REQUIRES_ACTION" : newStatus === "UNCERTAIN" ? "UNCERTAIN" : "PROCESSING", finishedAt: new Date() } });
  const mappedOrderPaymentStatus = ORDER_PAYMENT_STATUS_MAP[newStatus];
  if (newStatus === "PAID") {
    if (order.status === "CANCELLED") {
      await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "PAID" } });
      await createReconciliation(tx, scope, payment.id, "LATE_PAYMENT_CANCELLED_ORDER", { status: "INCIDENT", expectedAmountCents: order.totalCents, confirmedAmountCents: confirmedAmountCents ?? order.totalCents, expectedCurrency: order.currency, confirmedCurrency: event.currency ?? order.currency, notes: "Pago válido recibido para pedido cancelado; no se activa entrega" });
      await tx.orderEvent.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "PAYMENT_LATE_CANCELLED_ORDER", payload: { paymentId: payment.id, amountCents: confirmedAmountCents, currency: payment.currency, environment } as Prisma.InputJsonValue } });
      await tx.outboxEvent.upsert({ where: { dedupeKey: `payment-late-cancelled:${payment.id}` }, update: {}, create: { tenantId: scope.tenantId, siteId: scope.siteId, aggregateType: "Payment", aggregateId: payment.id, type: "PAYMENT_LATE_ON_CANCELLED_ORDER", dedupeKey: `payment-late-cancelled:${payment.id}`, payload: { orderId: order.id, paymentId: payment.id, requiresManualReview: true } as Prisma.InputJsonValue } });
      await tx.paymentEvent.create({ data: { ...baseEventData, result: "CONFIRMED_WITH_INCIDENT_CANCELLED_ORDER" } });
      return { result: "CONFIRMED_WITH_INCIDENT_CANCELLED_ORDER", paymentId: payment.id, orderId: payment.orderId };
    }
    const nextOrderStatus = order.status === "PENDING_PAYMENT" ? "CONFIRMED" : order.status;
    await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "PAID", status: nextOrderStatus } });
    await tx.orderStatusHistory.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: order.status, toStatus: nextOrderStatus, paymentFrom: order.paymentStatus, paymentTo: "PAID", note: `Pago confirmado vía ${provider} (${environment})` } });
    await tx.orderEvent.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "PAYMENT_CONFIRMED", payload: { paymentId: payment.id, amountCents: confirmedAmountCents, currency: payment.currency, environment } as Prisma.InputJsonValue } });
    const digitalItems = await tx.orderItem.findMany({ where: { orderId: order.id, productType: "DIGITAL" } });
    const payload = { orderId: order.id, orderNumber: order.orderNumber, paymentId: payment.id, customerId: order.customerId, environment, confirmedAt: new Date().toISOString(), amountCents: confirmedAmountCents, currency: payment.currency, digitalItems: digitalItems.map((i) => ({ orderItemId: i.id, productId: i.productId, productName: i.productName, digitalAssetId: i.digitalAssetId, digitalAssetVersion: i.digitalAssetVersion, quantity: i.quantity })) };
    await tx.outboxEvent.upsert({ where: { dedupeKey: `payment-confirmed:${payment.id}` }, update: {}, create: { tenantId: scope.tenantId, siteId: scope.siteId, aggregateType: "Payment", aggregateId: payment.id, type: "PAYMENT_CONFIRMED", dedupeKey: `payment-confirmed:${payment.id}`, payload: payload as Prisma.InputJsonValue } });
  } else {
    const prevPaymentStatus = order.paymentStatus;
    await tx.order.update({ where: { id: order.id }, data: { paymentStatus: mappedOrderPaymentStatus } });
    if (prevPaymentStatus !== mappedOrderPaymentStatus) await tx.orderStatusHistory.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, paymentFrom: prevPaymentStatus, paymentTo: mappedOrderPaymentStatus, note: `Cambio financiero por evento ${event.type}` } });
    if (newStatus === "UNCERTAIN" || newStatus === "PENDING_RECONCILIATION") await createReconciliation(tx, scope, payment.id, newStatus === "UNCERTAIN" ? "UNCERTAIN_RESULT" : "PENDING_RECONCILIATION", { expectedAmountCents: payment.amountCents, expectedCurrency: payment.currency, notes: "Pendiente de conciliación" });
  }
  await tx.paymentEvent.create({ data: { ...baseEventData, result: "APPLIED" } });
  return { result: "APPLIED", paymentId: payment.id, orderId: payment.orderId };
}

export async function processPaymentWebhook(providerId: string, configId: string, rawBody: string, headers: Record<string, string | string[] | undefined>) {
  const provider = getPaymentProvider(providerId);
  if (!provider) throw new AppError(404, "WEBHOOK_NOT_FOUND", "Webhook no encontrado");
  const config = await prisma.paymentProviderConfig.findUnique({ where: { id: configId } });
  if (!config || config.provider !== providerId) throw new AppError(404, "WEBHOOK_NOT_FOUND", "Webhook no encontrado");
  const req = { rawBody, headers };
  const sha256 = await import("node:crypto").then((c) => c.createHash("sha256").update(rawBody).digest("hex"));
  const verification = provider.verifyWebhook(req, configContext(config));
  const safeHeaders = { "content-type": headers["content-type"] ?? null, "user-agent": headers["user-agent"] ?? null };
  if (!verification.valid) {
    await prisma.paymentWebhookEvent.create({ data: { provider: providerId, environment: config.environment, providerConfigId: config.id, tenantId: config.tenantId, siteId: config.siteId, rawBodySha256: sha256, signatureValid: false, status: "REJECTED", error: verification.reason ?? "invalid_signature", headersSanitized: safeHeaders as Prisma.InputJsonValue } });
    throw new AppError(401, "WEBHOOK_INVALID_SIGNATURE", "Firma de webhook inválida");
  }
  const event = provider.normalizeEvent(req, configContext(config));
  if (!event) {
    await prisma.paymentWebhookEvent.create({ data: { provider: providerId, environment: config.environment, providerConfigId: config.id, tenantId: config.tenantId, siteId: config.siteId, rawBodySha256: sha256, signatureValid: true, status: "FAILED", error: "INVALID_EVENT_PAYLOAD", headersSanitized: safeHeaders as Prisma.InputJsonValue } });
    throw new AppError(400, "WEBHOOK_INVALID_PAYLOAD", "Evento de webhook inválido");
  }
  const scope = { tenantId: config.tenantId, siteId: config.siteId };
  try {
    const result = await prisma.$transaction(async (tx) => {
      const webhook = await tx.paymentWebhookEvent.create({ data: { provider: providerId, environment: config.environment, providerConfigId: config.id, tenantId: config.tenantId, siteId: config.siteId, externalEventId: event.externalEventId, rawBodySha256: sha256, signatureValid: true, status: "RECEIVED", headersSanitized: safeHeaders as Prisma.InputJsonValue, payloadSanitized: sanitizeForStorage({ type: event.type, status: event.status, amountCents: event.amountCents, currency: event.currency, environment: event.environment }) as Prisma.InputJsonValue } });
      const applied = await applyNormalizedPaymentEvent(tx, { scope, provider: providerId, environment: config.environment, event });
      const status = applied.result === "DUPLICATE_EVENT" ? "DUPLICATE" : applied.result.startsWith("INCIDENT") ? "FAILED" : "PROCESSED";
      await tx.paymentWebhookEvent.update({ where: { id: webhook.id }, data: { status, processedAt: new Date(), error: applied.result === "UNMATCHED_PAYMENT" ? "PAYMENT_NOT_FOUND" : null } });
      return applied;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { received: true, result: result.result, paymentId: result.paymentId };
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && String((error as { code?: string }).code) === "P2002") return { received: true, result: "DUPLICATE_EVENT", paymentId: null };
    throw error;
  }
}

export async function reconcilePayment(scope: PaymentScope, actorId: string, paymentId: string) {
  const payment = await prisma.payment.findFirst({ where: { id: paymentId, tenantId: scope.tenantId, siteId: scope.siteId }, include: paymentInclude });
  if (!payment) throw new AppError(404, "PAYMENT_NOT_FOUND", "Pago no encontrado");
  const config = await prisma.paymentProviderConfig.findFirst({ where: { id: payment.providerConfigId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!config) throw new AppError(404, "PAYMENT_CONFIG_NOT_FOUND", "Configuración no encontrada");
  assertProviderEnvironmentAllowed(payment.environment);
  const provider = getPaymentProvider(payment.provider);
  if (!provider) throw new AppError(400, "PAYMENT_PROVIDER_UNAVAILABLE", "Proveedor no disponible");
  if (!payment.externalReference) throw new AppError(409, "PAYMENT_NOT_RECONCILABLE", "El pago no tiene referencia externa para consultar");
  let queryResult;
  try { queryResult = await providerTimeout(provider.queryTransaction(configContext(config), payment.externalReference)); }
  catch (error) {
    await prisma.$transaction(async (tx) => {
      await createReconciliation(tx, scope, payment.id, error instanceof PaymentProviderTimeoutError ? "RECONCILE_TIMEOUT" : "RECONCILE_CONNECTION_ERROR", { notes: error instanceof Error ? error.message : "Error de consulta" });
      await tx.paymentConfigHistory.create({ data: { configId: config.id, tenantId: scope.tenantId, siteId: scope.siteId, action: "RECONCILE_QUERY_FAILED", changedById: actorId, changes: { paymentId: payment.id } as Prisma.InputJsonValue } });
    });
    return { reconciled: false, payment: serializePayment(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id }, include: paymentInclude })) };
  }
  const event: NormalizedProviderEvent = { externalEventId: `recon:${payment.id}:${queryResult.status}:${Date.now()}`, type: "reconciliation.query", status: queryResult.status, externalReference: payment.externalReference, amountCents: queryResult.amountCents ?? null, currency: queryResult.currency ?? null, environment: queryResult.environment ?? payment.environment };
  const result = await prisma.$transaction(async (tx) => {
    const applied = await applyNormalizedPaymentEvent(tx, { scope, provider: payment.provider, environment: payment.environment, event });
    await tx.paymentReconciliation.updateMany({ where: { paymentId: payment.id, status: "PENDING" }, data: { status: applied.result === "APPLIED" ? "RESOLVED" : "PENDING", resolvedAt: applied.result === "APPLIED" ? new Date() : null, notes: `Consulta de conciliación: ${applied.result}` } });
    await tx.paymentConfigHistory.create({ data: { configId: config.id, tenantId: scope.tenantId, siteId: scope.siteId, action: "RECONCILE_QUERY", changedById: actorId, changes: { paymentId: payment.id, result: applied.result, status: queryResult.status } as Prisma.InputJsonValue } });
    return applied;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  const updated = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id }, include: paymentInclude });
  return { reconciled: result.result === "APPLIED", result: result.result, payment: serializePayment(updated) };
}

export async function listAdminPayments(scope: PaymentScope, q: { search?: string; status?: string; environment?: "SANDBOX" | "PRODUCTION"; provider?: string; orderNumber?: string; sort: string; page: number; pageSize: number }) {
  const where: Prisma.PaymentWhereInput = { tenantId: scope.tenantId, siteId: scope.siteId };
  if (q.status) where.status = q.status as PaymentStatus;
  if (q.environment) where.environment = q.environment;
  if (q.provider) where.provider = q.provider;
  if (q.orderNumber) where.order = { orderNumber: { contains: q.orderNumber, mode: "insensitive" } };
  if (q.search) where.OR = [{ id: { contains: q.search, mode: "insensitive" } }, { externalReference: { contains: q.search, mode: "insensitive" } }, { order: { orderNumber: { contains: q.search, mode: "insensitive" } } }, { order: { buyer: { path: ["email"], string_contains: q.search, mode: "insensitive" } } }];
  const orderBy: Prisma.PaymentOrderByWithRelationInput[] = q.sort === "amount_desc" ? [{ amountCents: "desc" }] : q.sort === "amount_asc" ? [{ amountCents: "asc" }] : [{ createdAt: "desc" }];
  const [data, total] = await Promise.all([prisma.payment.findMany({ where, include: paymentInclude, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), prisma.payment.count({ where })]);
  const rows = await prisma.payment.groupBy({ by: ["environment", "status", "currency"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _sum: { amountCents: true, confirmedAmountCents: true }, _count: { _all: true } });
  const aggregate = (env: "SANDBOX" | "PRODUCTION") => {
    const byCurrency: Record<string, { pendingCents: number; authorizedCents: number; capturedCents: number; refundedCents: number; reconciliationCents: number }> = {};
    for (const row of rows.filter((r) => r.environment === env)) {
      const bucket = byCurrency[row.currency] ?? { pendingCents: 0, authorizedCents: 0, capturedCents: 0, refundedCents: 0, reconciliationCents: 0 };
      if (["PENDING", "PROCESSING"].includes(row.status)) bucket.pendingCents += row._sum.amountCents ?? 0;
      if (row.status === "AUTHORIZED") bucket.authorizedCents += row._sum.amountCents ?? 0;
      if (row.status === "PAID") bucket.capturedCents += row._sum.confirmedAmountCents ?? row._sum.amountCents ?? 0;
      if (["PARTIALLY_REFUNDED", "REFUNDED"].includes(row.status)) bucket.refundedCents += row._sum.amountCents ?? 0;
      if (["UNCERTAIN", "PENDING_RECONCILIATION"].includes(row.status)) bucket.reconciliationCents += row._sum.amountCents ?? 0;
      byCurrency[row.currency] = bucket;
    }
    return byCurrency;
  };
  return { data: data.map(serializePayment), total, page: q.page, pageSize: q.pageSize, indicators: { sandbox: aggregate("SANDBOX"), production: aggregate("PRODUCTION") } };
}
export async function getAdminPayment(scope: PaymentScope, id: string) {
  const payment = await prisma.payment.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId }, include: paymentInclude });
  if (!payment) throw new AppError(404, "PAYMENT_NOT_FOUND", "Pago no encontrado");
  const customerId = payment.order?.customerId ?? payment.checkoutSession?.customerId ?? null;
  const customer = customerId ? await prisma.customer.findFirst({ where: { id: customerId, tenantId: scope.tenantId, siteId: scope.siteId }, select: { id: true, email: true, firstName: true, lastName: true, phone: true } }) : null;
  const outbox = await prisma.outboxEvent.findMany({ where: { aggregateType: "Payment", aggregateId: payment.id, tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { createdAt: "desc" } });
  return { ...serializePayment(payment), buyer: sanitizeForStorage(payment.order?.buyer ?? payment.checkoutSession?.buyer ?? {}), customer, outboxEvents: outbox.map((e) => ({ id: e.id, type: e.type, status: e.status, dedupeKey: e.dedupeKey, createdAt: e.createdAt.toISOString() })) };
}
export async function listReconciliation(scope: PaymentScope) {
  const payments = await prisma.payment.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, OR: [{ status: { in: ["UNCERTAIN", "PENDING_RECONCILIATION"] } }, { reconciliations: { some: { status: { in: ["PENDING", "INCIDENT"] } } } }] }, include: paymentInclude, orderBy: { createdAt: "desc" }, take: 100 });
  const webhooks = await prisma.paymentWebhookEvent.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: { in: ["FAILED", "REJECTED", "RECEIVED"] } }, orderBy: { receivedAt: "desc" }, take: 50 });
  const reconciliations = await prisma.paymentReconciliation.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { createdAt: "desc" }, take: 100, include: { payment: { select: { order: { select: { orderNumber: true } } } } } });
  return { payments: payments.map(serializePayment), reconciliations: reconciliations.map((r) => ({ id: r.id, paymentId: r.paymentId, orderNumber: r.payment.order?.orderNumber ?? null, status: r.status, issueType: r.issueType, expectedAmountCents: r.expectedAmountCents, confirmedAmountCents: r.confirmedAmountCents, expectedCurrency: r.expectedCurrency, confirmedCurrency: r.confirmedCurrency, notes: r.notes, createdAt: r.createdAt.toISOString(), resolvedAt: r.resolvedAt?.toISOString() ?? null })), failedWebhooks: webhooks.map((w) => ({ id: w.id, provider: w.provider, environment: w.environment, externalEventId: w.externalEventId, status: w.status, error: w.error, receivedAt: w.receivedAt.toISOString() })) };
}
export async function listAvailablePaymentMethods(scope: PaymentScope) {
  const configs = await prisma.paymentProviderConfig.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, environment: "SANDBOX", enabled: true }, orderBy: { priority: "asc" } });
  return configs.map(serializeConfig).map((c) => ({ id: c.id, provider: c.provider, displayName: c.displayName, environment: c.environment, currencies: c.currencies, capabilities: c.capabilities, sandbox: c.environment === "SANDBOX" }));
}

/**
 * Simulador local de webhook Sandbox para validación funcional.
 * No marca el pago manualmente: construye un evento firmado con el secreto
 * cifrado del Sandbox local y lo procesa con el mismo flujo de webhook que
 * usaría el proveedor. Solo aplica a pagos Sandbox del adaptador sandbox_local.
 */
export async function simulateSandboxPayment(
  scope: PaymentScope,
  order: Order,
  paymentId: string,
  outcome: "approved" | "failed" | "cancelled" | "expired"
) {
  if (order.tenantId !== scope.tenantId || order.siteId !== scope.siteId) throw new AppError(404, "PAYMENT_NOT_FOUND", "Pago no encontrado");
  const payment = await prisma.payment.findFirst({ where: { id: paymentId, orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!payment) throw new AppError(404, "PAYMENT_NOT_FOUND", "Pago no encontrado");
  if (payment.provider !== "sandbox_local" || payment.environment !== "SANDBOX") {
    throw new AppError(409, "SANDBOX_SIMULATION_NOT_ALLOWED", "La simulación local solo aplica a pagos Sandbox del adaptador sandbox_local");
  }
  const config = await prisma.paymentProviderConfig.findFirst({ where: { id: payment.providerConfigId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!config || config.provider !== "sandbox_local" || config.environment !== "SANDBOX") throw new AppError(404, "PAYMENT_CONFIG_NOT_FOUND", "Configuración Sandbox no encontrada");
  if (!payment.externalReference) throw new AppError(409, "PAYMENT_NOT_READY", "El pago aún no tiene referencia Sandbox; intenta nuevamente o concilia el pago");
  const credentials = decryptSecretJson(config.credentialsCiphertext);
  const secret = typeof credentials.webhookSecret === "string" ? credentials.webhookSecret : "";
  if (secret.length < 8) throw new AppError(409, "SANDBOX_NOT_CONFIGURED", "Sandbox local no tiene webhookSecret configurado");
  const status = outcome === "approved" ? "approved" : outcome;
  const eventId = `sbx_sim_${randomUUID()}`;
  const rawBody = JSON.stringify({
    id: eventId,
    type: `payment.${status}`,
    createdAt: new Date().toISOString(),
    data: {
      reference: payment.externalReference,
      status,
      amountCents: order.totalCents,
      currency: order.currency,
      environment: "SANDBOX",
    },
  });
  const timestamp = String(Date.now());
  const signature = sandboxSignature(secret, timestamp, rawBody);
  return processPaymentWebhook("sandbox_local", config.id, rawBody, {
    "content-type": "application/json",
    "user-agent": "unyx-sandbox-simulator",
    "x-sandbox-timestamp": timestamp,
    "x-sandbox-signature": signature,
  });
}



