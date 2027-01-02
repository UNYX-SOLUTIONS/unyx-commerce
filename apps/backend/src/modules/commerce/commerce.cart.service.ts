import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { isDevTestBlocked } from "../../config/environment.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "../cms/scope.js";
import { publicProductRecord } from "./commerce.service.js";
import { computeCartState, type CartProductContext, type CartSummary } from "./commerce.checkout.js";
import { generateOpaqueToken, sha256 } from "./commerce.tokens.js";

const CART_TTL_MS = 1000 * 60 * 60 * 24 * 30;
type Db = Pick<Prisma.TransactionClient, "product" | "mediaAsset" | "digitalAsset">;

export async function buildCartContexts(scope: SiteScope, productIds: string[], db: Db = prisma): Promise<Map<string, CartProductContext>> {
  const unique = [...new Set(productIds)];
  const map = new Map<string, CartProductContext>();
  if (unique.length === 0) return map;
  const products = await db.product.findMany({ where: { id: { in: unique }, tenantId: scope.tenantId, siteId: scope.siteId, status: "PUBLISHED" } });
  const mediaIds = products.map((p) => p.primaryImageId).filter((id): id is string => Boolean(id));
  const mediaRows = mediaIds.length ? await db.mediaAsset.findMany({ where: { id: { in: mediaIds }, tenantId: scope.tenantId, siteId: scope.siteId }, select: { id: true, fileName: true } }) : [];
  const mediaUrl = new Map(mediaRows.map((m) => [m.id, `/api/uploads/${scope.tenantId}/${scope.siteId}/${m.fileName}`]));
  const assets = unique.length ? await db.digitalAsset.findMany({ where: { productId: { in: unique }, tenantId: scope.tenantId, siteId: scope.siteId, active: true }, orderBy: { version: "desc" } }) : [];
  const activeAsset = new Map<string, { id: string; version: number }>();
  for (const a of assets) if (!activeAsset.has(a.productId)) activeAsset.set(a.productId, { id: a.id, version: a.version });
  for (const product of products) {
    const published = publicProductRecord(product);
    const active = activeAsset.get(product.id);
    map.set(product.id, {
      product, published,
      imageUrl: product.primaryImageId ? mediaUrl.get(product.primaryImageId) ?? null : null,
      digital: active ? { assetId: active.id, version: active.version } : null,
      activeDigitalExists: Boolean(active),
    });
  }
  return map;
}

async function expireOldCarts(scope: SiteScope) {
  await prisma.cart.updateMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "ACTIVE", expiresAt: { lt: new Date() } }, data: { status: "ABANDONED" } });
}

async function loadCart(scope: SiteScope, cartId: string) {
  const cart = await prisma.cart.findFirst({ where: { id: cartId, tenantId: scope.tenantId, siteId: scope.siteId }, include: { items: { orderBy: { createdAt: "asc" } } } });
  if (!cart) throw new AppError(404, "CART_NOT_FOUND", "Carrito no encontrado");
  return cart;
}

export async function serializeCart(scope: SiteScope, cartId: string) {
  const cart = await loadCart(scope, cartId);
  const contexts = await buildCartContexts(scope, cart.items.map((i) => i.productId));
  const summary = computeCartState(cart.items.map((i) => ({ id: i.id, productId: i.productId, variantId: i.variantId, quantity: i.quantity, unitPriceCents: i.unitPriceCents, currency: i.currency })), contexts);
  return { cart: { id: cart.id, status: cart.status, currency: summary.currency, expiresAt: cart.expiresAt.toISOString(), items: summary.lines.map((l) => ({ id: l.cartItemId, ...l })) }, summary };
}

export async function createGuestCart(scope: SiteScope) {
  await expireOldCarts(scope);
  const token = generateOpaqueToken();
  const cart = await prisma.cart.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, guestTokenHash: sha256(token), expiresAt: new Date(Date.now() + CART_TTL_MS) } });
  return { ...(await serializeCart(scope, cart.id)), token };
}

