import { type Request, type Response } from "express";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveSiteScope } from "../cms/scope.js";
import { getActor, getParam } from "../cms/cms.utils.js";
import { sha256 } from "../commerce/commerce.tokens.js";
import * as service from "./payments.service.js";
import { createPaymentSchema, paymentListQuerySchema, providerConfigSchema } from "./payments.schemas.js";

async function adminScope(req: Request) {
  return resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
}
async function publicScope(siteKey: string) {
  const key = siteKey.trim().toLowerCase();
  const site = await prisma.site.findFirst({ where: { OR: [{ id: siteKey }, { slug: key }, { domain: key }] }, include: { tenant: true } });
  if (!site || site.status !== "ACTIVE" || site.tenant.status === "SUSPENDED") throw new AppError(404, "SITE_NOT_FOUND", "Sitio no encontrado");
  return { tenantId: site.tenantId, siteId: site.id };
}
function orderToken(req: Request): string {
  const header = req.headers["x-order-token"];
  const token = typeof header === "string" ? header.trim() : "";
  if (!token) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  return token;
}
async function resolveOrderByToken(siteKey: string, orderNumber: string, token: string) {
  const scope = await publicScope(siteKey);
  const order = await prisma.order.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, orderNumber, publicTokenHash: sha256(token) } });
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Pedido no encontrado");
  return { scope, order };
}

export async function adminProviders(req: Request, res: Response) { res.json(await service.listPaymentProviders(await adminScope(req))); }
export async function adminUpsertConfig(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await adminScope(req);
  const input = providerConfigSchema.parse(req.body);
  const id = typeof req.params.id === "string" && req.params.id !== "new" ? req.params.id : undefined;
  res.status(id ? 200 : 201).json(await service.upsertPaymentConfig(scope, actor.id, input, id));
}
export async function adminTestConfig(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await adminScope(req);
  res.json(await service.testPaymentConfigConnection(scope, actor.id, getParam(req, "id")));
}
export async function adminConfigHistory(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.json({ data: await service.getPaymentConfigHistory(scope, getParam(req, "id")) });
}
export async function adminListPayments(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.json(await service.listAdminPayments(scope, paymentListQuerySchema.parse(req.query)));
}
export async function adminGetPayment(req: Request, res: Response) {
  res.json(await service.getAdminPayment(await adminScope(req), getParam(req, "id")));
}
export async function adminReconcile(req: Request, res: Response) {
  const actor = getActor(req);
  res.json(await service.reconcilePayment(await adminScope(req), actor.id, getParam(req, "id")));
}
export async function adminReconciliation(req: Request, res: Response) { res.json(await service.listReconciliation(await adminScope(req))); }
export async function adminReconcileCheckoutSessions(req: Request, res: Response) {
  const scope = await adminScope(req);
  const { reconcileApprovedCheckoutSessions } = await import("../commerce/checkout-session.service.js");
  res.json(await reconcileApprovedCheckoutSessions(scope));
}

export async function publicPaymentMethods(req: Request, res: Response) {
  const { scope, order } = await resolveOrderByToken(getParam(req, "siteKey"), getParam(req, "orderNumber"), orderToken(req));
  if (order.status !== "PENDING_PAYMENT" || order.paymentStatus === "PAID") { res.setHeader("Cache-Control", "private, no-store"); res.json({ methods: [], payable: false, reason: "ORDER_NOT_PAYABLE" }); return; }
  const methods = await service.listAvailablePaymentMethods(scope);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ methods, payable: methods.length > 0 });
}
export async function publicCreatePayment(req: Request, res: Response) {
  const { scope, order } = await resolveOrderByToken(getParam(req, "siteKey"), getParam(req, "orderNumber"), orderToken(req));
  const headerKey = req.headers["idempotency-key"];
  const body = { ...(req.body ?? {}) } as Record<string, unknown>;
  if (typeof headerKey === "string" && headerKey.trim() && !body.idempotencyKey) body.idempotencyKey = headerKey.trim();
  const input = createPaymentSchema.parse(body);
  const result = await service.createPaymentForOrder(scope, order, input);
  res.status(result.reused ? 200 : 201).json(result);
}
export async function publicGetPayment(req: Request, res: Response) {
  const { scope, order } = await resolveOrderByToken(getParam(req, "siteKey"), getParam(req, "orderNumber"), orderToken(req));
  const payment = await prisma.payment.findFirst({ where: { id: getParam(req, "paymentId"), orderId: order.id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!payment) throw new AppError(404, "PAYMENT_NOT_FOUND", "Pago no encontrado");
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await service.getAdminPayment(scope, payment.id));
}
export async function publicSimulateSandboxPayment(req: Request, res: Response) {
  const { scope, order } = await resolveOrderByToken(getParam(req, "siteKey"), getParam(req, "orderNumber"), orderToken(req));
  const outcomeRaw = typeof req.body?.outcome === "string" ? req.body.outcome : "approved";
  const outcome = ["approved", "failed", "cancelled", "expired"].includes(outcomeRaw) ? (outcomeRaw as "approved" | "failed" | "cancelled" | "expired") : "approved";
  res.json(await service.simulateSandboxPayment(scope, order, getParam(req, "paymentId"), outcome));
}
export async function webhook(req: Request, res: Response) {
  const rawBody = typeof (req as Request & { rawBody?: string }).rawBody === "string" ? (req as Request & { rawBody?: string }).rawBody! : JSON.stringify(req.body ?? {});
  const headers: Record<string, string | string[] | undefined> = {};
  for (const key of ["content-type", "user-agent", "x-sandbox-signature", "x-sandbox-timestamp"]) headers[key] = req.headers[key];
  const result = await service.processPaymentWebhook(getParam(req, "provider"), getParam(req, "configId"), rawBody, headers);
  res.json(result);
}
