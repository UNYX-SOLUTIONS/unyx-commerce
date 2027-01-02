import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { isDevTestBlocked } from "../../config/environment.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "../cms/scope.js";
import { buildCartContexts } from "./commerce.cart.service.js";
import { computeCartState } from "./commerce.checkout.js";
import { deriveOrderAccessToken, sha256 } from "./commerce.tokens.js";

export interface CustomerActor { id: string; email: string; tenantId: string; siteId: string; sessionVersion?: number }
export function signCustomerToken(c: CustomerActor): string {
  return jwt.sign({ sub: c.id, email: c.email, aud: "customer", tenantId: c.tenantId, siteId: c.siteId, sv: c.sessionVersion ?? 0 }, env.JWT_SECRET, { expiresIn: "7d" });
}
export function verifyCustomerToken(token: string): CustomerActor {
  const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
  if (payload.aud !== "customer" || typeof payload.sub !== "string" || typeof payload.siteId !== "string" || typeof payload.tenantId !== "string") throw new AppError(401, "INVALID_TOKEN", "Sesión de cliente inválida");
  return { id: payload.sub, email: String(payload.email ?? ""), tenantId: payload.tenantId, siteId: payload.siteId, sessionVersion: typeof payload.sv === "number" ? payload.sv : 0 };
}

export async function registerCustomer(scope: SiteScope, input: { firstName: string; lastName: string; email: string; password: string; phone: string; marketingOptIn: boolean }) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email } } });
  // Respuesta genérica para no revelar existencia de cuentas ni vincular pedidos invitados automáticamente.
  if (existing) return { message: "Si el correo puede registrarse, recibirás instrucciones de verificación. No se han vinculado pedidos anteriores." };
  const passwordHash = await bcrypt.hash(input.password, 10);
  const created = await prisma.customer.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, email, firstName: input.firstName, lastName: input.lastName, phone: input.phone || null, passwordHash, accountStatus: "ACTIVE", marketingOptIn: input.marketingOptIn } });
  return { message: "Cuenta creada. La verificación de correo queda pendiente de configurar el proveedor de correo.", token: signCustomerToken({ id: created.id, email: created.email, tenantId: scope.tenantId, siteId: scope.siteId, sessionVersion: created.sessionVersion }) };
}

export async function loginCustomer(scope: SiteScope, input: { email: string; password: string }) {
  const customer = await prisma.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email: input.email.trim().toLowerCase() } } });
  const ok = customer?.passwordHash ? await bcrypt.compare(input.password, customer.passwordHash) : false;
  if (!customer || !ok || customer.accountStatus !== "ACTIVE") throw new AppError(401, "INVALID_CREDENTIALS", "Credenciales inválidas");
  await prisma.customer.update({ where: { id: customer.id }, data: { lastActivityAt: new Date() } });
  return { token: signCustomerToken({ id: customer.id, email: customer.email, tenantId: scope.tenantId, siteId: scope.siteId, sessionVersion: customer.sessionVersion }), customer: { id: customer.id, email: customer.email, firstName: customer.firstName, lastName: customer.lastName } };
}
export async function requestPasswordRecovery(scope: SiteScope, email: string) {
  await prisma.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email: email.trim().toLowerCase() } }, select: { id: true } });
  return { message: "Si el correo existe, recibirás instrucciones de recuperación cuando el proveedor de correo esté configurado." };
}