export async function resolveCartByToken(scope: SiteScope, token: string | undefined, createIfMissing: boolean, customerId?: string | null) {
  await expireOldCarts(scope);
  if (customerId) {
    let cart = await prisma.cart.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, customerId, status: "ACTIVE" }, orderBy: { updatedAt: "desc" } });
    if (!cart && createIfMissing) cart = await prisma.cart.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, customerId, expiresAt: new Date(Date.now() + CART_TTL_MS) } });
    if (!cart) return null;
    if (token) await mergeGuestCartInto(scope, token, cart.id);
    return { cartId: cart.id, token: undefined as string | undefined };
  }
  if (token) {
    const cart = await prisma.cart.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, guestTokenHash: sha256(token), status: "ACTIVE" } });
    if (cart && cart.expiresAt > new Date()) return { cartId: cart.id, token };
  }
  if (!createIfMissing) return null;
  const created = await createGuestCart(scope);
  return { cartId: created.cart.id, token: created.token };
}

async function mergeGuestCartInto(scope: SiteScope, token: string, customerCartId: string) {
  const guest = await prisma.cart.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, guestTokenHash: sha256(token), status: "ACTIVE" }, include: { items: true } });
  if (!guest || guest.id === customerCartId) return;
  await prisma.$transaction(async (tx) => {
    for (const item of guest.items) {
      const existing = await tx.cartItem.findFirst({ where: { cartId: customerCartId, productId: item.productId, variantId: item.variantId } });
      if (existing) await tx.cartItem.update({ where: { id: existing.id }, data: { quantity: Math.min(99, existing.quantity + item.quantity) } });
      else await tx.cartItem.create({ data: { cartId: customerCartId, tenantId: scope.tenantId, siteId: scope.siteId, productId: item.productId, variantId: item.variantId, quantity: item.quantity, unitPriceCents: item.unitPriceCents, currency: item.currency } });
    }
    await tx.cart.update({ where: { id: guest.id }, data: { status: "CONVERTED" } });
  });
}

export async function addCartItem(scope: SiteScope, cartId: string, input: { productId: string; variantId?: string | null; quantity: number }) {
  const cart = await loadCart(scope, cartId);
  if (cart.status !== "ACTIVE") throw new AppError(409, "CART_INACTIVE", "El carrito ya no está activo");
  const contexts = await buildCartContexts(scope, [input.productId]);
  const ctx = contexts.get(input.productId);
  if (!ctx) throw new AppError(404, "PRODUCT_NOT_AVAILABLE", "El producto no existe o no está publicado en este sitio");
  if (isDevTestBlocked(ctx.product.attributes)) throw new AppError(404, "PRODUCT_NOT_AVAILABLE", "El producto no existe o no está publicado en este sitio");
  const pub = ctx.published as Record<string, unknown>;
  const availability = pub.availability as string;
  if (availability === "COMING_SOON" || availability === "OUT_OF_STOCK" || availability === "UNAVAILABLE") throw new AppError(409, "PRODUCT_NOT_PURCHASABLE", "El producto no está disponible para compra");
  const offer = computeCartState([{ id: "tmp", productId: input.productId, variantId: input.variantId ?? null, quantity: input.quantity }], contexts);
  const blocking = offer.issues.find((i) => !["DIGITAL_ASSET_PENDING", "PHYSICAL_FULFILLMENT_NOT_IMPLEMENTED", "TAX_CONFIG_INCOMPLETE"].includes(i.code));
  if (blocking) throw new AppError(409, "PRODUCT_NOT_PURCHASABLE", blocking.message);
  if (ctx.product.type === "DIGITAL") {
    const max = typeof (pub.attributes as Record<string, unknown> | undefined)?.maxPerOrder === "number" ? Number((pub.attributes as Record<string, unknown>).maxPerOrder) : 1;
    if (input.quantity > max) throw new AppError(400, "QUANTITY_EXCEEDED", `Máximo ${max} unidad(es) para este producto digital`);
  }
  const currency = String(pub.currency ?? "USD");
  const existing = await prisma.cartItem.findFirst({ where: { cartId, productId: input.productId, variantId: input.variantId ?? null } });
  const newQty = (existing?.quantity ?? 0) + input.quantity;
  if (ctx.product.type === "DIGITAL") {
    const max = typeof (pub.attributes as Record<string, unknown> | undefined)?.maxPerOrder === "number" ? Number((pub.attributes as Record<string, unknown>).maxPerOrder) : 1;
    if (newQty > max) throw new AppError(400, "QUANTITY_EXCEEDED", `Máximo ${max} unidad(es) para este producto digital`);
  }
  const unit = typeof pub.priceCents === "number" ? pub.priceCents : null;
  if (existing) await prisma.cartItem.update({ where: { id: existing.id }, data: { quantity: newQty, unitPriceCents: unit, currency } });
  else await prisma.cartItem.create({ data: { cartId, tenantId: scope.tenantId, siteId: scope.siteId, productId: input.productId, variantId: input.variantId ?? null, quantity: input.quantity, unitPriceCents: unit, currency } });
  await prisma.cart.update({ where: { id: cartId }, data: { currency, expiresAt: new Date(Date.now() + CART_TTL_MS) } });
  return serializeCart(scope, cartId);
}

