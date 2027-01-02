import { type Request, type Response } from "express";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveSiteScope } from "../cms/scope.js";
import { getActor, getParam } from "../cms/cms.utils.js";
import * as cartService from "./commerce.cart.service.js";
import * as ordersService from "./commerce.orders.service.js";
import * as checkoutSessionService from "./checkout-session.service.js";
import { cartAddSchema, cartUpdateSchema, checkoutSchema, customerLoginSchema, customerRegisterSchema, adminListQuerySchema } from "./commerce.schemas.js";
import { verifyCustomerToken, type CustomerActor } from "./commerce.orders.service.js";

async function publicScope(siteKey: string) {
  const key = siteKey.trim().toLowerCase();
  const site = await prisma.site.findFirst({ where: { OR: [{ id: siteKey }, { slug: key }, { domain: key }] }, include: { tenant: true } });
  if (!site || site.status !== "ACTIVE" || site.tenant.status === "SUSPENDED") throw new AppError(404, "SITE_NOT_FOUND", "Sitio no encontrado");
  return { tenantId: site.tenantId, siteId: site.id, site };
}
async function adminScope(req: Request) {
  return resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
}
async function customerFromRequest(req: Request): Promise<CustomerActor | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  try {
    const token = header.slice(7).trim();
    // Un token administrativo no es válido para consumidores.
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { aud?: string };
    if (payload.aud !== "customer") return null;
    const actor = verifyCustomerToken(token);
    const customer = await prisma.customer.findFirst({ where: { id: actor.id, tenantId: actor.tenantId, siteId: actor.siteId }, select: { id: true, accountStatus: true, sessionVersion: true } });
    if (!customer || customer.accountStatus !== "ACTIVE") return null;
    if ((actor.sessionVersion ?? 0) !== customer.sessionVersion) return null;
    return { ...actor, sessionVersion: customer.sessionVersion };
  } catch { return null; }
}
function assertCustomerScope(customer: CustomerActor | null, scope: { tenantId: string; siteId: string }) {
  if (customer && (customer.tenantId !== scope.tenantId || customer.siteId !== scope.siteId)) throw new AppError(401, "INVALID_TOKEN", "La sesión del cliente no pertenece a este sitio");
}
function cartTokenFrom(req: Request): string | undefined {
  const header = req.headers["x-cart-token"];
  if (typeof header === "string" && header.trim()) return header.trim();
  const bodyToken = (req.body as { cartToken?: unknown } | undefined)?.cartToken;
  return typeof bodyToken === "string" && bodyToken.trim() ? bodyToken.trim() : undefined;
}
async function resolveCart(req: Request, create: boolean) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  assertCustomerScope(customer, scope);
  const token = cartTokenFrom(req);
  const resolved = await cartService.resolveCartByToken(scope, token, create, customer?.id ?? null);
  if (!resolved) throw new AppError(404, "CART_NOT_FOUND", "Carrito no encontrado");
  return { scope, cartId: resolved.cartId, token: resolved.token, customer };
}

export async function createCart(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  assertCustomerScope(customer, scope);
  if (customer) { const r = await cartService.resolveCartByToken(scope, cartTokenFrom(req), true, customer.id); res.status(201).json(await cartService.serializeCart(scope, r!.cartId)); return; }
  res.status(201).json(await cartService.createGuestCart(scope));
}
export async function getCart(req: Request, res: Response) {
  const { scope, cartId, token } = await resolveCart(req, false);
  res.json({ ...(await cartService.serializeCart(scope, cartId)), token });
}
export async function addItem(req: Request, res: Response) {
  const { scope, cartId, token } = await resolveCart(req, true);
  const input = cartAddSchema.parse(req.body);
  res.status(201).json({ ...(await cartService.addCartItem(scope, cartId, input)), token });
}
export async function updateItem(req: Request, res: Response) {
  const { scope, cartId, token } = await resolveCart(req, false);
  const { quantity } = cartUpdateSchema.parse(req.body);
  res.json({ ...(await cartService.updateCartItem(scope, cartId, getParam(req, "itemId"), quantity)), token });
}
export async function removeItem(req: Request, res: Response) {
  const { scope, cartId, token } = await resolveCart(req, false);
  res.json({ ...(await cartService.removeCartItem(scope, cartId, getParam(req, "itemId"))), token });
}
export async function clearCart(req: Request, res: Response) {
  const { scope, cartId, token } = await resolveCart(req, false);
  res.json({ ...(await cartService.clearCart(scope, cartId)), token });
}
export async function validateCart(req: Request, res: Response) {
  const { scope, cartId, token } = await resolveCart(req, false);
  res.json({ ...(await cartService.serializeCart(scope, cartId)), token });
}
export async function mergeCart(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  if (!customer) throw new AppError(401, "CUSTOMER_AUTH_REQUIRED", "Inicia sesión como cliente para combinar tu carrito");
  assertCustomerScope(customer, scope);
  const token = cartTokenFrom(req);
  if (!token) throw new AppError(400, "CART_TOKEN_REQUIRED", "Falta el token del carrito de invitado");
  res.json(await cartService.mergeGuestCart(scope, customer.id, token));
}
export async function checkout(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  assertCustomerScope(customer, scope);
  const input = checkoutSchema.parse(req.body);
  if (input.billing === undefined) input.billing = {};
  const order = await ordersService.createOrder(scope, input, { customerId: customer?.id ?? null, cartToken: cartTokenFrom(req) });
  res.status(201).json(order);
}
export async function getPublicOrder(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const header = req.headers["x-order-token"];
  const token = typeof header === "string" ? header : undefined;
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await ordersService.getPublicOrder(scope, getParam(req, "orderNumber"), token));
}
export async function listMyOrders(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  if (!customer) throw new AppError(401, "CUSTOMER_AUTH_REQUIRED", "Inicia sesión como cliente");
  assertCustomerScope(customer, scope);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ data: await ordersService.listCustomerOrders(scope, customer.id) });
}
export async function registerCustomer(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  res.status(201).json(await ordersService.registerCustomer(scope, customerRegisterSchema.parse(req.body)));
}
export async function loginCustomer(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const input = customerLoginSchema.parse(req.body);
  res.json(await ordersService.loginCustomer(scope, input));
}
export async function recoverCustomer(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
  if (!email) throw new AppError(400, "EMAIL_REQUIRED", "Indica tu correo electrónico");
  res.status(202).json(await ordersService.requestPasswordRecovery(scope, email));
}

