import { createHmac, timingSafeEqual } from "node:crypto";
import type { PaymentEnvironment, PaymentStatus } from "@prisma/client";
import { env } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";

export interface PaymentProviderCapabilities {
  createSession: boolean;
  queryStatus: boolean;
  verifyWebhook: boolean;
  cancelSession: boolean;
  refunds: boolean;
  hostedRedirect: boolean;
}
export interface PaymentProviderConfigContext {
  id: string;
  tenantId: string;
  siteId: string;
  provider: string;
  environment: PaymentEnvironment;
  accountReference: string | null;
  credentials: Record<string, unknown>;
}
export interface PaymentOrderContext {
  orderId: string;
  orderNumber: string;
  amountCents: number;
  currency: string;
  buyerEmail: string;
}
export interface CreatePaymentSessionContext {
  config: PaymentProviderConfigContext;
  order: PaymentOrderContext;
  paymentId: string;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
}
export interface CreatePaymentSessionResult {
  status: PaymentStatus;
  externalReference: string;
  requiresAction?: boolean;
  redirectUrl?: string | null;
  message?: string;
}
export interface QueryTransactionResult {
  status: PaymentStatus;
  externalReference: string;
  amountCents?: number | null;
  currency?: string | null;
  environment?: PaymentEnvironment | null;
}
export interface PaymentWebhookRequest {
  rawBody: string;
  headers: Record<string, string | string[] | undefined>;
}
export interface NormalizedProviderEvent {
  externalEventId: string;
  type: string;
  status: PaymentStatus;
  externalReference: string;
  amountCents: number | null;
  currency: string | null;
  environment: PaymentEnvironment | null;
  occurredAt?: string;
  rawStatus?: string;
}
export interface PaymentProvider {
  id: string;
  displayName: string;
  capabilities: PaymentProviderCapabilities;
  createSession(ctx: CreatePaymentSessionContext): Promise<CreatePaymentSessionResult>;
  queryTransaction(ctx: PaymentProviderConfigContext, externalReference: string): Promise<QueryTransactionResult>;
  verifyWebhook(req: PaymentWebhookRequest, config: PaymentProviderConfigContext): { valid: boolean; reason?: string };
  normalizeEvent(req: PaymentWebhookRequest, config: PaymentProviderConfigContext): NormalizedProviderEvent | null;
  cancelSession?(ctx: PaymentProviderConfigContext, externalReference: string): Promise<{ cancelled: boolean }>;
  refund?(ctx: PaymentProviderConfigContext, externalReference: string, amountCents: number): Promise<{ ok: boolean }>;
  checkConnection(ctx: PaymentProviderConfigContext): Promise<{ ok: boolean; message: string }>;
}

export class PaymentProviderTimeoutError extends Error { externalReference?: string; constructor(message: string, externalReference?: string) { super(message); this.externalReference = externalReference; } }
export class PaymentProviderConnectionError extends Error {}

const SANDBOX_STATUS_MAP: Record<string, PaymentStatus> = {
  pending: "PENDING", processing: "PROCESSING", authorized: "AUTHORIZED", approved: "PAID", captured: "PAID",
  failed: "FAILED", rejected: "FAILED", cancelled: "CANCELLED", canceled: "CANCELLED", expired: "EXPIRED", uncertain: "UNCERTAIN",
};
function normalizeStatus(value: unknown): PaymentStatus | null {
  if (typeof value !== "string") return null;
  return SANDBOX_STATUS_MAP[value.toLowerCase()] ?? null;
}
function header(req: PaymentWebhookRequest, name: string): string {
  const value = req.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}
function sandboxWebhookSecret(config: PaymentProviderConfigContext): string {
  const secret = config.credentials.webhookSecret;
  if (typeof secret !== "string" || secret.length < 8) throw new Error("webhookSecret de Sandbox no configurado");
  return secret;
}
function signSandbox(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}
export function sandboxSignature(secret: string, timestamp: string, rawBody: string): string { return signSandbox(secret, timestamp, rawBody); }

export class LocalSandboxPaymentProvider implements PaymentProvider {
  id = "sandbox_local";
  displayName = "Sandbox local (solo desarrollo/pruebas)";
  capabilities: PaymentProviderCapabilities = { createSession: true, queryStatus: true, verifyWebhook: true, cancelSession: true, refunds: false, hostedRedirect: false };

