import { describe, expect, it } from "vitest";
import { productHasUnpublishedChanges } from "../src/modules/commerce/commerce.service.js";

function productRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "Travel Guide - New York",
    slug: "travel-guide-new-york",
    sku: "TG-NYC-001",
    type: "DIGITAL",
    shortDescription: "Guía",
    description: "Guía completa",
    primaryImageId: null,
    priceCents: 999,
    compareAtPriceCents: null,
    currency: "USD",
    taxConfig: null,
    availability: "AVAILABLE",
    visible: true,
    featured: true,
    sortOrder: 0,
    attributes: { format: "PDF", includes: ["Mapa"] },
    seo: null,
    status: "PUBLISHED",
    publishedData: null,
    categories: [
      { categoryId: "cat-a", category: { id: "cat-a", name: "Travel Guides", slug: "travel-guides", status: "PUBLISHED" } },
      { categoryId: "cat-b", category: { id: "cat-b", name: "Essentials", slug: "travel-essentials", status: "PUBLISHED" } },
    ],
    images: [{ mediaAssetId: "m1", altText: "Portada", position: 0 }],
    variants: [],
    relatedFrom: [{ relatedProductId: "p2" }],
    ...overrides,
  } as never;
}

const matchingPublished = {
  id: "p1",
  name: "Travel Guide - New York",
  slug: "travel-guide-new-york",
  sku: "TG-NYC-001",
  type: "DIGITAL",
  shortDescription: "Guía",
  description: "Guía completa",
  primaryImageId: null,
  priceCents: 999,
  compareAtPriceCents: null,
  currency: "USD",
  taxConfig: null,
  availability: "AVAILABLE",
  visible: true,
  featured: true,
  sortOrder: 0,
  attributes: { includes: ["Mapa"], format: "PDF" },
  seo: null,
  categoryIds: ["cat-b", "cat-a"],
  images: [{ mediaAssetId: "m1", altText: "Portada", position: 0 }],
  variants: [],
  relatedProductIds: ["p2"],
};

describe("INC-10 — comparación borrador vs snapshot publicado", () => {
  it("no marca cambios pendientes cuando solo difieren orden de categorías/claves de atributos", () => {
    const p = productRecord({ publishedData: matchingPublished });
    expect(productHasUnpublishedChanges(p)).toBe(false);
  });

  it("marca cambios pendientes cuando cambia precio, nombre o categorías", () => {
    expect(productHasUnpublishedChanges(productRecord({ priceCents: 1099, publishedData: matchingPublished }))).toBe(true);
    expect(productHasUnpublishedChanges(productRecord({ name: "Otro", publishedData: matchingPublished }))).toBe(true);
    expect(productHasUnpublishedChanges(productRecord({ categories: [{ categoryId: "cat-a", category: { id: "cat-a", name: "Travel Guides", slug: "travel-guides", status: "PUBLISHED" } }], publishedData: matchingPublished }))).toBe(true);
  });

  it("marca pendiente si no está publicado o no tiene snapshot", () => {
    expect(productHasUnpublishedChanges(productRecord({ status: "DRAFT", publishedData: matchingPublished }))).toBe(true);
    expect(productHasUnpublishedChanges(productRecord({ publishedData: null }))).toBe(true);
  });
});
