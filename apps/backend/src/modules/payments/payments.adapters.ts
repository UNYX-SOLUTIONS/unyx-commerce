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
export interface PaymentCheckoutBuyerContext {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  idType: string;
  idNumber: string;
  country: string;
}
export interface PaymentCheckoutBillingContext {
  street1?: string;
  country?: string;
}
export interface PaymentCheckoutItemContext {
  productName: string;
  quantity: number;
  unitPriceCents: number;
  currency: string;
  sku?: string | null;
}
export interface PaymentCheckoutTotalsContext {
  base0Cents: number;
  baseImpCents: number;
  ivaCents: number;
  totalCents: number;
}
export interface CreatePaymentSessionContext {
  config: PaymentProviderConfigContext;
  order: PaymentOrderContext;
  paymentId: string;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
  buyer?: PaymentCheckoutBuyerContext;
  billing?: PaymentCheckoutBillingContext;
  items?: PaymentCheckoutItemContext[];
  totals?: PaymentCheckoutTotalsContext;
  clientIp?: string;
  merchantCustomerId?: string;
}
export interface CreatePaymentSessionResult {
  status: PaymentStatus;
  externalReference: string;
  requiresAction?: boolean;
  redirectUrl?: string | null;
  message?: string;
  checkoutId?: string;
  widgetBaseUrl?: string;
  shopperResultUrl?: string;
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

export const DATAFast_DEFAULT_BASE_URLS: Record<PaymentEnvironment, string> = {
  SANDBOX: "https://eu-test.oppwa.com",
  PRODUCTION: "https://eu-prod.oppwa.com",
};
export const DATAFast_CONSTANTS = { ECI: "0103910", PSERV: "17913101", VERSION: "2" } as const;
const DATAFast_ID_TYPES = new Set(["IDCARD", "PASSPORT", "RUC", "DNI", "CE"]);
const DATAFast_SUCCESS_CODES = new Set(["000.000.000", "000.100.110", "000.100.112"]);

function datafastStringCredential(credentials: Record<string, unknown>, key: string): string {
  const value = credentials[key];
  return typeof value === "string" ? value.trim() : "";
}
export function sensitiveCardKeys(source: Record<string, unknown>): string[] {
  return Object.keys(source).filter((key) => /^(pan|card_?number|cvv2?|cvc2?|security_?code|expir(y|y_?month|y_?year))$/i.test(key));
}
export function validateDatafastCredentials(credentials: Record<string, unknown>): string[] {
  const missing: string[] = [];
  for (const key of sensitiveCardKeys(credentials)) missing.push(`prohibited:${key}`);
  for (const key of ["entityId", "bearerToken", "merchantId", "terminalId", "shopperResultUrl"]) {
    if (!datafastStringCredential(credentials, key)) missing.push(key);
  }
  const shopperUrl = datafastStringCredential(credentials, "shopperResultUrl");
  if (shopperUrl) {
    try {
      const parsed = new URL(shopperUrl);
      if (parsed.protocol !== "https:") missing.push("shopperResultUrl(https)");
    } catch {
      missing.push("shopperResultUrl(url)");
    }
  }
  const baseUrl = datafastStringCredential(credentials, "baseUrl");
  if (baseUrl) {
    try {
      if (new URL(baseUrl).protocol !== "https:") missing.push("baseUrl(https)");
    } catch {
      missing.push("baseUrl(url)");
    }
  }
  return missing;
}
function datafastBaseUrl(config: PaymentProviderConfigContext): string {
  const configured = datafastStringCredential(config.credentials, "baseUrl").replace(/\/+$/, "");
  return configured || DATAFast_DEFAULT_BASE_URLS[config.environment];
}
function datafastDocType(idType: string): string {
  const normalized = idType.trim().toUpperCase().replace(/\s+/g, "");
  if (normalized === "CEDULA" || normalized === "CÉDULA" || normalized === "IDCARD" || normalized === "CI") return "IDCARD";
  if (DATAFast_ID_TYPES.has(normalized)) return normalized;
  throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "El tipo de identificación del comprador no es válido para el pago");
}
function datafastDocId(idNumber: string, docType: string): string {
  const trimmed = idNumber.trim();
  if (!trimmed) throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "Debes ingresar el número de identificación para el pago");
  if (docType === "PASSPORT") {
    if (!/^[A-Za-z0-9]{3,20}$/.test(trimmed)) throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "El número de pasaporte no es válido para el pago");
    return trimmed;
  }
  const digits = trimmed.replace(/\s+/g, "");
  if (!/^\d{10}$/.test(digits)) {
    throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "El número de identificación debe tener 10 dígitos para el pago");
  }
  return digits;
}
function datafastMoney(cents: number): string {
  return (cents / 100).toFixed(2);
}
function datafastAmountToCents(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value * 100);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}
export function mapDatafastResultStatus(code: string): PaymentStatus {
  const normalized = code.trim();
  if (DATAFast_SUCCESS_CODES.has(normalized)) return "PAID";
  if (/^000\.200\./.test(normalized)) return "PENDING";
  if (/^(100|800|900)\./.test(normalized) || /^000\.100\./.test(normalized)) return "FAILED";
  return "UNCERTAIN";
}
function datafastRequestHeaders(config: PaymentProviderConfigContext, contentType?: string): Record<string, string> {
  return {
    Authorization: `Bearer ${datafastStringCredential(config.credentials, "bearerToken")}`,
    Accept: "application/json",
    ...(contentType ? { "Content-Type": contentType } : {}),
  };
}
async function datafastFetch(config: PaymentProviderConfigContext, url: string, init: RequestInit): Promise<{ status: number; body: unknown; text: string }> {
  const timeoutMsRaw = config.credentials.timeoutMs;
  const timeoutMs = typeof timeoutMsRaw === "number" && Number.isFinite(timeoutMsRaw) && timeoutMsRaw >= 1000 && timeoutMsRaw <= 60000 ? Math.floor(timeoutMsRaw) : 30000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) as unknown : null; } catch { body = null; }
    return { status: response.status, body, text };
  } catch (error) {
    if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
      throw new PaymentProviderTimeoutError("Tiempo de espera agotado comunicando con Datafast");
    }
    throw new PaymentProviderConnectionError("No fue posible conectar con Datafast");
  } finally {
    clearTimeout(timer);
  }
}
function datafastResultFrom(body: unknown): { code: string; description: string } | null {
  if (!body || typeof body !== "object") return null;
  const result = (body as { result?: unknown }).result;
  if (!result || typeof result !== "object") return null;
  const code = (result as { code?: unknown }).code;
  const description = (result as { description?: unknown }).description;
  if (typeof code !== "string") return null;
  return { code, description: typeof description === "string" ? description : "" };
}

