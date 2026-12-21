import { describe, expect, it } from "vitest";
import type { Product } from "@prisma/client";
import { computeCartState, computeTax, type CartProductContext } from "../src/modules/commerce/commerce.checkout.js";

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
