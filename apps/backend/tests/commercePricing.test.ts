import { describe, expect, it } from "vitest";
import { evaluateProductOffer, type ProductOfferSource } from "../src/modules/commerce/commerce.pricing.js";
import { productInputSchema, categoryInputSchema } from "../src/modules/commerce/commerce.schemas.js";
import { validateDigitalFile } from "../src/modules/commerce/commerce.service.js";

const baseOffer: ProductOfferSource = {
  id: "p1", status: "PUBLISHED", visible: true, availability: "AVAILABLE",
  priceCents: 2400, compareAtPriceCents: null, currency: "USD", type: "DIGITAL",
  taxConfig: { taxable: true, taxClass: "standard" },
};

describe("contrato de precio y disponibilidad", () => {
  it("permite comprar un producto publicado, visible y con precio confirmado", () => {
    const offer = evaluateProductOffer(baseOffer);
    expect(offer.purchasable).toBe(true);
    expect(offer.unitPriceCents).toBe(2400);
    expect(offer.reason).toBeNull();
  });

  it("no interpreta como gratuito un producto con precio pendiente", () => {
    const offer = evaluateProductOffer({ ...baseOffer, priceCents: null });
    expect(offer.purchasable).toBe(false);
    expect(offer.reason).toBe("PRICE_PENDING");
    expect(offer.pricePending).toBe(true);
    expect(offer.unitPriceCents).toBeNull();
  });

  it.each([
    [{ status: "DRAFT" }, "NOT_PUBLISHED"],
    [{ status: "ARCHIVED" }, "NOT_PUBLISHED"],
    [{ visible: false }, "HIDDEN"],
    [{ availability: "COMING_SOON" as const }, "COMING_SOON"],
    [{ availability: "OUT_OF_STOCK" as const }, "OUT_OF_STOCK"],
    [{ availability: "UNAVAILABLE" as const }, "UNAVAILABLE"],
    [{ currency: "US" }, "INVALID_CURRENCY"],
    [{ priceCents: -1 }, "INVALID_PRICE"],
    [{ priceCents: 2400, compareAtPriceCents: 2000 }, "INVALID_PROMOTIONAL_PRICE"],
  ])("rechaza compra en estado no válido (%o)", (patch, reason) => {
    const offer = evaluateProductOffer({ ...baseOffer, ...patch });
    expect(offer.purchasable).toBe(false);
    expect(offer.reason).toBe(reason);
  });
});

describe("validación de entrada comercial", () => {
  const valid = {
    name: "Producto", slug: "producto-1", sku: "SKU-1", type: "DIGITAL",
    shortDescription: "", description: "", primaryImageId: null, priceCents: 1000,
    compareAtPriceCents: null, currency: "USD", taxConfig: null, availability: "AVAILABLE",
    visible: true, featured: false, sortOrder: 0, attributes: {}, categoryIds: [], images: [],
    variants: [], relatedProductIds: [], seo: undefined,
  };
  it("acepta los cuatro tipos de producto", () => {
    for (const type of ["DIGITAL", "PHYSICAL", "SERVICE", "BOOKABLE_SERVICE"]) {
      expect(productInputSchema.parse({ ...valid, type }).type).toBe(type);
    }
  });
  it("rechaza precios negativos, moneda inválida y slug inválido", () => {
    expect(() => productInputSchema.parse({ ...valid, priceCents: -1 })).toThrow();
    expect(() => productInputSchema.parse({ ...valid, currency: "US" })).toThrow();
    expect(() => productInputSchema.parse({ ...valid, slug: "Slug Inválido" })).toThrow();
    expect(() => categoryInputSchema.parse({ name: "Cat", slug: "Cat!" })).toThrow();
  });
});

describe("protección de archivos digitales", () => {
  const file = (name: string, mimetype: string, buffer: Buffer) => ({ originalname: name, mimetype, buffer, size: buffer.length } as Express.Multer.File);
  it("acepta PDF real con extensión y MIME coincidentes", () => {
    expect(validateDigitalFile(file("guia.pdf", "application/pdf", Buffer.from("%PDF-1.7\ncontenido")))).toBe(".pdf");
  });
  it("rechaza PDF falso, ZIP falso, extensión/MIME discordantes y texto binario", () => {
    expect(() => validateDigitalFile(file("guia.pdf", "application/pdf", Buffer.from("no es pdf")))).toThrow();
    expect(() => validateDigitalFile(file("guia.zip", "application/zip", Buffer.from("nozip")))).toThrow();
    expect(() => validateDigitalFile(file("guia.pdf", "application/zip", Buffer.from("%PDF-1.4")))).toThrow();
    expect(() => validateDigitalFile(file("notas.txt", "text/plain", Buffer.from([0, 1, 2])))).toThrow();
    expect(() => validateDigitalFile(file("programa.exe", "application/pdf", Buffer.from("%PDF-1.4")))).toThrow();
  });
});