export interface OrderListQuery { search?: string; status?: string; paymentStatus?: string; from?: string; to?: string; sort: string; page: number; pageSize: number }
function orderWhere(scope: SiteScope, q: OrderListQuery): Prisma.OrderWhereInput {
  const where: Prisma.OrderWhereInput = { tenantId: scope.tenantId, siteId: scope.siteId };
  if (q.status) where.status = q.status as never;
  if (q.paymentStatus) where.paymentStatus = q.paymentStatus as never;
  if (q.from || q.to) { where.createdAt = {}; if (q.from) (where.createdAt as Prisma.DateTimeFilter).gte = new Date(q.from); if (q.to) (where.createdAt as Prisma.DateTimeFilter).lte = new Date(q.to); }
  if (q.search) where.OR = [{ orderNumber: { contains: q.search, mode: "insensitive" } }, { customer: { email: { contains: q.search, mode: "insensitive" } } }];
  return where;
}
function orderOrderBy(sort: string): Prisma.OrderOrderByWithRelationInput[] {
  if (sort === "total_desc") return [{ totalCents: "desc" }];
  if (sort === "total_asc") return [{ totalCents: "asc" }];
  if (sort === "name") return [{ orderNumber: "asc" }];
  return [{ createdAt: "desc" }];
}
export function publicOrder(order: Prisma.OrderGetPayload<{ include: { items: true; history: true } }>) {
  return { id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus, fulfillmentStatus: order.fulfillmentStatus, currency: order.currency, subtotalCents: order.subtotalCents, discountCents: order.discountCents, taxCents: order.taxCents, totalCents: order.totalCents, buyer: { firstName: (order.buyer as { firstName?: string }).firstName ?? "", lastName: (order.buyer as { lastName?: string }).lastName ?? "", email: (order.buyer as { email?: string }).email ?? "" }, createdAt: order.createdAt.toISOString(), updatedAt: order.updatedAt.toISOString(), items: order.items.map((i) => ({ id: i.id, productId: i.productId, variantId: i.variantId, productName: i.productName, sku: i.sku, productType: i.productType, imageUrl: i.imageUrl, quantity: i.quantity, unitPriceCents: i.unitPriceCents, subtotalCents: i.subtotalCents, taxCents: i.taxCents, totalCents: i.totalCents, currency: i.currency })) };
}