export class DatafastPaymentProvider implements PaymentProvider {
  id = "datafast";
  displayName = "Datafast (checkout alojado / widget oficial)";
  capabilities: PaymentProviderCapabilities = { createSession: true, queryStatus: true, verifyWebhook: false, cancelSession: false, refunds: false, hostedRedirect: true };

  validateConfig(config: PaymentProviderConfigContext): string[] {
    return validateDatafastCredentials(config.credentials);
  }

  async createSession(ctx: CreatePaymentSessionContext): Promise<CreatePaymentSessionResult> {
    if (ctx.config.environment === "PRODUCTION") throw new AppError(403, "PAYMENTS_PRODUCTION_BLOCKED", "Datafast producción está bloqueado hasta autorización explícita");
    if (ctx.config.environment === "SANDBOX" && !env.PAYMENTS_SANDBOX_ENABLED) throw new AppError(403, "PAYMENTS_SANDBOX_DISABLED", "Los pagos Sandbox no están habilitados en este entorno");
    const missing = validateDatafastCredentials(ctx.config.credentials);
    if (missing.length > 0) throw new AppError(400, "PAYMENT_CONFIG_INVALID", `Configuración Datafast incompleta: ${missing.join(", ")}`);
    const buyer = ctx.buyer;
    if (!buyer) throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "Faltan datos del comprador para iniciar el pago");
    const firstName = buyer.firstName.trim();
    const lastName = buyer.lastName.trim();
    if (firstName.length < 3 || firstName.length > 48 || lastName.length < 3 || lastName.length > 48) {
      throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "Completa nombres y apellidos (entre 3 y 48 caracteres) para el pago");
    }
    const email = buyer.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "El correo del comprador no es válido para el pago");
    const phone = buyer.phone.trim();
    if (phone.length < 7 || phone.length > 25) throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "El teléfono del comprador debe tener entre 7 y 25 caracteres para el pago");
    const docType = datafastDocType(buyer.idType);
    const docId = datafastDocId(buyer.idNumber, docType);
    const country = (ctx.billing?.country ?? buyer.country ?? "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "Debes indicar el país de facturación para el pago");
    const street1 = (ctx.billing?.street1 ?? "").trim();
    if (!street1 || street1.length > 100) throw new AppError(400, "PAYMENT_BUYER_DATA_REQUIRED", "Debes indicar la dirección de facturación (máximo 100 caracteres) para el pago");
    const totals = ctx.totals;
    if (!totals || totals.base0Cents < 0 || totals.baseImpCents < 0 || totals.ivaCents < 0 || totals.base0Cents + totals.baseImpCents + totals.ivaCents !== totals.totalCents || totals.totalCents !== ctx.order.amountCents) {
      throw new AppError(400, "PAYMENT_TAX_TOTAL_MISMATCH", "Los importes e impuestos del checkout no son consistentes para el pago");
    }
    const baseUrl = datafastBaseUrl(ctx.config);
    const merchantId = datafastStringCredential(ctx.config.credentials, "merchantId");
    const terminalId = datafastStringCredential(ctx.config.credentials, "terminalId");
    const shopperResultUrl = datafastStringCredential(ctx.config.credentials, "shopperResultUrl");
    const merchantTransactionId = ctx.metadata.merchantTransactionId && typeof ctx.metadata.merchantTransactionId === "string"
      ? ctx.metadata.merchantTransactionId
      : `UNYX-${ctx.paymentId}`;
    const merchantCustomerId = ctx.merchantCustomerId?.trim() || `guest-${ctx.config.siteId}-${Buffer.from(email.toLowerCase()).toString("hex").slice(0, 24)}`;
    const ip = (ctx.clientIp ?? "").trim() || "127.0.0.1";
    const params = new URLSearchParams();
    params.set("entityId", datafastStringCredential(ctx.config.credentials, "entityId"));
    params.set("amount", datafastMoney(ctx.order.amountCents));
    params.set("currency", ctx.order.currency.toUpperCase());
    params.set("paymentType", "DB");
    params.set("shopperResultUrl", shopperResultUrl);
    params.set("customer.givenName", firstName);
    params.set("customer.surname", lastName);
    params.set("customer.ip", ip);
    params.set("customer.merchantCustomerId", merchantCustomerId);
    params.set("customer.email", email);
    params.set("customer.identificationDocType", docType);
    params.set("customer.identificationDocId", docId);
    params.set("customer.phone", phone);
    params.set("billing.street1", street1);
    params.set("billing.country", country);
    params.set("shipping.street1", street1);
    params.set("shipping.country", country);
    params.set("customParameters[SHOPPER_VAL_BASE0]", datafastMoney(totals.base0Cents));
    params.set("customParameters[SHOPPER_VAL_BASEIMP]", datafastMoney(totals.baseImpCents));
    params.set("customParameters[SHOPPER_VAL_IVA]", datafastMoney(totals.ivaCents));
    params.set("customParameters[SHOPPER_MID]", merchantId);
    params.set("customParameters[SHOPPER_TID]", terminalId);
    params.set("customParameters[SHOPPER_ECI]", DATAFast_CONSTANTS.ECI);
    params.set("customParameters[SHOPPER_PSERV]", DATAFast_CONSTANTS.PSERV);
    params.set("customParameters[SHOPPER_VERSIONDF]", DATAFast_CONSTANTS.VERSION);
    params.set("risk.parameters[USER_DATA2]", merchantId);
    params.set("merchantTransactionId", merchantTransactionId);
    (ctx.items ?? []).forEach((item, index) => {
      params.set(`cart.items[${index}].name`, item.productName.slice(0, 255));
      params.set(`cart.items[${index}].description`, (item.sku || item.productName).slice(0, 255));
      params.set(`cart.items[${index}].price`, datafastMoney(item.unitPriceCents));
      params.set(`cart.items[${index}].quantity`, String(item.quantity));
    });
    if (ctx.config.environment === "SANDBOX") params.set("testMode", "EXTERNAL");
    const response = await datafastFetch(ctx.config, `${baseUrl}/v1/checkouts`, {
      method: "POST",
      headers: datafastRequestHeaders(ctx.config, "application/x-www-form-urlencoded"),
      body: params.toString(),
    });
    const result = datafastResultFrom(response.body);
    const checkoutId = response.body && typeof (response.body as { id?: unknown }).id === "string" ? (response.body as { id: string }).id : "";
    if (response.status >= 400 || !checkoutId) {
      if (response.status >= 500 || response.status === 429 || response.status === 408) {
        throw new PaymentProviderConnectionError("Datafast no respondió correctamente al crear el checkout");
      }
      const message = result?.description ? `Datafast rechazó la creación del checkout: ${result.description.slice(0, 200)}` : "Datafast no devolvió un checkout válido";
      return { status: "FAILED", externalReference: "", requiresAction: false, message };
    }
    return {
      status: "PENDING",
      externalReference: checkoutId,
      requiresAction: true,
      checkoutId,
      widgetBaseUrl: baseUrl,
      shopperResultUrl,
      message: "Checkout Datafast creado; el comprador completa el pago en el widget oficial",
    };
  }

  async queryTransaction(ctx: PaymentProviderConfigContext, externalReference: string): Promise<QueryTransactionResult> {
    const missing = validateDatafastCredentials(ctx.credentials);
    if (missing.length > 0) throw new AppError(400, "PAYMENT_CONFIG_INVALID", `Configuración Datafast incompleta: ${missing.join(", ")}`);
    const baseUrl = datafastBaseUrl(ctx);
    const entityId = datafastStringCredential(ctx.credentials, "entityId");
    const url = `${baseUrl}/v1/checkouts/${encodeURIComponent(externalReference)}/payment?entityId=${encodeURIComponent(entityId)}`;
    // Consulta idempotente: se reintenta ante error de red/5xx con backoff acotado.
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await datafastFetch(ctx, url, { method: "GET", headers: datafastRequestHeaders(ctx) });
        if (response.status >= 500 || response.status === 429 || response.status === 408) {
          lastError = new PaymentProviderConnectionError("Datafast devolvió un error temporal al consultar el pago");
          if (attempt === 0) continue;
          throw lastError;
        }
        const result = datafastResultFrom(response.body);
        if (!result) {
          throw new PaymentProviderConnectionError("Respuesta de Datafast sin resultado de pago");
        }
        const body = response.body as Record<string, unknown>;
        return {
          status: mapDatafastResultStatus(result.code),
          externalReference,
          amountCents: datafastAmountToCents(body.amount),
          currency: typeof body.currency === "string" ? body.currency.toUpperCase() : null,
          environment: ctx.environment,
        };
      } catch (error) {
        lastError = error;
        if (error instanceof PaymentProviderTimeoutError || error instanceof PaymentProviderConnectionError) {
          if (attempt === 0) continue;
        } else {
          throw error;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new PaymentProviderConnectionError("No fue posible consultar el pago en Datafast");
  }

  verifyWebhook(_req: PaymentWebhookRequest, _config: PaymentProviderConfigContext): { valid: boolean; reason?: string } {
    return { valid: false, reason: "datafast_webhook_not_supported" };
  }
  normalizeEvent(_req: PaymentWebhookRequest, _config: PaymentProviderConfigContext): NormalizedProviderEvent | null {
    return null;
  }
  async checkConnection(ctx: PaymentProviderConfigContext) {
    const missing = validateDatafastCredentials(ctx.credentials);
    if (missing.length > 0) return { ok: false, message: `Configuración Datafast incompleta: ${missing.join(", ")}` };
    return { ok: true, message: "Configuración Datafast validada localmente (campos, URL https y ambiente); el proveedor no expone un endpoint de ping y no se realizó cobro ni consulta externa" };
  }
}

const sandboxProvider = new LocalSandboxPaymentProvider();
const datafastProvider = new DatafastPaymentProvider();
export function getPaymentProvider(providerId: string): PaymentProvider | null {
  if (providerId === sandboxProvider.id && env.PAYMENTS_SANDBOX_ENABLED) return sandboxProvider;
  if (providerId === datafastProvider.id) return datafastProvider;
  return null;
}
export function listImplementedProviders(): PaymentProvider[] {
  return env.PAYMENTS_SANDBOX_ENABLED ? [sandboxProvider, datafastProvider] : [datafastProvider];
}
export function assertProviderEnvironmentAllowed(environment: PaymentEnvironment) {
  if (environment === "PRODUCTION") throw new AppError(403, "PAYMENTS_PRODUCTION_BLOCKED", "Las operaciones de pago en producción están bloqueadas en la Fase 7A");
  if (!env.PAYMENTS_SANDBOX_ENABLED) throw new AppError(403, "PAYMENTS_SANDBOX_DISABLED", "Los pagos Sandbox no están habilitados en este entorno");
}

