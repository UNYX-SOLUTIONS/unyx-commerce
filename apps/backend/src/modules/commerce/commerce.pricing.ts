export type OfferAvailability = "AVAILABLE" | "COMING_SOON" | "OUT_OF_STOCK" | "UNAVAILABLE";

export interface ProductOfferSource {
  id: string;
  status: string;
  visible: boolean;
  availability: OfferAvailability;
  priceCents: number | null;
  compareAtPriceCents: number | null;
  currency: string;
  type: string;
  taxConfig?: unknown;
}

export interface ProductOffer {
  productId: string;
  purchasable: boolean;
  reason: string | null;
  unitPriceCents: number | null;
  compareAtPriceCents: number | null;
  currency: string;
  availability: OfferAvailability;
  taxConfig: unknown;
  pricePending: boolean;
}

/**
 * Contrato comercial único para el futuro checkout. El precio del navegador
 * nunca es fuente de verdad: se evalúa siempre contra el catálogo publicado.
 */
export function evaluateProductOffer(product: ProductOfferSource): ProductOffer {
  const pricePending = product.priceCents === null || product.priceCents === undefined;
  const base: ProductOffer = {
    productId: product.id,
    purchasable: false,
    reason: null,
    unitPriceCents: product.priceCents,
    compareAtPriceCents: product.compareAtPriceCents,
    currency: product.currency,
    availability: product.availability,
    taxConfig: product.taxConfig ?? null,
    pricePending,
  };
  if (product.status !== "PUBLISHED") return { ...base, reason: "NOT_PUBLISHED" };
  if (!product.visible) return { ...base, reason: "HIDDEN" };
  if (product.availability === "COMING_SOON") return { ...base, reason: "COMING_SOON" };
  if (product.availability === "OUT_OF_STOCK") return { ...base, reason: "OUT_OF_STOCK" };
  if (product.availability === "UNAVAILABLE") return { ...base, reason: "UNAVAILABLE" };
  if (pricePending) return { ...base, reason: "PRICE_PENDING" };
  if (product.priceCents !== null && product.priceCents < 0) return { ...base, reason: "INVALID_PRICE" };
  if (!/^[A-Za-z]{3}$/.test(product.currency)) return { ...base, reason: "INVALID_CURRENCY" };
  if (product.compareAtPriceCents !== null && product.priceCents !== null && product.compareAtPriceCents <= product.priceCents) {
    return { ...base, reason: "INVALID_PROMOTIONAL_PRICE" };
  }
  return { ...base, purchasable: true, reason: null };
}