export async function updateCartItem(scope: SiteScope, cartId: string, itemId: string, quantity: number) {
  const item = await prisma.cartItem.findFirst({ where: { id: itemId, cartId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!item) throw new AppError(404, "CART_ITEM_NOT_FOUND", "Artículo no encontrado en el carrito");
  const contexts = await buildCartContexts(scope, [item.productId]);
  const ctx = contexts.get(item.productId);
  if (!ctx) throw new AppError(404, "PRODUCT_NOT_AVAILABLE", "El producto ya no está publicado");
  const pub = ctx.published as Record<string, unknown>;
  if (ctx.product.type === "DIGITAL") {
    const max = typeof (pub.attributes as Record<string, unknown> | undefined)?.maxPerOrder === "number" ? Number((pub.attributes as Record<string, unknown>).maxPerOrder) : 1;
    if (quantity > max) throw new AppError(400, "QUANTITY_EXCEEDED", `Máximo ${max} unidad(es)`);
  }
  await prisma.cartItem.update({ where: { id: item.id }, data: { quantity } });
  return serializeCart(scope, cartId);
}

export async function removeCartItem(scope: SiteScope, cartId: string, itemId: string) {
  const item = await prisma.cartItem.findFirst({ where: { id: itemId, cartId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!item) throw new AppError(404, "CART_ITEM_NOT_FOUND", "Artículo no encontrado en el carrito");
  await prisma.cartItem.delete({ where: { id: item.id } });
  return serializeCart(scope, cartId);
}

export async function clearCart(scope: SiteScope, cartId: string) {
  await prisma.cartItem.deleteMany({ where: { cartId, tenantId: scope.tenantId, siteId: scope.siteId } });
  return serializeCart(scope, cartId);
}

export async function mergeGuestCart(scope: SiteScope, customerId: string, token: string) {
  const resolved = await resolveCartByToken(scope, token, true, customerId);
  if (!resolved) throw new AppError(400, "INVALID_CART_TOKEN", "Carrito de invitado inválido");
  return serializeCart(scope, resolved.cartId);
}

export function emptySummary(): CartSummary {
 return { currency: "USD", subtotalCents: 0, discountCents: 0, taxCents: 0, totalCents: 0, itemCount: 0, lines: [], issues: [], priceChanged: false, canCheckout: false, base0Cents: 0, baseImpCents: 0, ivaCents: 0, taxIncluded: false };
}
