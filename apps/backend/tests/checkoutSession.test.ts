import { describe, expect, it } from "vitest";
import { checkoutSessionView, computeCheckoutTaxBreakdown } from "../src/modules/commerce/checkout-session.service.js";

describe("Fase 10D — snapshot tributario y vista pública de checkout", () => {
  it("desglosa impuestos desde la configuración fiscal (incluido en precio) sin tarifas hardcodeadas", () => {
    const breakdown = computeCheckoutTaxBreakdown([
      { subtotalCents: 1000, taxCents: 120, totalCents: 1000, taxConfig: { taxRateBps: 1200, pricesIncludeTax: true } },
      { subtotalCents: 500, taxCents: 0, totalCents: 500, taxConfig: { taxable: false } },
    ]);
    expect(breakdown).toEqual({ baseImpCents: 880, ivaCents: 120, base0Cents: 500, totalCents: 1500 });
    expect(breakdown.base0Cents + breakdown.baseImpCents + breakdown.ivaCents).toBe(breakdown.totalCents);
  });

  it("desglosa impuestos excluidos y detecta inconsistencias de total", () => {
    expect(computeCheckoutTaxBreakdown([
      { subtotalCents: 1000, taxCents: 150, totalCents: 1150, taxConfig: { taxRateBps: 1500, pricesIncludeTax: false } },
      { subtotalCents: 200, taxCents: 0, totalCents: 200, taxConfig: null },
    ])).toEqual({ base0Cents: 200, baseImpCents: 1000, ivaCents: 150, totalCents: 1350 });
    expect(() => computeCheckoutTaxBreakdown([
      { subtotalCents: 1000, taxCents: 150, totalCents: 1200, taxConfig: { taxRateBps: 1500, pricesIncludeTax: false } },
    ])).toThrow(/desglose tributario/);
  });

  it("la vista de checkout no expone credenciales ni referencias internas y solo incluye order cuando existe pedido", () => {
    const session = {
      id: "cs-1", tenantId: "t1", siteId: "s1", status: "PAYMENT_PENDING", provider: "datafast", environment: "SANDBOX",
      publicTokenHash: "hash", cartId: "cart-1", customerId: null, buyer: { firstName: "Ana", lastName: "Prueba", email: "ana@example.test", phone: "0999999999", country: "EC", idType: "CEDULA", idNumber: "0102030405" },
      billing: { street1: "Calle 1", country: "EC" }, termsVersion: "v1", termsAcceptedAt: new Date(), currency: "USD",
      subtotalCents: 1000, discountCents: 0, taxCents: 150, base0Cents: 0, baseImpCents: 1000, ivaCents: 150, totalCents: 1150, itemCount: 1,
      items: [{ cartItemId: "i1", productId: "p1", variantId: null, productName: "Guía", productType: "DIGITAL", sku: "G1", imageUrl: "https://api.example/api/uploads/t/s/a.webp", unitPriceCents: 1000, currency: "USD", subtotalCents: 1000, discountCents: 0, taxCents: 150, totalCents: 1150, taxConfig: null, digitalAssetId: "d1", digitalAssetVersion: 1, quantity: 1 }],
      idempotencyKey: "idem-1", orderId: null, expiresAt: new Date(Date.now() + 60000), createdAt: new Date(), updatedAt: new Date(),
      payments: [{ id: "pay-1", status: "PENDING", amountCents: 1150, currency: "USD", environment: "SANDBOX", externalReference: "checkout-secret-ref", metadata: { checkoutId: "chk-1", widgetBaseUrl: "https://eu-test.oppwa.com", shopperResultUrl: "https://dev.pbarzallo.unyxsolutions.com/checkout/resultado", bearerToken: "should-not-leak" }, createdAt: new Date(), updatedAt: new Date(), provider: "datafast" }],
    };
    const view = checkoutSessionView({ tenantId: "t1", siteId: "s1" }, session as never, { checkoutToken: "opaque-token" });
    expect(view).toMatchObject({ status: "PAYMENT_PENDING", totalCents: 1150, base0Cents: 0, baseImpCents: 1000, ivaCents: 150, checkoutToken: "opaque-token" });
    expect(view.payment).toMatchObject({ status: "PENDING", requiresAction: true, checkoutId: "chk-1", widgetBaseUrl: "https://eu-test.oppwa.com", sandbox: false });
    expect(view.order).toBeNull();
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain("bearerToken");
    expect(serialized).not.toContain("should-not-leak");
    expect(serialized).not.toContain("checkout-secret-ref");
    expect(serialized).not.toContain("publicTokenHash");
    const withoutToken = checkoutSessionView({ tenantId: "t1", siteId: "s1" }, session as never);
    expect(withoutToken).not.toHaveProperty("checkoutToken");
  });
});
