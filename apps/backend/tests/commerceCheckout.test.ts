import { describe, expect, it } from "vitest";
import type { Product } from "@prisma/client";
import { computeCartState, computeTax, type CartProductContext } from "../src/modules/commerce/commerce.checkout.js";
import { computeLineTax } from "../src/modules/commerce/commerce.tax.js";
import { computeCheckoutTaxBreakdown } from "../src/modules/commerce/checkout-session.service.js";

function context(overrides: Record<string, unknown> = {}, type: Product["type"] = "DIGITAL"): CartProductContext {
  const product = {
    id: "p1", tenantId: "t", siteId: "s", name: "Guía", slug: "guia", sku: "SKU1", type,
    shortDescription: "", description: "", primaryImageId: null, priceCents: 2400, compareAtPriceCents: null,
    currency: "USD", taxConfig: { taxable: true, taxClass: "standard", taxRateBps: 1500, pricesIncludeTax: false },
    status: "PUBLISHED", availability: "AVAILABLE", visible: true, featured: false, sortOrder: 0, attributes: {},
    publishedData: null, seo: null, publishedAt: null, archivedAt: null, createdAt: new Date(), updatedAt: new Date(),
  } as unknown as Product;
  const published = {
    id: "p1", name: "Guía", slug: "guia", type, priceCents: 2400, compareAtPriceCents: null, currency: "USD",
    availability: "AVAILABLE", visible: true, featured: false, sortOrder: 0,
    taxConfig: { taxable: true, taxClass: "standard", taxRateBps: 1500, pricesIncludeTax: false },
    attributes: {}, variants: [], images: [], categoryIds: [], relatedProductIds: [], ...overrides,
  };
  return { product, published: published as never, imageUrl: null, digital: { assetId: "a1", version: 1 }, activeDigitalExists: true };
}

describe("cálculo monetario y carrito", () => {
  it("calcula impuesto agregado con redondeo exacto en centavos", () => {
    expect(computeTax(2400, { taxable: true, taxRateBps: 1500 })).toEqual({ taxCents: 360, totalCents: 2760, issue: null });
    expect(computeTax(999, { taxable: true, taxRateBps: 1500 })).toEqual({ taxCents: 150, totalCents: 1149, issue: null });
  });
  it("distingue precio con impuesto incluido y configuración incompleta", () => {
    expect(computeTax(1150, { taxable: true, taxRateBps: 1500, pricesIncludeTax: true })).toEqual({ taxCents: 150, totalCents: 1150, issue: null });
    expect(computeTax(1000, { taxable: true }).issue).toBe("TAX_CONFIG_INCOMPLETE");
    expect(computeTax(1000, { taxable: false })).toEqual({ taxCents: 0, totalCents: 1000, issue: null });
  });
  it("calcula líneas y bloquea productos digitales sin archivo", () => {
    const ctx = new Map<string, CartProductContext>([["p1", { ...context(), activeDigitalExists: false, digital: null }]]);
    const summary = computeCartState([{ id: "i1", productId: "p1", quantity: 1, unitPriceCents: 2400, currency: "USD" }], ctx);
    expect(summary.subtotalCents).toBe(2400);
    expect(summary.totalCents).toBe(2760);
    expect(summary.issues.map((i) => i.code)).toContain("DIGITAL_ASSET_PENDING");
    expect(summary.canCheckout).toBe(false);
  });
  it("detecta cambio de precio y bloquea servicios reservables y físicos", () => {
    const ctx = new Map<string, CartProductContext>([["p1", context({ priceCents: 2600 })]]);
    const summary = computeCartState([{ id: "i1", productId: "p1", quantity: 1, unitPriceCents: 2400, currency: "USD" }], ctx);
    expect(summary.priceChanged).toBe(true);
    expect(summary.canCheckout).toBe(false);
    const bookable = computeCartState([{ id: "i1", productId: "p1", quantity: 1 }], new Map([["p1", context({}, "BOOKABLE_SERVICE")]]));
    expect(bookable.issues.map((i) => i.code)).toContain("BOOKING_REQUIRED");
    const physical = computeCartState([{ id: "i1", productId: "p1", quantity: 1 }], new Map([["p1", context({}, "PHYSICAL")]]));
    expect(physical.issues.map((i) => i.code)).toContain("PHYSICAL_FULFILLMENT_NOT_IMPLEMENTED");
  });
});