export async function createOrder(scope: SiteScope, input: { firstName: string; lastName: string; email: string; phone: string; country: string; idType: string; idNumber: string; billing?: Record<string, unknown>; marketingOptIn: boolean; termsVersion: string; expectedTotalCents: number; expectedCurrency: string; idempotencyKey: string }, options: { customerId?: string | null; cartToken?: string }) {
  const email = input.email.trim().toLowerCase();
  let cartId: string | null = null;
  if (options.customerId) {
    const { resolveCartByToken } = await import("./commerce.cart.service.js");
    const resolved = await resolveCartByToken(scope, options.cartToken, false, options.customerId);
    cartId = resolved?.cartId ?? null;
  } else if (options.cartToken) {
    const cart = await prisma.cart.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, guestTokenHash: sha256(options.cartToken), status: "ACTIVE" } });
    cartId = cart?.id ?? null;
  }
  if (!cartId) throw new AppError(404, "CART_EMPTY", "No hay un carrito activo para finalizar la compra");
  const accessToken = deriveOrderAccessToken(scope.siteId, input.idempotencyKey);
  const existingByKey = await prisma.order.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey: input.idempotencyKey } }, include: { items: true, history: true } });
  if (existingByKey) return { order: publicOrder(existingByKey), accessToken };

  const year = new Date().getFullYear();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const cart = await tx.cart.findFirst({ where: { id: cartId!, tenantId: scope.tenantId, siteId: scope.siteId, status: "ACTIVE" }, include: { items: true } });
      if (!cart || cart.items.length === 0) throw new AppError(409, "CART_EMPTY", "El carrito está vacío");
      const contexts = await buildCartContexts(scope, cart.items.map((i) => i.productId), tx);
      if (cart.items.some((item) => isDevTestBlocked(contexts.get(item.productId)?.product.attributes))) {
        throw new AppError(409, "PRODUCT_NOT_AVAILABLE", "Uno de los productos del carrito no está disponible en este entorno");
      }
      const summary = computeCartState(cart.items.map((i) => ({ id: i.id, productId: i.productId, variantId: i.variantId, quantity: i.quantity, unitPriceCents: i.unitPriceCents, currency: i.currency })), contexts);
      if (summary.issues.length > 0) throw new AppError(409, summary.issues[0]!.code, summary.issues[0]!.message);
      if (summary.currency !== input.expectedCurrency.toUpperCase() || summary.totalCents !== input.expectedTotalCents) {
        throw new AppError(409, "CART_PRICE_CHANGED", "Los importes del carrito cambiaron; revisa y confirma nuevamente el resumen");
      }
      let customerId = options.customerId ?? null;
      if (!customerId) {
        let customer = await tx.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email } } });
        if (!customer) {
          customer = await tx.customer.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, email, firstName: input.firstName, lastName: input.lastName, phone: input.phone || null, country: input.country || null, idType: input.idType || null, idNumber: input.idNumber || null, marketingOptIn: input.marketingOptIn, accountStatus: "GUEST", lastActivityAt: new Date() } });
          customerId = customer.id;
        } else if (customer.accountStatus === "GUEST") {
          customer = await tx.customer.update({ where: { id: customer.id }, data: { firstName: input.firstName, lastName: input.lastName, phone: input.phone || null, country: input.country || null, idType: input.idType || null, idNumber: input.idNumber || null, marketingOptIn: input.marketingOptIn, lastActivityAt: new Date() } });
          customerId = customer.id;
        }
        // Cuenta ACTIVE existente: no se vincula automáticamente sin autenticación/verificación.
      }
      const sequence = await tx.orderSequence.upsert({ where: { siteId_year: { siteId: scope.siteId, year } }, update: { lastNumber: { increment: 1 } }, create: { siteId: scope.siteId, year, lastNumber: 1 } });
      const orderNumber = `ORD-${year}-${String(sequence.lastNumber).padStart(6, "0")}`;
      const allNonPhysical = summary.lines.every((l) => l.productType !== "PHYSICAL");
      const order = await tx.order.create({ data: {
        tenantId: scope.tenantId, siteId: scope.siteId, customerId, orderNumber,
        buyer: { firstName: input.firstName, lastName: input.lastName, email, phone: input.phone, country: input.country, idType: input.idType, idNumber: input.idNumber } as Prisma.InputJsonValue,
        billing: (input.billing ?? {}) as Prisma.InputJsonValue, currency: summary.currency,
        subtotalCents: summary.subtotalCents, discountCents: summary.discountCents, taxCents: summary.taxCents, totalCents: summary.totalCents,
        status: "PENDING_PAYMENT", paymentStatus: "PENDING", fulfillmentStatus: allNonPhysical ? "NOT_APPLICABLE" : "PENDING",
        termsVersion: input.termsVersion, termsAcceptedAt: new Date(), marketingOptIn: input.marketingOptIn,
        idempotencyKey: input.idempotencyKey, publicTokenHash: sha256(accessToken),
        items: { create: summary.lines.map((l) => ({ tenantId: scope.tenantId, siteId: scope.siteId, productId: l.productId, variantId: l.variantId, productName: l.productName, sku: l.sku, productType: l.productType as never, imageUrl: l.imageUrl, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0, subtotalCents: l.subtotalCents, discountCents: l.discountCents, taxCents: l.taxCents, totalCents: l.totalCents, currency: l.currency, taxConfig: (l.taxConfig ?? null) as Prisma.InputJsonValue, digitalAssetId: l.digitalAssetId, digitalAssetVersion: l.digitalAssetVersion, metadata: { variantId: l.variantId } as Prisma.InputJsonValue })) },
      } });
      await tx.orderStatusHistory.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, toStatus: "PENDING_PAYMENT", paymentTo: "PENDING", fulfillmentTo: allNonPhysical ? "NOT_APPLICABLE" : "PENDING", note: "Pedido creado; pendiente de pago", changedById: customerId } });
      await tx.orderEvent.create({ data: { orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "ORDER_CREATED", payload: { totalCents: summary.totalCents, currency: summary.currency } as Prisma.InputJsonValue } });
      await tx.outboxEvent.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, aggregateType: "Order", aggregateId: order.id, type: "ORDER_RECEIVED", dedupeKey: `order-received:${order.id}`, payload: { orderId: order.id } as Prisma.InputJsonValue } }).catch(() => undefined);
      await tx.cart.update({ where: { id: cart.id }, data: { status: "CONVERTED" } });
      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true, history: true } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { order: publicOrder(result), accessToken };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (typeof error === "object" && error && "code" in error) {
      const code = String((error as { code?: string }).code);
      if (code === "P2002") {
        const dup = await prisma.order.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey: input.idempotencyKey } }, include: { items: true, history: true } });
        if (dup) return { order: publicOrder(dup), accessToken };
        throw new AppError(409, "ORDER_CONFLICT", "Conflicto al generar el pedido; intenta nuevamente");
      }
      if (code === "P2034") {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const dup = await prisma.order.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey: input.idempotencyKey } }, include: { items: true, history: true } });
          if (dup) return { order: publicOrder(dup), accessToken };
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new AppError(409, "ORDER_CONFLICT", "Conflicto de concurrencia al generar el pedido; intenta nuevamente");
      }
    }
    throw error;
  }
}

