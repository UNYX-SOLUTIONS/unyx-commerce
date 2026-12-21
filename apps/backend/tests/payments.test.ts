import { describe, expect, it } from "vitest";
import { env } from "../src/config/env.js";
import { LocalSandboxPaymentProvider, PaymentProviderTimeoutError, sandboxSignature, type PaymentProviderConfigContext } from "../src/modules/payments/payments.adapters.js";
import { decryptSecretJson, encryptSecretJson, maskCredentialFields, sanitizeForStorage } from "../src/modules/payments/payments.crypto.js";
import { canTransitionPayment } from "../src/modules/payments/payments.state.js";

const ctx: PaymentProviderConfigContext = { id: "cfg", tenantId: "t", siteId: "s", provider: "sandbox_local", environment: "SANDBOX", accountReference: null, credentials: { webhookSecret: "test-secret-12345678" } };
describe("motor de pagos", () => {
  it("cifra credenciales y nunca las expone al enmascarar o sanitizar", () => {
    const secret = { webhookSecret: "super-secret-value", apiKey: "abc" };
    const cipher = encryptSecretJson(secret);
    expect(cipher).not.toContain("super-secret-value");
    expect(decryptSecretJson(cipher)).toEqual(secret);
    const masked = maskCredentialFields(secret);
    expect(masked.configured).toBe(true);
    expect(JSON.stringify(masked)).not.toContain("super-secret-value");
    expect(JSON.stringify(sanitizeForStorage({ webhookSecret: "x", card: "4111", ok: 1 }))).not.toContain("4111");
  });
  it("previene regresiones desde estados terminales", () => {
    expect(canTransitionPayment("PENDING", "PAID")).toBe(true);
    expect(canTransitionPayment("AUTHORIZED", "PAID")).toBe(true);
    expect(canTransitionPayment("PAID", "FAILED")).toBe(false);
    expect(canTransitionPayment("PAID", "PENDING")).toBe(false);
    expect(canTransitionPayment("CANCELLED", "PAID")).toBe(false);
  });
  it("valida firma, timestamp y replay básico de webhook Sandbox", () => {
    const provider = new LocalSandboxPaymentProvider();
    env.PAYMENTS_SANDBOX_ENABLED = true;
    const now = String(Date.now());
    const raw = JSON.stringify({ id: "evt_1", type: "payment.approved", data: { reference: "sbx_1", status: "approved" } });
    const valid = provider.verifyWebhook({ rawBody: raw, headers: { "x-sandbox-timestamp": now, "x-sandbox-signature": sandboxSignature("test-secret-12345678", now, raw) } }, ctx);
    expect(valid.valid).toBe(true);
    expect(provider.verifyWebhook({ rawBody: raw, headers: { "x-sandbox-timestamp": now, "x-sandbox-signature": "bad" } }, ctx).valid).toBe(false);
    const old = String(Date.now() - 10 * 60 * 1000);
    expect(provider.verifyWebhook({ rawBody: raw, headers: { "x-sandbox-timestamp": old, "x-sandbox-signature": sandboxSignature("test-secret-12345678", old, raw) } }, ctx).reason).toBe("timestamp_expired");
  });
  it("normaliza eventos y simula estados Sandbox sin cargos", async () => {
    const provider = new LocalSandboxPaymentProvider();
    env.PAYMENTS_SANDBOX_ENABLED = true;
    const raw = JSON.stringify({ id: "evt_2", type: "payment.expired", data: { reference: "sbx_1", status: "expired", amountCents: 1000, currency: "usd", environment: "SANDBOX" } });
    const evt = provider.normalizeEvent({ rawBody: raw, headers: {} }, ctx);
    expect(evt).toMatchObject({ externalEventId: "evt_2", status: "EXPIRED", amountCents: 1000, currency: "USD", environment: "SANDBOX" });
    const session = await provider.createSession({ config: ctx, order: { orderId: "o1", orderNumber: "ORD-1", amountCents: 1000, currency: "USD", buyerEmail: "x@y.invalid" }, paymentId: "p1", idempotencyKey: "key-1", metadata: {} });
    expect(session.status).toBe("PENDING");
    await expect(provider.createSession({ config: { ...ctx, credentials: { webhookSecret: "test-secret-12345678", simulateCreate: "timeout" } }, order: { orderId: "o1", orderNumber: "ORD-1", amountCents: 1000, currency: "USD", buyerEmail: "x@y.invalid" }, paymentId: "p2", idempotencyKey: "key-2", metadata: {} })).rejects.toBeInstanceOf(PaymentProviderTimeoutError);
  });
});
