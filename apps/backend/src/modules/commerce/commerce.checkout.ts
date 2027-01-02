import type { Product } from "@prisma/client";
import { evaluateProductOffer } from "./commerce.pricing.js";
import { computeLineTax } from "./commerce.tax.js";
import { publicProductRecord } from "./commerce.service.js";

export interface CartLineInput { id: string; productId: string; variantId?: string | null; quantity: number; unitPriceCents?: number | null; currency?: string }
export interface CartIssue { code: string; message: string; productId?: string }
export interface ComputedLine {
  cartItemId: string; productId: string; variantId: string | null; quantity: number;
  productName: string; productType: string; sku: string | null; imageUrl: string | null;
  unitPriceCents: number | null; currency: string; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number;
  taxConfig: unknown; base0Cents: number; baseImpCents: number; ivaCents: number; digitalAssetId: string | null; digitalAssetVersion: number | null; issues: CartIssue[]; priceChanged: boolean;
}
export interface CartSummary {
  currency: string; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number;
  itemCount: number; lines: ComputedLine[]; issues: CartIssue[]; priceChanged: boolean; canCheckout: boolean;
  base0Cents: number; baseImpCents: number; ivaCents: number; taxIncluded: boolean;
}

export interface DigitalInfo { assetId: string; version: number }
export interface CartProductContext {
  product: Product;
  published: ReturnType<typeof publicProductRecord>;
  imageUrl: string | null;
  digital: DigitalInfo | null;
  activeDigitalExists: boolean;
}

export function computeTax(subtotalCents: number, taxConfig: unknown): { taxCents: number; totalCents: number; issue: string | null } {
  const breakdown = computeLineTax(subtotalCents, taxConfig);
  return { taxCents: breakdown.taxCents, totalCents: breakdown.totalCents, issue: breakdown.issue };
}

