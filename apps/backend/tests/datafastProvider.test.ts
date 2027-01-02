import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DatafastPaymentProvider,
  mapDatafastResultStatus,
  PaymentProviderTimeoutError,
  sensitiveCardKeys,
  validateDatafastCredentials,
  type CreatePaymentSessionContext,
  type PaymentProviderConfigContext,
} from "../src/modules/payments/payments.adapters.js";

const baseConfig: PaymentProviderConfigContext = {
  id: "cfg-1",
  tenantId: "tenant-pao",
  siteId: "site-pao",
  provider: "datafast",
  environment: "SANDBOX",
  accountReference: "pao-dev",
  credentials: {
    entityId: "ENTITY_TEST",
    bearerToken: "secret-token-not-real",
    merchantId: "MID_TEST",
    terminalId: "TID_TEST",
    shopperResultUrl: "https://dev.pbarzallo.unyxsolutions.com/checkout/resultado",
  },
};
const baseContext: CreatePaymentSessionContext = {
  config: baseConfig,
  order: { orderId: "session-1", orderNumber: "session-1", amountCents: 1150, currency: "USD", buyerEmail: "buyer@example.test" },
  paymentId: "pay-1",
  idempotencyKey: "checkout:abc:attempt:1",
  metadata: { merchantTransactionId: "UNYX-pay-1" },
  buyer: { firstName: "Ana", lastName: "Prueba", email: "buyer@example.test", phone: "0999999999", idType: "CEDULA", idNumber: "0102030405", country: "EC" },
  billing: { street1: "Av. Siempre Viva 123", country: "EC" },
  items: [{ productName: "Guía de viaje", quantity: 1, unitPriceCents: 1000, currency: "USD", sku: "TG-1" }],
  totals: { base0Cents: 0, baseImpCents: 1000, ivaCents: 150, totalCents: 1150 },
  clientIp: "203.0.113.10",
  merchantCustomerId: "customer-1",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Datafast — contrato y seguridad", () => {
  it("valida credenciales requeridas y rechaza PAN/CVV en configuración", () => {
    expect(validateDatafastCredentials(baseConfig.credentials)).toEqual([]);
    expect(validateDatafastCredentials({})).toEqual(expect.arrayContaining(["entityId", "bearerToken", "merchantId", "terminalId", "shopperResultUrl"]));
    expect(validateDatafastCredentials({ ...baseConfig.credentials, shopperResultUrl: "http://insecure.example/x" })).toContain("shopperResultUrl(https)");
    expect(validateDatafastCredentials({ ...baseConfig.credentials, cardNumber: "4111111111111111", cvv: "123" })).toEqual(expect.arrayContaining(["prohibited:cardNumber", "prohibited:cvv"]));
    expect(sensitiveCardKeys({ billing: {}, pan: "x" })).toEqual(["pan"]);
    expect(sensitiveCardKeys({ billing: {}, pan: "x", expirymonth: "12" })).toEqual(["pan", "expirymonth"]);
  });

  it("mapea únicamente códigos conocidos como aprobados y nunca marca éxito un código desconocido", () => {
    expect(mapDatafastResultStatus("000.000.000")).toBe("PAID");
    expect(mapDatafastResultStatus("000.100.110")).toBe("PAID");
    expect(mapDatafastResultStatus("000.100.112")).toBe("PAID");
    expect(mapDatafastResultStatus("000.200.100")).toBe("PENDING");
    expect(mapDatafastResultStatus("800.100.100")).toBe("FAILED");
    expect(mapDatafastResultStatus("900.100.100")).toBe("FAILED");
    expect(mapDatafastResultStatus("100.380.401")).toBe("FAILED");
    expect(mapDatafastResultStatus("123.456.789")).toBe("UNCERTAIN");
  });

  it("crea checkout con importes/impuestos del snapshot, testMode Sandbox y sin filtrar datos de tarjeta", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? "");
      expect(body).toContain("entityId=ENTITY_TEST");
      expect(body).toContain("amount=11.50");
      expect(body).toContain("currency=USD");
      expect(body).toContain("paymentType=DB");
      expect(body).toContain("shopperResultUrl=https%3A%2F%2Fdev.pbarzallo.unyxsolutions.com%2Fcheckout%2Fresultado");
      expect(body).toContain("customer.identificationDocId=0102030405");
      expect(body).toContain("customer.identificationDocType=IDCARD");
      expect(body).toContain("customParameters%5BSHOPPER_VAL_BASE0%5D=0.00");
      expect(body).toContain("customParameters%5BSHOPPER_VAL_BASEIMP%5D=10.00");
      expect(body).toContain("customParameters%5BSHOPPER_VAL_IVA%5D=1.50");
      expect(body).toContain("customParameters%5BSHOPPER_MID%5D=MID_TEST");
      expect(body).toContain("customParameters%5BSHOPPER_TID%5D=TID_TEST");
      expect(body).toContain("testMode=EXTERNAL");
      expect(body.toLowerCase()).not.toContain("cardnumber");
      expect(body.toLowerCase()).not.toContain("cvv");
      expect(body.toLowerCase()).not.toContain("securitycode");
      expect(body).toContain("merchantTransactionId=UNYX-pay-1");
      expect(String(init?.headers && (init.headers as Record<string, string>).Authorization)).toBe("Bearer secret-token-not-real");
      return new Response(JSON.stringify({ id: "checkout-123", result: { code: "000.200.100", description: "Successfully created checkout" } }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const provider = new DatafastPaymentProvider();
    const result = await provider.createSession(baseContext);
    expect(result).toMatchObject({ status: "PENDING", externalReference: "checkout-123", checkoutId: "checkout-123", widgetBaseUrl: "https://eu-test.oppwa.com", requiresAction: true });
    expect(result.message).not.toContain("secret-token");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://eu-test.oppwa.com/v1/checkouts");
  });

  it("no permite Datafast producción (bloqueo hasta autorización explícita) ni datos de comprador incompletos", async () => {
    const provider = new DatafastPaymentProvider();
    await expect(provider.createSession({ ...baseContext, config: { ...baseConfig, environment: "PRODUCTION" } })).rejects.toMatchObject({ status: 403, code: "PAYMENTS_PRODUCTION_BLOCKED" });
    await expect(provider.createSession({ ...baseContext, buyer: { ...baseContext.buyer!, phone: "" } })).rejects.toMatchObject({ status: 400, code: "PAYMENT_BUYER_DATA_REQUIRED" });
    await expect(provider.createSession({ ...baseContext, totals: { base0Cents: 100, baseImpCents: 1000, ivaCents: 150, totalCents: 1150 }, order: { ...baseContext.order, amountCents: 1250 } })).rejects.toMatchObject({ status: 400, code: "PAYMENT_TAX_TOTAL_MISMATCH" });
  });

  it("verifica el pago servidor a servidor por checkoutId y distingue aprobado, rechazado, pendiente y timeout", async () => {
    const provider = new DatafastPaymentProvider();
    let response = { id: "checkout-123", amount: "11.50", currency: "USD", result: { code: "000.000.000", description: "Transaction succeeded" } };
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toBe("https://eu-test.oppwa.com/v1/checkouts/checkout-123/payment?entityId=ENTITY_TEST");
      return new Response(JSON.stringify(response), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const paid = await provider.queryTransaction(baseConfig, "checkout-123");
    expect(paid).toMatchObject({ status: "PAID", amountCents: 1150, currency: "USD", environment: "SANDBOX", externalReference: "checkout-123" });

    response = { ...response, result: { code: "800.100.100", description: "Transaction declined" } };
    expect((await provider.queryTransaction(baseConfig, "checkout-123")).status).toBe("FAILED");
    response = { ...response, result: { code: "000.200.000", description: "Waiting for shopper" } };
    expect((await provider.queryTransaction(baseConfig, "checkout-123")).status).toBe("PENDING");

    vi.stubGlobal("fetch", vi.fn(async () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    }));
    await expect(provider.queryTransaction(baseConfig, "checkout-123")).rejects.toBeInstanceOf(PaymentProviderTimeoutError);
    expect(provider.verifyWebhook({ rawBody: "{}", headers: {} }, baseConfig)).toEqual({ valid: false, reason: "datafast_webhook_not_supported" });
  });

  it("reintenta una consulta GET temporal y no reintenta la creación POST ante 5xx", async () => {
    const provider = new DatafastPaymentProvider();
    let attempts = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) return new Response(JSON.stringify({ result: { code: "000.200.000" } }), { status: 503 });
      return new Response(JSON.stringify({ id: "checkout-123", amount: "11.50", currency: "USD", result: { code: "000.000.000" } }), { status: 200 });
    }));
    const result = await provider.queryTransaction(baseConfig, "checkout-123");
    expect(result.status).toBe("PAID");
    expect(attempts).toBe(2);

    attempts = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      attempts += 1;
      return new Response(JSON.stringify({ result: { code: "800.100.100" } }), { status: 503 });
    }));
    await expect(provider.createSession(baseContext)).rejects.toThrow();
    expect(attempts).toBe(1);
  });
});