export async function adminListOrders(req: Request, res: Response) {
  const scope = await adminScope(req);
  const q = adminListQuerySchema.parse(req.query);
  res.json(await ordersService.listAdminOrders(scope, q));
}
export async function adminGetOrder(req: Request, res: Response) {
  const scope = await adminScope(req);
  const order = await ordersService.getAdminOrder(scope, getParam(req, "id"));
  const { listOrderFulfillment } = await import("./fulfillment.service.js");
  res.json({ ...order, digitalFulfillment: await listOrderFulfillment(scope.tenantId, scope.siteId, order.id) });
}
export async function adminCancelOrder(req: Request, res: Response) {
  const actor = getActor(req);
  res.json(await ordersService.cancelAdminOrder(await adminScope(req), actor.id, getParam(req, "id"), typeof req.body?.note === "string" ? req.body.note : undefined));
}
export async function adminListCustomers(req: Request, res: Response) {
  const q = adminListQuerySchema.parse(req.query);
  res.json(await ordersService.listAdminCustomers(await adminScope(req), q));
}
export async function adminGetCustomer(req: Request, res: Response) {
  res.json(await ordersService.getAdminCustomer(await adminScope(req), getParam(req, "id")));
}

function checkoutTokenFrom(req: Request): string | undefined {
  const header = req.headers["x-checkout-token"];
  if (typeof header === "string" && header.trim()) return header.trim();
  const bodyToken = (req.body as { checkoutToken?: unknown } | undefined)?.checkoutToken;
  return typeof bodyToken === "string" && bodyToken.trim() ? bodyToken.trim() : undefined;
}

export async function createCheckoutSession(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  assertCustomerScope(customer, scope);
  const input = checkoutSchema.parse(req.body);
  if (input.billing === undefined) input.billing = {};
  const result = await checkoutSessionService.createCheckoutSession(scope, {
    ...input,
    termsAccepted: input.acceptedTerms,
  }, {
    customerId: customer?.id ?? null,
    cartToken: cartTokenFrom(req),
    clientIp: req.ip || req.socket.remoteAddress || undefined,
  });
  res.status(201).json(result);
}

export async function getCheckoutSession(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  assertCustomerScope(customer, scope);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await checkoutSessionService.getCheckoutSession(scope, checkoutTokenFrom(req)));
}

export async function verifyCheckoutSession(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  assertCustomerScope(customer, scope);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await checkoutSessionService.verifyCheckoutSession(scope, checkoutTokenFrom(req)));
}

export async function retryCheckoutSession(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  assertCustomerScope(customer, scope);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await checkoutSessionService.retryCheckoutSession(scope, checkoutTokenFrom(req), req.ip || req.socket.remoteAddress || undefined));
}

export async function simulateSandboxCheckout(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await customerFromRequest(req);
  assertCustomerScope(customer, scope);
  const outcome = (req.body as { outcome?: unknown } | undefined)?.outcome;
  if (outcome !== "approved" && outcome !== "rejected" && outcome !== "pending") throw new AppError(400, "INVALID_SANDBOX_OUTCOME", "Resultado Sandbox inválido");
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await checkoutSessionService.simulateSandboxCheckoutPayment(scope, checkoutTokenFrom(req), outcome));
}