export function computeCartState(lines: CartLineInput[], contexts: Map<string, CartProductContext>): CartSummary {
  const computed: ComputedLine[] = [];
  const allIssues: CartIssue[] = [];
  let currency = "USD";
  let priceChanged = false;
  for (const line of lines) {
    const ctx = contexts.get(line.productId);
    const issues: CartIssue[] = [];
    if (!ctx) {
      issues.push({ code: "PRODUCT_NOT_AVAILABLE", message: "El producto ya no está disponible.", productId: line.productId });
      computed.push({ cartItemId: line.id, productId: line.productId, variantId: line.variantId ?? null, quantity: line.quantity, productName: "Producto no disponible", productType: "DIGITAL", sku: null, imageUrl: null, unitPriceCents: null, currency, subtotalCents: 0, discountCents: 0, taxCents: 0, totalCents: 0, taxConfig: null, base0Cents: 0, baseImpCents: 0, ivaCents: 0, digitalAssetId: null, digitalAssetVersion: null, issues, priceChanged: false });
      allIssues.push(...issues);
      continue;
    }
    const { product, published, imageUrl, digital, activeDigitalExists } = ctx;
    const pub = published as Record<string, unknown>;
    const availability = pub.availability as "AVAILABLE" | "COMING_SOON" | "OUT_OF_STOCK" | "UNAVAILABLE";
    const priceCents = typeof pub.priceCents === "number" ? pub.priceCents : null;
    const compare = typeof pub.compareAtPriceCents === "number" ? pub.compareAtPriceCents : null;
    const currencyVal = typeof pub.currency === "string" ? pub.currency : product.currency;
    const variants = (pub.variants as Array<{ id?: string; priceCents?: number | null; stock?: number | null }> | undefined) ?? [];
    let unitPriceCents = priceCents;
    let effectiveProduct = { ...pub } as Record<string, unknown>;
    if (line.variantId) {
      const variant = variants.find((v) => v.id === line.variantId);
      if (!variant) issues.push({ code: "INVALID_VARIANT", message: "La variante seleccionada ya no es válida.", productId: line.productId });
      else if (typeof variant.priceCents === "number") { unitPriceCents = variant.priceCents; effectiveProduct = { ...effectiveProduct, priceCents: variant.priceCents }; }
      if (variant && typeof variant.stock === "number" && variant.stock < line.quantity) issues.push({ code: "OUT_OF_STOCK", message: "No hay stock suficiente para la variante seleccionada.", productId: line.productId });
    } else if ((pub.variants as unknown[] | undefined)?.length && ["PHYSICAL"].includes(product.type)) {
      issues.push({ code: "VARIANT_REQUIRED", message: "Selecciona una variante para este producto.", productId: line.productId });
    }
    const offer = evaluateProductOffer({ id: product.id, status: "PUBLISHED", visible: pub.visible === true, availability, priceCents: unitPriceCents, compareAtPriceCents: compare, currency: currencyVal, type: product.type, taxConfig: pub.taxConfig });
    if (!offer.purchasable) issues.push({ code: offer.reason ?? "NOT_PURCHASABLE", message: "El producto no está disponible para compra.", productId: line.productId });
    if (product.type === "DIGITAL") {
      const max = typeof (pub.attributes as Record<string, unknown> | undefined)?.maxPerOrder === "number" ? Number((pub.attributes as Record<string, unknown>).maxPerOrder) : 1;
      if (line.quantity > max) issues.push({ code: "QUANTITY_EXCEEDED", message: `Máximo ${max} unidad(es) para este producto digital.`, productId: line.productId });
      if (!activeDigitalExists) issues.push({ code: "DIGITAL_ASSET_PENDING", message: "El archivo digital aún no está disponible; no se puede generar el pedido.", productId: line.productId });
    }
    if (product.type === "BOOKABLE_SERVICE") issues.push({ code: "BOOKING_REQUIRED", message: "Este servicio requiere reservar un horario; la compra directa no está habilitada.", productId: line.productId });
    if (product.type === "PHYSICAL") issues.push({ code: "PHYSICAL_FULFILLMENT_NOT_IMPLEMENTED", message: "Los productos físicos requieren configuración de envío/inventario pendiente.", productId: line.productId });
    const subtotal = (unitPriceCents ?? 0) * line.quantity;
    const discount = 0;
    const tax = computeLineTax(subtotal - discount, pub.taxConfig);
    if (tax.issue) issues.push({ code: tax.issue, message: "La configuración tributaria del producto está incompleta.", productId: line.productId });
    if (line.unitPriceCents != null && unitPriceCents != null && line.unitPriceCents !== unitPriceCents) priceChanged = true;
    if (line.currency && line.currency !== currencyVal) priceChanged = true;
    currency = currencyVal;
    const productName = String(pub.name ?? product.name);
    computed.push({
      cartItemId: line.id, productId: product.id, variantId: line.variantId ?? null, quantity: line.quantity,
      productName, productType: product.type, sku: product.sku, imageUrl, unitPriceCents, currency: currencyVal,
      subtotalCents: subtotal, discountCents: discount, taxCents: tax.taxCents, totalCents: tax.totalCents,
      taxConfig: pub.taxConfig ?? null, base0Cents: tax.base0Cents, baseImpCents: tax.baseImpCents, ivaCents: tax.ivaCents,
      digitalAssetId: product.type === "DIGITAL" ? digital?.assetId ?? null : null,
      digitalAssetVersion: product.type === "DIGITAL" ? digital?.version ?? null : null, issues,
      priceChanged: Boolean(line.unitPriceCents != null && unitPriceCents != null && line.unitPriceCents !== unitPriceCents),
    });
    allIssues.push(...issues);
  }
  const subtotalCents = computed.reduce((s, l) => s + l.subtotalCents, 0);
  const discountCents = 0;
  const taxCents = computed.reduce((s, l) => s + l.taxCents, 0);
  const totalCents = computed.reduce((s, l) => s + l.totalCents, 0);
  const base0Cents = computed.reduce((s, l) => s + l.base0Cents, 0);
  const baseImpCents = computed.reduce((s, l) => s + l.baseImpCents, 0);
  const ivaCents = computed.reduce((s, l) => s + l.ivaCents, 0);
  const taxableLines = computed.filter((l) => l.taxCents > 0 || l.baseImpCents > 0);
  const taxIncluded = taxableLines.length > 0 && taxableLines.every((l) => {
    const cfg = l.taxConfig && typeof l.taxConfig === "object" ? l.taxConfig as Record<string, unknown> : null;
    return cfg?.pricesIncludeTax === true || l.taxCents === 0;
  }) && subtotalCents - discountCents === totalCents;
  return { currency, subtotalCents, discountCents, taxCents, totalCents, itemCount: computed.reduce((s, l) => s + l.quantity, 0), lines: computed, issues: allIssues, priceChanged, canCheckout: lines.length > 0 && allIssues.length === 0 && !priceChanged, base0Cents, baseImpCents, ivaCents, taxIncluded };
}