export async function getPublicOrder(scope: SiteScope, orderNumber: string, token: string | undefined) {
  if (!token) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  const order = await prisma.order.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, orderNumber, publicTokenHash: sha256(token) }, include: { items: true, history: true } });
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  return publicOrder(order);
}

export async function listCustomerOrders(scope: SiteScope, customerId: string) {
  const orders = await prisma.order.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, customerId }, orderBy: { createdAt: "desc" }, include: { items: true, history: true } });
  return orders.map(publicOrder);
}

export async function listAdminOrders(scope: SiteScope, q: OrderListQuery) {
  const where = orderWhere(scope, q);
  const [data, total, groups, payments] = await Promise.all([
    prisma.order.findMany({ where, orderBy: orderOrderBy(q.sort), skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { items: true, customer: { select: { email: true, firstName: true, lastName: true } } } }),
    prisma.order.count({ where }),
    prisma.order.groupBy({ by: ["status"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true } }),
    prisma.payment.groupBy({ by: ["currency"], where: { tenantId: scope.tenantId, siteId: scope.siteId, environment: "PRODUCTION", status: "PAID" }, _sum: { confirmedAmountCents: true } }),
  ]);
  const paidByCurrency = payments.map((p) => ({ currency: p.currency, totalCents: p._sum.confirmedAmountCents ?? 0 }));
  const stats = { total: 0, PENDING_PAYMENT: 0, CONFIRMED: 0, PROCESSING: 0, COMPLETED: 0, CANCELLED: 0, totalPaidCents: paidByCurrency.reduce((s, x) => s + x.totalCents, 0), paidByCurrency };
  for (const g of groups) { stats[g.status] = g._count._all; stats.total += g._count._all; }
  return { data: data.map((o) => ({ id: o.id, orderNumber: o.orderNumber, createdAt: o.createdAt.toISOString(), customer: o.customer ? { email: o.customer.email, name: `${o.customer.firstName} ${o.customer.lastName}`.trim() } : { email: (o.buyer as { email?: string }).email ?? "", name: `${(o.buyer as { firstName?: string }).firstName ?? ""} ${(o.buyer as { lastName?: string }).lastName ?? ""}`.trim() }, itemCount: o.items.reduce((s, i) => s + i.quantity, 0), totalCents: o.totalCents, currency: o.currency, status: o.status, paymentStatus: o.paymentStatus, fulfillmentStatus: o.fulfillmentStatus })), total, page: q.page, pageSize: q.pageSize, stats };
}

export async function getAdminOrder(scope: SiteScope, id: string) {
  const order = await prisma.order.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId }, include: { items: true, history: { orderBy: { createdAt: "desc" } }, events: { orderBy: { createdAt: "desc" } }, customer: true } });
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  return { id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus, fulfillmentStatus: order.fulfillmentStatus, currency: order.currency, subtotalCents: order.subtotalCents, discountCents: order.discountCents, taxCents: order.taxCents, totalCents: order.totalCents, buyer: order.buyer, billing: order.billing, marketingOptIn: order.marketingOptIn, termsVersion: order.termsVersion, termsAcceptedAt: order.termsAcceptedAt.toISOString(), adminNotes: order.adminNotes, paymentProvider: order.paymentProvider, paymentReference: order.paymentReference, createdAt: order.createdAt.toISOString(), updatedAt: order.updatedAt.toISOString(), cancelledAt: order.cancelledAt?.toISOString() ?? null, customer: order.customer ? { id: order.customer.id, email: order.customer.email, firstName: order.customer.firstName, lastName: order.customer.lastName, phone: order.customer.phone } : null, items: order.items.map((i) => ({ id: i.id, productId: i.productId, variantId: i.variantId, productName: i.productName, sku: i.sku, productType: i.productType, imageUrl: i.imageUrl, quantity: i.quantity, unitPriceCents: i.unitPriceCents, subtotalCents: i.subtotalCents, taxCents: i.taxCents, totalCents: i.totalCents, currency: i.currency, taxConfig: i.taxConfig, digitalAssetId: i.digitalAssetId, digitalAssetVersion: i.digitalAssetVersion })), history: order.history.map((h) => ({ id: h.id, fromStatus: h.fromStatus, toStatus: h.toStatus, paymentFrom: h.paymentFrom, paymentTo: h.paymentTo, fulfillmentFrom: h.fulfillmentFrom, fulfillmentTo: h.fulfillmentTo, note: h.note, createdAt: h.createdAt.toISOString() })), events: order.events.map((e) => ({ id: e.id, type: e.type, payload: e.payload, createdAt: e.createdAt.toISOString() })) };
}