describe("Fase 10D.1 — regresión tributaria consolidada", () => {
  it("caso STAGING 999 + 130: precio con IVA 15% incluido da total 999 (no suma dos veces el impuesto)", () => {
    const breakdown = computeLineTax(999, { taxable: true, taxRateBps: 1500, pricesIncludeTax: true });
    expect(breakdown).toEqual({ taxCents: 130, totalCents: 999, base0Cents: 0, baseImpCents: 869, ivaCents: 130, pricesIncludeTax: true, issue: null });
    expect(999 - 130).toBe(869);
    expect(breakdown.baseImpCents + breakdown.ivaCents).toBe(999);
  });

  it("reproduce exactamente 999 + 130 = 1129 bajo configuración exclusiva coherente (13%) y valida el desglose", () => {
    const config = { taxable: true, taxRateBps: 1300, pricesIncludeTax: false };
    const line = computeLineTax(999, config);
    expect(line).toEqual({ taxCents: 130, totalCents: 1129, base0Cents: 0, baseImpCents: 999, ivaCents: 130, pricesIncludeTax: false, issue: null });
    const cartBreakdown = computeCheckoutTaxBreakdown([{ subtotalCents: 999, discountCents: 0, taxCents: line.taxCents, totalCents: line.totalCents, taxConfig: config }]);
    expect(cartBreakdown).toEqual({ base0Cents: 0, baseImpCents: 999, ivaCents: 130, totalCents: 1129 });
  });

  it("carrito con IVA incluido (15%) produce resumen/línea consistentes y no dispara TAX_CONFIG_INVALID", () => {
    const ctx = new Map<string, CartProductContext>([["p1", context({ priceCents: 999, taxConfig: { taxable: true, taxRateBps: 1500, pricesIncludeTax: true } })]]);
    const summary = computeCartState([{ id: "i1", productId: "p1", quantity: 1, unitPriceCents: 999, currency: "USD" }], ctx);
    expect(summary).toMatchObject({ subtotalCents: 999, taxCents: 130, totalCents: 999, base0Cents: 0, baseImpCents: 869, ivaCents: 130, taxIncluded: true, canCheckout: true });
    const breakdown = computeCheckoutTaxBreakdown(summary.lines);
    expect(breakdown).toEqual({ base0Cents: 0, baseImpCents: 869, ivaCents: 130, totalCents: 999 });
  });

  it("cubre impuesto cero, tasa distinta, cantidades múltiples, exento y descuento soportado", () => {
    expect(computeLineTax(1000, { taxable: true, taxRateBps: 0, pricesIncludeTax: false })).toMatchObject({ taxCents: 0, totalCents: 1000, base0Cents: 0, baseImpCents: 1000, ivaCents: 0 });
    expect(computeLineTax(1000, { taxable: true, taxRateBps: 1200, pricesIncludeTax: false })).toMatchObject({ taxCents: 120, totalCents: 1120, baseImpCents: 1000, ivaCents: 120 });
    expect(computeLineTax(1000, { taxable: false })).toMatchObject({ taxCents: 0, totalCents: 1000, base0Cents: 1000, baseImpCents: 0 });
    expect(computeLineTax(3 * 999, { taxable: true, taxRateBps: 1500, pricesIncludeTax: false })).toMatchObject({ taxCents: 450, totalCents: 3447, baseImpCents: 2997, ivaCents: 450 });
    // Descuento soportado como reducción de la base antes de impuestos.
    expect(computeLineTax(1000 - 100, { taxable: true, taxRateBps: 1500, pricesIncludeTax: false })).toMatchObject({ taxCents: 135, totalCents: 1035, baseImpCents: 900, ivaCents: 135 });
    // Redondeo half-up exacto en centavos (999 * 15% inclusivo = 130.30 -> 130).
    expect(computeLineTax(999, { taxable: true, taxRateBps: 1500, pricesIncludeTax: true }).taxCents).toBe(130);
  });

  it("una línea inconsistente sigue siendo rechazada por el mecanismo de seguridad", () => {
    const config = { taxable: true, taxRateBps: 1500, pricesIncludeTax: true };
    expect(() => computeCheckoutTaxBreakdown([{ subtotalCents: 999, taxCents: 130, totalCents: 1129, taxConfig: config }])).toThrow(/no coincide con el total/);
  });
});