  private assertEnabled() {
    if (!env.PAYMENTS_SANDBOX_ENABLED) throw new AppError(403, "PAYMENTS_SANDBOX_DISABLED", "El adaptador Sandbox local no está habilitado en este entorno");
  }
  async createSession(ctx: CreatePaymentSessionContext): Promise<CreatePaymentSessionResult> {
    this.assertEnabled();
    const behavior = ctx.config.credentials.simulateCreate;
    if (behavior === "timeout") throw new PaymentProviderTimeoutError("Tiempo de espera agotado en Sandbox", `sbx_${ctx.paymentId}`);
    if (behavior === "connection_error") throw new PaymentProviderConnectionError("Error de conexión simulado en Sandbox");
    if (behavior === "explicit_fail") return { status: "FAILED", externalReference: `sbx_${ctx.paymentId}_failed`, message: "Rechazo explícito Sandbox" };
    const created = normalizeStatus(ctx.config.credentials.simulateCreateStatus) ?? "PENDING";
    return { status: created === "PAID" ? "PENDING" : created, externalReference: `sbx_${ctx.paymentId}`, requiresAction: false, message: "Sesión Sandbox creada; no se realizó ningún cargo" };
  }
  async queryTransaction(ctx: PaymentProviderConfigContext, externalReference: string): Promise<QueryTransactionResult> {
    this.assertEnabled();
    const status = normalizeStatus(ctx.credentials.sandboxQueryStatus) ?? "PENDING";
    return { status, externalReference, amountCents: typeof ctx.credentials.sandboxQueryAmountCents === "number" ? ctx.credentials.sandboxQueryAmountCents : null, currency: typeof ctx.credentials.sandboxQueryCurrency === "string" ? ctx.credentials.sandboxQueryCurrency : null, environment: "SANDBOX" };
  }
  verifyWebhook(req: PaymentWebhookRequest, config: PaymentProviderConfigContext): { valid: boolean; reason?: string } {
    if (!env.PAYMENTS_SANDBOX_ENABLED) return { valid: false, reason: "sandbox_disabled" };
    try {
      const secret = sandboxWebhookSecret(config);
      const timestamp = header(req, "x-sandbox-timestamp");
      const signature = header(req, "x-sandbox-signature");
      if (!timestamp || !signature) return { valid: false, reason: "missing_signature" };
      const ts = Number(timestamp);
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60 * 1000) return { valid: false, reason: "timestamp_expired" };
      const expected = signSandbox(secret, timestamp, req.rawBody);
      const a = Buffer.from(expected, "utf8"); const b = Buffer.from(signature, "utf8");
      if (a.length !== b.length || !timingSafeEqual(a, b)) return { valid: false, reason: "invalid_signature" };
      return { valid: true };
    } catch (e) { return { valid: false, reason: e instanceof Error ? e.message : "verification_error" }; }
  }
  normalizeEvent(req: PaymentWebhookRequest, config: PaymentProviderConfigContext): NormalizedProviderEvent | null {
    try {
      const body = JSON.parse(req.rawBody) as Record<string, unknown>;
      const data = (body.data && typeof body.data === "object" ? body.data : {}) as Record<string, unknown>;
      const status = normalizeStatus(data.status) ?? normalizeStatus(body.type);
      const externalEventId = typeof body.id === "string" ? body.id : "";
      const externalReference = typeof data.reference === "string" ? data.reference : "";
      if (!externalEventId || !externalReference || !status) return null;
      const envValue = typeof data.environment === "string" ? data.environment.toUpperCase() : null;
      return { externalEventId, type: typeof body.type === "string" ? body.type : `payment.${status.toLowerCase()}`, status, externalReference, amountCents: typeof data.amountCents === "number" ? data.amountCents : null, currency: typeof data.currency === "string" ? data.currency.toUpperCase() : null, environment: envValue === "PRODUCTION" || envValue === "SANDBOX" ? envValue : (config.environment ?? null), occurredAt: typeof body.createdAt === "string" ? body.createdAt : undefined };
    } catch { return null; }
  }
  async cancelSession(_ctx: PaymentProviderConfigContext, externalReference: string) { this.assertEnabled(); return { cancelled: Boolean(externalReference) }; }
  async checkConnection(ctx: PaymentProviderConfigContext) {
    this.assertEnabled();
    try { sandboxWebhookSecret(ctx); return { ok: true, message: "Adaptador Sandbox local operativo (sin conexión externa, sin cargos)" }; }
    catch { return { ok: false, message: "Falta webhookSecret de Sandbox en las credenciales" }; }
  }
}

const sandboxProvider = new LocalSandboxPaymentProvider();
export function getPaymentProvider(providerId: string): PaymentProvider | null {
  if (providerId === sandboxProvider.id && env.PAYMENTS_SANDBOX_ENABLED) return sandboxProvider;
  return null;
}
export function listImplementedProviders(): PaymentProvider[] {
  return env.PAYMENTS_SANDBOX_ENABLED ? [sandboxProvider] : [];
}
export function assertProviderEnvironmentAllowed(environment: PaymentEnvironment) {
  if (environment === "PRODUCTION") throw new AppError(403, "PAYMENTS_PRODUCTION_BLOCKED", "Las operaciones de pago en producción están bloqueadas en la Fase 7A");
  if (!env.PAYMENTS_SANDBOX_ENABLED) throw new AppError(403, "PAYMENTS_SANDBOX_DISABLED", "Los pagos Sandbox no están habilitados en este entorno");
}
