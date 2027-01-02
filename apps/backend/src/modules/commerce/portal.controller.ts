import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { getParam } from "../cms/cms.utils.js";
import { sha256 } from "../commerce/commerce.tokens.js";
import { customerLoginSchema, customerRegisterSchema } from "../commerce/commerce.schemas.js";
import { prepareBuyerGrantDownload, resolveDownloadToken } from "../commerce/fulfillment.service.js";
import { detectFileContentType } from "../../storage/contentType.js";
import { contentDispositionAttachment } from "../../utils/contentDisposition.js";
import * as portal from "../commerce/portal.service.js";
import type { PaymentScope } from "../payments/payments.service.js";

async function publicScope(siteKey: string): Promise<PaymentScope> {
  const key = siteKey.trim().toLowerCase();
  const site = await prisma.site.findFirst({ where: { OR: [{ id: siteKey }, { slug: key }, { domain: key }] }, include: { tenant: true } });
  if (!site || site.status !== "ACTIVE" || site.tenant.status === "SUSPENDED") throw new AppError(404, "SITE_NOT_FOUND", "Sitio no encontrado");
  return { tenantId: site.tenantId, siteId: site.id };
}
function bearer(req: Request): string {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) throw new AppError(401, "CUSTOMER_AUTH_REQUIRED", "Inicia sesión como cliente");
  return h.slice(7).trim();
}
async function customerScope(req: Request) {
  const scope = await publicScope(getParam(req, "siteKey"));
  return { scope, customer: await portal.requirePortalCustomer(scope, bearer(req)) };
}
const verifySchema = z.object({ token: z.string().trim().min(10).max(200) }).strict();
const resetSchema = z.object({ token: z.string().trim().min(10).max(200), password: z.string().min(8).max(200) }).strict();
const recoverSchema = z.object({ email: z.string().trim().email().max(160) }).strict();
const profileSchema = z.object({ firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), phone: z.string().trim().max(40).optional().default(""), marketingOptIn: z.boolean().default(false) }).strict();
const changePwdSchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(8).max(200) }).strict();

export async function register(req: Request, res: Response) { const scope = await publicScope(getParam(req, "siteKey")); res.status(201).json(await portal.portalRegister(scope, customerRegisterSchema.parse(req.body))); }
export async function login(req: Request, res: Response) { const scope = await publicScope(getParam(req, "siteKey")); res.json(await portal.portalLogin(scope, customerLoginSchema.parse(req.body))); }
export async function recover(req: Request, res: Response) { const scope = await publicScope(getParam(req, "siteKey")); res.status(202).json(await portal.portalRecover(scope, recoverSchema.parse(req.body).email)); }
export async function resendVerification(req: Request, res: Response) { const scope = await publicScope(getParam(req, "siteKey")); res.status(202).json(await portal.portalResendVerification(scope, recoverSchema.parse(req.body).email)); }
export async function verifyEmail(req: Request, res: Response) { const scope = await publicScope(getParam(req, "siteKey")); res.json(await portal.portalVerifyEmail(scope, verifySchema.parse(req.body).token)); }
export async function resetPassword(req: Request, res: Response) { const scope = await publicScope(getParam(req, "siteKey")); const input = resetSchema.parse(req.body); res.json(await portal.portalResetPassword(scope, input.token, input.password)); }
export async function account(req: Request, res: Response) { const { scope, customer } = await customerScope(req); res.setHeader("Cache-Control", "private, no-store"); res.json(await portal.portalAccount(scope, customer)); }
export async function updateProfile(req: Request, res: Response) { const { scope, customer } = await customerScope(req); res.json(await portal.portalUpdateProfile(scope, customer, profileSchema.parse(req.body))); }
export async function changePassword(req: Request, res: Response) { const { scope, customer } = await customerScope(req); const input = changePwdSchema.parse(req.body); res.json(await portal.portalChangePassword(scope, customer, input.currentPassword, input.newPassword)); }
export async function grantToken(req: Request, res: Response) { const { scope, customer } = await customerScope(req); res.setHeader("Cache-Control", "private, no-store"); res.json(await portal.portalGrantToken(scope, customer, getParam(req, "grantId"))); }
export async function recoverDownloads(req: Request, res: Response) { const scope = await publicScope(getParam(req, "siteKey")); res.status(202).json(await portal.portalRecoverDownloads(scope, recoverSchema.parse(req.body).email)); }

function downloadToken(req: Request): string {
  const h = req.headers["x-download-token"];
  if (typeof h === "string" && h.trim()) return h.trim();
  const b = req.body?.token;
  return typeof b === "string" ? b.trim() : "";
}
export async function resolveDownload(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const token = downloadToken(req);
  if (!token) throw new AppError(400, "DOWNLOAD_TOKEN_REQUIRED", "Token de descarga requerido");
  const r = await resolveDownloadToken(scope.tenantId, scope.siteId, token);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ grantId: r.grant.id, orderNumber: (await prisma.order.findUnique({ where: { id: r.grant.orderId }, select: { orderNumber: true } }))?.orderNumber ?? null, productName: r.grant.productName, assetVersion: r.grant.assetVersion, environment: r.grant.environment, status: r.grant.status, accessExpiresAt: r.grant.accessExpiresAt?.toISOString() ?? null, maxDownloads: r.grant.maxDownloads, downloadsUsed: r.grant.downloadsUsed, remaining: r.remaining, unlimited: r.unlimited, canDownload: r.canDownload, tokenExpiresAt: r.token.expiresAt.toISOString() });
}
export async function downloadFile(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const token = downloadToken(req);
  if (!token) throw new AppError(400, "DOWNLOAD_TOKEN_REQUIRED", "Token de descarga requerido");
  const file = await prepareBuyerGrantDownload(scope.tenantId, scope.siteId, getParam(req, "grantId"), token, { ipHash: sha256(`${req.ip ?? "unknown"}:${process.env.JWT_SECRET ?? ""}`) });
  try {
    const contentType = await detectFileContentType(file.filePath, file.fileName);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", String(file.sizeBytes));
    res.setHeader("Content-Disposition", contentDispositionAttachment(file.fileName));
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Download-Kind", "buyer");
    const stream = createReadStream(file.filePath);
    try { await pipeline(stream, res); } catch (streamError) { if (!res.headersSent) throw streamError; res.destroy(streamError instanceof Error ? streamError : undefined); }
  } finally {
    await file.cleanup();
  }
}
export async function redownloadByToken(req: Request, res: Response) {
  res.setHeader("Cache-Control", "private, no-store");
  return downloadFile(req, res);
}
export { customerScope };