export async function cancelAdminOrder(scope: SiteScope, actorId: string, id: string, note?: string) {
  const order = await prisma.order.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  if (order.status !== "PENDING_PAYMENT") throw new AppError(409, "ORDER_NOT_CANCELLABLE", "Solo se pueden cancelar pedidos pendientes de pago");
  return prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    await tx.orderStatusHistory.create({ data: { orderId: id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: order.status, toStatus: "CANCELLED", note: note?.trim() || "Cancelado por administrador", changedById: actorId } });
    await tx.orderEvent.create({ data: { orderId: id, tenantId: scope.tenantId, siteId: scope.siteId, type: "ORDER_CANCELLED", payload: { note: note ?? null } as Prisma.InputJsonValue } });
    await tx.outboxEvent.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, aggregateType: "Order", aggregateId: id, type: "ORDER_CANCELLED", dedupeKey: `order-cancelled:${id}`, payload: { orderId: id } as Prisma.InputJsonValue } }).catch(() => undefined);
    return { id: updated.id, orderNumber: updated.orderNumber, status: updated.status, cancelledAt: updated.cancelledAt?.toISOString() ?? null };
  });
}

export async function listAdminCustomers(scope: SiteScope, q: OrderListQuery) {
  const where: Prisma.CustomerWhereInput = { tenantId: scope.tenantId, siteId: scope.siteId };
  if (q.search) where.OR = [{ email: { contains: q.search, mode: "insensitive" } }, { firstName: { contains: q.search, mode: "insensitive" } }, { lastName: { contains: q.search, mode: "insensitive" } }, { phone: { contains: q.search, mode: "insensitive" } }];
  if (q.status) where.accountStatus = q.status as never;
  const [customers, total] = await Promise.all([
    prisma.customer.findMany({ where, orderBy: q.sort === "name" ? [{ firstName: "asc" }] : [{ createdAt: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { orders: { select: { status: true, paymentStatus: true, totalCents: true } } } }),
    prisma.customer.count({ where }),
  ]);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000);
  const allForStats = await prisma.customer.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, select: { createdAt: true, orders: { select: { status: true, paymentStatus: true } } } });
  const withOrders = allForStats.filter((c) => c.orders.length > 0).length;
  const recurring = allForStats.filter((c) => c.orders.filter((o) => ["CONFIRMED", "PROCESSING", "COMPLETED"].includes(o.status) || o.paymentStatus === "PAID").length > 1).length;
  return { data: customers.map((c) => ({ id: c.id, firstName: c.firstName, lastName: c.lastName, email: c.email, phone: c.phone, accountStatus: c.accountStatus, marketingOptIn: c.marketingOptIn, createdAt: c.createdAt.toISOString(), lastActivityAt: c.lastActivityAt?.toISOString() ?? null, ordersCount: c.orders.length, totalPaidCents: 0 })), total, page: q.page, pageSize: q.pageSize, stats: { total: allForStats.length, newCustomers: allForStats.filter((c) => c.createdAt >= thirtyDaysAgo).length, withOrders, recurring } };
}

export async function getAdminCustomer(scope: SiteScope, id: string) {
  const customer = await prisma.customer.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId }, include: { orders: { orderBy: { createdAt: "desc" }, include: { items: true, history: true } } } });
  if (!customer) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Cliente no encontrado");
  return { id: customer.id, firstName: customer.firstName, lastName: customer.lastName, email: customer.email, phone: customer.phone, country: customer.country, idType: customer.idType, idNumber: customer.idNumber, accountStatus: customer.accountStatus, emailVerifiedAt: customer.emailVerifiedAt?.toISOString() ?? null, marketingOptIn: customer.marketingOptIn, addresses: customer.addresses, createdAt: customer.createdAt.toISOString(), lastActivityAt: customer.lastActivityAt?.toISOString() ?? null, totalPaidCents: customer.orders.filter((o) => o.paymentStatus === "PAID").reduce((s, o) => s + o.totalCents, 0), orders: customer.orders.map(publicOrder), activity: customer.orders.flatMap((o) => o.history.map((h) => ({ orderNumber: o.orderNumber, toStatus: h.toStatus, note: h.note, createdAt: h.createdAt.toISOString() }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}
