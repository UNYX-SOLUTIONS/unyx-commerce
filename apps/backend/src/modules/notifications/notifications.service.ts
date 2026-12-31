import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { PaymentScope } from "../payments/payments.service.js";
import { decryptSecretJson, encryptSecretJson, sanitizeForStorage } from "../payments/payments.crypto.js";
import { createDownloadToken, processPaymentConfirmed } from "../commerce/fulfillment.service.js";
import { formatLocalTime, formatReadableDate } from "../bookings/bookings.time.js";
import { smtpTransport, assertSmtpEnvironmentAllowed, assertSmtpHostAllowed, type SmtpConfigContext } from "./notifications.mail.js";
import { DEFAULT_TEMPLATES, renderEmailTemplate, templateDataSchema, validateTemplateVariables, TEMPLATE_EVENTS } from "./notifications.templates.js";

export async function listTemplates(scope: PaymentScope) {
  const rows = await prisma.notificationTemplate.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { key: "asc" } });
  return rows.map((t) => ({ id: t.id, key: t.key, name: t.name, event: t.event, status: t.status, draftVersion: t.draftVersion, publishedVersion: t.publishedVersion, publishedAt: t.publishedAt?.toISOString() ?? null, updatedAt: t.updatedAt.toISOString(), draft: t.draftData, published: t.publishedData }));
}
export async function getTemplate(scope: PaymentScope, id: string) {
  const t = await prisma.notificationTemplate.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId }, include: { revisions: { orderBy: { version: "desc" }, take: 30 } } });
  if (!t) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Plantilla no encontrada");
  return { id: t.id, key: t.key, name: t.name, event: t.event, status: t.status, draftVersion: t.draftVersion, publishedVersion: t.publishedVersion, draft: templateDataSchema.parse(t.draftData), published: t.publishedData ? templateDataSchema.parse(t.publishedData) : null, revisions: t.revisions.map((r) => ({ id: r.id, version: r.version, action: r.action, createdAt: r.createdAt.toISOString(), data: r.data })) };
}
function validateTemplate(data: unknown) {
  const parsed = templateDataSchema.parse(data);
  const errors = validateTemplateVariables(parsed);
  if (errors.length) throw new AppError(400, "INVALID_TEMPLATE_VARIABLE", errors.join("; "));
  return parsed;
}
export async function saveTemplateDraft(scope: PaymentScope, actorId: string, id: string, input: unknown) {
  const data = validateTemplate(input);
  const existing = await prisma.notificationTemplate.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!existing) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Plantilla no encontrada");
  const nextVersion = existing.draftVersion + 1;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.notificationTemplate.update({ where: { id }, data: { draftData: data as Prisma.InputJsonValue, draftVersion: nextVersion, status: existing.status === "ARCHIVED" ? "DRAFT" : existing.status } });
    await tx.notificationTemplateRevision.create({ data: { templateId: id, tenantId: scope.tenantId, siteId: scope.siteId, version: nextVersion, action: "DRAFT", data: data as Prisma.InputJsonValue, createdById: actorId } });
    return updated;
  });
}
export async function publishTemplate(scope: PaymentScope, actorId: string, id: string, input?: unknown) {
  if (input !== undefined) await saveTemplateDraft(scope, actorId, id, input);
  const t = await prisma.notificationTemplate.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!t) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Plantilla no encontrada");
  const data = validateTemplate(t.draftData);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.notificationTemplate.update({ where: { id }, data: { status: "PUBLISHED", publishedData: data as Prisma.InputJsonValue, publishedVersion: t.draftVersion, publishedAt: new Date() } });
    await tx.notificationTemplateRevision.create({ data: { templateId: id, tenantId: scope.tenantId, siteId: scope.siteId, version: updated.draftVersion, action: "PUBLISHED", data: data as Prisma.InputJsonValue, createdById: actorId } });
    return updated;
  });
}
export async function restoreTemplateRevision(scope: PaymentScope, actorId: string, id: string, revisionId: string) {
  const rev = await prisma.notificationTemplateRevision.findFirst({ where: { id: revisionId, templateId: id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!rev) throw new AppError(404, "REVISION_NOT_FOUND", "Revisión no encontrada");
  return saveTemplateDraft(scope, actorId, id, rev.data);
}
export async function listRules(scope: PaymentScope) {
  const [rules, templates] = await Promise.all([prisma.notificationRule.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId } }), prisma.notificationTemplate.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, select: { id: true, key: true, name: true } })]);
  return templates.map((t) => { const rule = rules.find((r) => r.event === t.key); return { id: rule?.id ?? null, event: t.key, templateId: t.id, templateName: t.name, enabled: rule?.enabled ?? true, mandatory: rule?.mandatory ?? false, config: rule?.config ?? {} }; });
}
export async function updateRule(scope: PaymentScope, actorId: string, event: string, input: { enabled?: boolean; config?: Record<string, unknown> }) {
  const template = await prisma.notificationTemplate.findFirst({ where: { siteId: scope.siteId, tenantId: scope.tenantId, key: event } });
  if (!template) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Plantilla/evento no encontrado");
  const existing = await prisma.notificationRule.findUnique({ where: { siteId_event: { siteId: scope.siteId, event } } });
  const mandatory = existing?.mandatory ?? DEFAULT_TEMPLATES.find((t) => t.key === event)?.mandatory ?? ["DIGITAL_DELIVERY", "ACCOUNT_VERIFICATION", "PASSWORD_RESET", "PASSWORD_CHANGED", "PAYMENT_CONFIRMED"].includes(event);
  if (mandatory && input.enabled === false) throw new AppError(400, "MANDATORY_NOTIFICATION", "Esta notificación es esencial de seguridad/entrega y no puede deshabilitarse");
  const rule = await prisma.notificationRule.upsert({ where: { siteId_event: { siteId: scope.siteId, event } }, update: { enabled: input.enabled ?? existing?.enabled ?? true, config: { ...((existing?.config as object | null) ?? {}), ...(input.config ?? {}) } as Prisma.InputJsonValue, templateId: template.id }, create: { tenantId: scope.tenantId, siteId: scope.siteId, event, templateId: template.id, enabled: input.enabled ?? true, mandatory, config: (input.config ?? {}) as Prisma.InputJsonValue } });
  await prisma.notificationEvent.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, type: "NOTIFICATION_RULE_UPDATED", aggregateId: rule.id, payload: { event, enabled: rule.enabled, config: sanitizeForStorage(rule.config), changedById: actorId } as Prisma.InputJsonValue } });
  return rule;
}
export async function getMailConfig(scope: PaymentScope) {
  const cfg = await prisma.mailTransportConfig.findUnique({ where: { siteId_environment: { siteId: scope.siteId, environment: "SANDBOX" } } });
  if (!cfg) return null;
  const creds = decryptSecretJson(cfg.usernameCiphertext) as { username?: string; password?: string };
  return { id: cfg.id, environment: cfg.environment, host: cfg.host, port: cfg.port, secure: cfg.secure, usernameMasked: creds.username ? `${creds.username.slice(0, 2)}***` : null, passwordConfigured: Boolean(cfg.passwordCiphertext), fromName: cfg.fromName, fromEmail: cfg.fromEmail, replyToEmail: cfg.replyToEmail, siteUrl: cfg.siteUrl, enabled: cfg.enabled, validatedAt: cfg.validatedAt?.toISOString() ?? null, updatedAt: cfg.updatedAt.toISOString() };
}
function mailContext(cfg: { host: string; port: number; secure: boolean; usernameCiphertext: string | null; passwordCiphertext: string | null; fromName: string; fromEmail: string; replyToEmail: string | null; environment: "SANDBOX" | "PRODUCTION"; siteUrl?: string }): SmtpConfigContext {
  const creds = decryptSecretJson(cfg.usernameCiphertext);
  return { host: cfg.host, port: cfg.port, secure: cfg.secure, username: typeof creds.username === "string" ? creds.username : null, password: cfg.passwordCiphertext ? String(decryptSecretJson(cfg.passwordCiphertext).password ?? "") : null, fromName: cfg.fromName, fromEmail: cfg.fromEmail, replyToEmail: cfg.replyToEmail, environment: cfg.environment };
}
export async function saveMailConfig(scope: PaymentScope, actorId: string, input: { host: string; port: number; secure: boolean; fromName: string; fromEmail: string; replyToEmail?: string | null; siteUrl: string; enabled: boolean; username?: string; password?: string }) {
  assertSmtpEnvironmentAllowed("SANDBOX");
  assertSmtpHostAllowed(input.host, input.port);
  if (input.fromEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.fromEmail)) throw new AppError(400, "INVALID_EMAIL", "Correo remitente inválido");
  if (!/^https?:\/\//i.test(input.siteUrl)) throw new AppError(400, "INVALID_SITE_URL", "URL del sitio inválida");
  const existing = await prisma.mailTransportConfig.findUnique({ where: { siteId_environment: { siteId: scope.siteId, environment: "SANDBOX" } } });
  const usernameCipher = input.username !== undefined && input.username !== "" ? encryptSecretJson({ username: input.username }) : existing?.usernameCiphertext ?? null;
  const passwordCipher = input.password !== undefined && input.password !== "" ? encryptSecretJson({ password: input.password }) : existing?.passwordCiphertext ?? null;
  const data = { tenantId: scope.tenantId, siteId: scope.siteId, environment: "SANDBOX" as const, host: input.host.trim(), port: input.port, secure: input.secure, usernameCiphertext: usernameCipher, passwordCiphertext: passwordCipher, fromName: input.fromName.trim(), fromEmail: input.fromEmail.trim(), replyToEmail: input.replyToEmail?.trim() || null, siteUrl: input.siteUrl.replace(/\/+$/, ""), enabled: input.enabled };
  const saved = await prisma.mailTransportConfig.upsert({ where: { siteId_environment: { siteId: scope.siteId, environment: "SANDBOX" } }, update: data, create: data });
  await prisma.notificationEvent.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, type: "MAIL_CONFIG_UPDATED", aggregateId: saved.id, payload: { host: saved.host, port: saved.port, enabled: saved.enabled, credentialsUpdated: Boolean(input.username || input.password), changedById: actorId } as Prisma.InputJsonValue } });
  return getMailConfig(scope);
}
export async function testMailConfig(scope: PaymentScope, toEmail: string) {
  const cfg = await prisma.mailTransportConfig.findUnique({ where: { siteId_environment: { siteId: scope.siteId, environment: "SANDBOX" } } });
  if (!cfg) throw new AppError(404, "MAIL_CONFIG_NOT_FOUND", "Configuración de correo no encontrada");
  const localAllowed = /@(demo\.invalid|example\.com|example\.org)$/i.test(toEmail) || env.NOTIFICATIONS_SANDBOX_ENABLED;
  if (!localAllowed) throw new AppError(400, "TEST_RECIPIENT_NOT_ALLOWED", "Destinatario de prueba no autorizado");
  const result = await smtpTransport.verify(mailContext(cfg));
  await smtpTransport.send(mailContext(cfg), { to: toEmail, subject: "Prueba SMTP · UNYX Commerce Sandbox", text: "Correo de prueba local. No es un mensaje comercial real.", html: "<p>Correo de prueba local de UNYX Commerce (Sandbox). No es un mensaje comercial real.</p>" });
  await prisma.mailTransportConfig.update({ where: { id: cfg.id }, data: { validatedAt: new Date() } });
  return result;
}
export async function listDeliveries(scope: PaymentScope, q: { status?: string; search?: string; page: number; pageSize: number }) {
  const where: Prisma.NotificationDeliveryWhereInput = { tenantId: scope.tenantId, siteId: scope.siteId, ...(q.status ? { status: q.status as never } : {}), ...(q.search ? { OR: [{ recipientEmail: { contains: q.search, mode: "insensitive" } }, { event: { contains: q.search, mode: "insensitive" } }] } : {}) };
  const [data, total] = await Promise.all([prisma.notificationDelivery.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), prisma.notificationDelivery.count({ where })]);
  return { data: data.map((d) => ({ id: d.id, event: d.event, templateId: d.templateId, templateVersion: d.templateVersion, orderId: d.orderId, recipientEmail: d.recipientEmail, environment: d.environment, status: d.status, attempts: d.attempts, transportMessageId: d.transportMessageId, error: d.error, sentAt: d.sentAt?.toISOString() ?? null, createdAt: d.createdAt.toISOString() })), total, page: q.page, pageSize: q.pageSize };
}

export async function enqueueNotification(input: { tenantId: string; siteId: string; event: string; templateKey?: string; orderId?: string; recipientEmail: string; recipientName?: string; payload?: Record<string, unknown>; dedupeKey?: string; environment?: "SANDBOX" | "PRODUCTION" }) {
  if (!input.recipientEmail) return null;
  const template = await prisma.notificationTemplate.findFirst({ where: { tenantId: input.tenantId, siteId: input.siteId, key: input.templateKey ?? input.event, status: "PUBLISHED" } });
  if (!template || !template.publishedData) return null;
  const rule = await prisma.notificationRule.findUnique({ where: { siteId_event: { siteId: input.siteId, event: template.key } } });
  if (rule && !rule.enabled && !rule.mandatory) return null;
  try {
    return await prisma.notificationJob.create({ data: { tenantId: input.tenantId, siteId: input.siteId, event: template.key, templateId: template.id, templateVersion: template.publishedVersion, orderId: input.orderId ?? null, recipientEmail: input.recipientEmail.toLowerCase(), recipientName: input.recipientName ?? null, environment: input.environment ?? "SANDBOX", payload: (input.payload ?? {}) as Prisma.InputJsonValue, dedupeKey: input.dedupeKey ?? null } });
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && String((error as { code?: string }).code) === "P2002") return null;
    throw error;
  }
}

async function buildNotificationVariables(siteId: string, job: { event: string; orderId: string | null; recipientEmail: string; payload: Prisma.JsonValue }) {
  const payload = (job.payload && typeof job.payload === "object" ? job.payload : {}) as { grantIds?: string[]; verificationToken?: string; resetToken?: string; encryptedToken?: string; bookingId?: string };
  const siteCfg = await prisma.mailTransportConfig.findUnique({ where: { siteId_environment: { siteId, environment: "SANDBOX" } } });
  const siteUrl = (siteCfg?.siteUrl ?? env.STOREFRONT_PUBLIC_URL).replace(/\/+$/, "");
  const vars: Record<string, string> = { CUSTOMER_NAME: "Cliente", STORE_NAME: "Pao Barzallo", SUPPORT_EMAIL: siteCfg?.fromEmail ?? "info@paobarzallo.com", SITE_URL: siteUrl };
  const trusted: Record<string, string> = {};
  if (job.orderId) {
    const order = await prisma.order.findFirst({ where: { id: job.orderId, siteId }, include: { items: true } });
    if (order) {
      const buyer = order.buyer as { firstName?: string; lastName?: string; email?: string };
      vars.CUSTOMER_NAME = `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim() || "Cliente";
      vars.ORDER_NUMBER = order.orderNumber;
      vars.ORDER_DATE = order.createdAt.toLocaleDateString("es-EC", { day: "2-digit", month: "long", year: "numeric" });
      vars.TOTAL = (order.totalCents / 100).toFixed(2);
      vars.CURRENCY = order.currency;
      vars.PAYMENT_STATUS = order.paymentStatus;
      vars.PRODUCT_NAME = order.items[0]?.productName ?? "";
      vars.ORDER_URL = `${siteUrl}/mi-cuenta`;
      const productLines = order.items.map((i) => `<li>${i.productName} × ${i.quantity} — $${(i.totalCents / 100).toFixed(2)} ${i.currency}</li>`).join("");
      trusted.PRODUCTS_LIST = `<ul style="padding-left:18px;margin:8px 0">${productLines}</ul>`;
    }
    const grants = payload.grantIds?.length ? await prisma.downloadGrant.findMany({ where: { id: { in: payload.grantIds }, tenantId: (await prisma.site.findUnique({ where: { id: siteId }, select: { tenantId: true } }))?.tenantId, siteId } }) : await prisma.downloadGrant.findMany({ where: { orderId: job.orderId, siteId, status: "ENABLED" } });
    const links: string[] = [];
    let firstUrl = "";
    for (const grant of grants) {
      if (grant.status !== "ENABLED" || grant.revokedAt) continue;
      const tok = await createDownloadToken(grant.id, { replaceExisting: Boolean(payload.grantIds?.length) && job.event === "DOWNLOAD_ACCESS_RENEWED" });
      const url = `${siteUrl}/mi-cuenta/descargas?token=${encodeURIComponent(tok.token)}`;
      if (!firstUrl) firstUrl = url;
      links.push(`<li><strong>${grant.productName}</strong> (v${grant.assetVersion}) — <a href="${url}">Descargar</a></li>`);
    }
    if (firstUrl) vars.DOWNLOAD_URL = firstUrl;
    trusted.DOWNLOAD_LINKS = links.length ? `<ul style="padding-left:18px;margin:8px 0">${links.join("")}</ul>` : "";
  }
  if (payload.bookingId) {
    const booking = await prisma.booking.findFirst({ where: { id: payload.bookingId, siteId } });
    if (booking) {
      const buyer = (booking.buyer && typeof booking.buyer === "object" ? booking.buyer : {}) as { firstName?: string; lastName?: string; email?: string };
      vars.CUSTOMER_NAME = `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim() || booking.buyerName || vars.CUSTOMER_NAME;
      vars.BOOKING_NUMBER = booking.bookingNumber;
      vars.BOOKING_DATE = formatReadableDate(booking.startsAt, booking.timezone);
      vars.BOOKING_TIME = formatLocalTime(booking.startsAt, booking.timezone);
      vars.BOOKING_TIMEZONE = booking.timezone;
      vars.BOOKING_DURATION = `${booking.durationMinutes} minutos`;
      vars.BOOKING_MODALITY = booking.modality === "IN_PERSON" ? "Presencial" : booking.modality === "HYBRID" ? "Híbrida" : "Virtual";
      vars.BOOKING_SERVICE = booking.productNameSnapshot;
      vars.BOOKING_STATUS = booking.status;
      vars.BOOKING_URL = `${siteUrl}/mi-cuenta/asesorias`;
      vars.MEETING_URL = ["CONFIRMED", "RESCHEDULED"].includes(booking.status) && booking.meetingUrl ? booking.meetingUrl : "";
      vars.BOOKING_INSTRUCTIONS = "Puedes gestionar tu reserva desde Mis asesorías en tu cuenta.";
    }
  }
  if (payload.encryptedToken) {
    const creds = decryptSecretJson(String(payload.encryptedToken)) as { token?: string };
    if (creds.token) {
      if (job.event === "ACCOUNT_VERIFICATION") vars.VERIFY_URL = `${siteUrl}/mi-cuenta/verificar?token=${encodeURIComponent(creds.token)}`;
      if (job.event === "PASSWORD_RESET") vars.RESET_URL = `${siteUrl}/mi-cuenta/restablecer?token=${encodeURIComponent(creds.token)}`;
    }
  }
  return { vars, trusted, siteUrl };
}

export async function processNotificationJobs(limit = 5) {
  const now = new Date();
  await prisma.notificationJob.updateMany({ where: { status: "PROCESSING", lockedAt: { lt: new Date(now.getTime() - 2 * 60 * 1000) } }, data: { status: "PENDING", lockedAt: null, lastError: "LEASE_EXPIRED" } });
  const candidates = await prisma.notificationJob.findMany({ where: { status: "PENDING", availableAt: { lte: now } }, orderBy: { availableAt: "asc" }, take: limit });
  let processed = 0;
  for (const candidate of candidates) {
    const claim = await prisma.notificationJob.updateMany({ where: { id: candidate.id, status: "PENDING" }, data: { status: "PROCESSING", attempts: { increment: 1 }, lockedAt: new Date(), lastError: null } });
    if (claim.count !== 1) continue;
    const job = await prisma.notificationJob.findUniqueOrThrow({ where: { id: candidate.id } });
    try {
      if (job.environment === "PRODUCTION") throw new AppError(403, "SMTP_PRODUCTION_BLOCKED", "Envío producción bloqueado");
      const cfg = await prisma.mailTransportConfig.findUnique({ where: { siteId_environment: { siteId: job.siteId, environment: "SANDBOX" } } });
      if (!cfg || !cfg.enabled) throw new AppError(400, "MAIL_CONFIG_DISABLED", "Configuración SMTP Sandbox no disponible o deshabilitada");
      const template = job.templateId ? await prisma.notificationTemplate.findUnique({ where: { id: job.templateId } }) : null;
      if (!template?.publishedData) throw new AppError(400, "TEMPLATE_NOT_PUBLISHED", "Plantilla no publicada");
      const data = templateDataSchema.parse(template.publishedData);
      const { vars, trusted } = await buildNotificationVariables(job.siteId, job);
      const assetIds = [data.logoMediaId, data.headerImageMediaId].filter((x): x is string => Boolean(x));
      const assetRows = assetIds.length ? await prisma.mediaAsset.findMany({ where: { id: { in: assetIds }, siteId: job.siteId }, select: { id: true, fileName: true } }) : [];
      const assetBase = `/api/uploads/${job.tenantId}/${job.siteId}/`;
      const rendered = renderEmailTemplate(data, vars, trusted, { logoUrl: data.logoMediaId && assetRows.find((a) => a.id === data.logoMediaId) ? `${env.STOREFRONT_PUBLIC_URL.replace(/\/+$/, "")}${assetBase}${assetRows.find((a) => a.id === data.logoMediaId)!.fileName}` : null, headerImageUrl: data.headerImageMediaId && assetRows.find((a) => a.id === data.headerImageMediaId) ? `${env.STOREFRONT_PUBLIC_URL.replace(/\/+$/, "")}${assetBase}${assetRows.find((a) => a.id === data.headerImageMediaId)!.fileName}` : null });
      const sent = await smtpTransport.send(mailContext(cfg), { to: job.recipientEmail, toName: job.recipientName ?? undefined, subject: rendered.subject, html: rendered.html, text: rendered.text });
      await prisma.$transaction(async (tx) => {
        await tx.notificationJob.update({ where: { id: job.id }, data: { status: "ACCEPTED", sentAt: new Date(), lockedAt: null, lastError: null } });
        await tx.notificationDelivery.create({ data: { tenantId: job.tenantId, siteId: job.siteId, jobId: job.id, templateId: job.templateId, templateVersion: job.templateVersion, event: job.event, orderId: job.orderId, recipientEmail: job.recipientEmail, environment: job.environment, status: "ACCEPTED", attempts: job.attempts, transportMessageId: sent.messageId, sentAt: new Date() } });
        await tx.notificationEvent.create({ data: { tenantId: job.tenantId, siteId: job.siteId, type: "NOTIFICATION_ACCEPTED", aggregateId: job.id, payload: { event: job.event, templateVersion: job.templateVersion, recipientEmail: job.recipientEmail } as Prisma.InputJsonValue } });
        if (job.orderId && (job.event === "DIGITAL_DELIVERY" || job.event === "DOWNLOAD_ACCESS_RENEWED")) await tx.digitalFulfillment.updateMany({ where: { orderId: job.orderId, tenantId: job.tenantId, siteId: job.siteId }, data: { emailStatus: "SENT" } });
        await tx.bookingReminder.updateMany({ where: { notificationJobId: job.id, tenantId: job.tenantId, siteId: job.siteId, status: "QUEUED" }, data: { status: "SENT", sentAt: new Date() } });
      });
      processed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : "Notification error";
      const uncertain = /ETIMEDOUT|ECONNRESET|socket hang up|timeout/i.test(message) && job.attempts >= 1;
      const permanent = error instanceof AppError && ["SMTP_PRODUCTION_BLOCKED", "MAIL_CONFIG_DISABLED", "TEMPLATE_NOT_PUBLISHED", "SMTP_HOST_NOT_ALLOWED"].includes(error.code);
      if (uncertain) {
        await prisma.$transaction(async (tx) => {
          await tx.notificationJob.update({ where: { id: job.id }, data: { status: "UNCERTAIN", lockedAt: null, lastError: "Resultado SMTP incierto; no se reintenta automáticamente" } });
          await tx.notificationDelivery.create({ data: { tenantId: job.tenantId, siteId: job.siteId, jobId: job.id, templateId: job.templateId, templateVersion: job.templateVersion, event: job.event, orderId: job.orderId, recipientEmail: job.recipientEmail, environment: job.environment, status: "UNCERTAIN", attempts: job.attempts, error: "Resultado SMTP incierto" } });
        });
      } else if (permanent || job.attempts >= job.maxAttempts) {
        await prisma.$transaction(async (tx) => {
          await tx.notificationJob.update({ where: { id: job.id }, data: { status: "FAILED", lockedAt: null, lastError: message } });
          await tx.notificationDelivery.create({ data: { tenantId: job.tenantId, siteId: job.siteId, jobId: job.id, templateId: job.templateId, templateVersion: job.templateVersion, event: job.event, orderId: job.orderId, recipientEmail: job.recipientEmail, environment: job.environment, status: "FAILED", attempts: job.attempts, error: message } });
        });
      } else {
        const backoffMs = Math.min(60_000, 1000 * 2 ** job.attempts);
        await prisma.notificationJob.update({ where: { id: job.id }, data: { status: "PENDING", lockedAt: null, availableAt: new Date(Date.now() + backoffMs), lastError: message } });
      }
    }
  }
  return processed;
}

export async function processOutboxEvents(limit = 10) {
  const now = new Date();
  await prisma.outboxEvent.updateMany({ where: { status: "PROCESSING", lockedAt: { lt: new Date(now.getTime() - 2 * 60 * 1000) } }, data: { status: "PENDING", lockedAt: null, lastError: "LEASE_EXPIRED" } });
  const events = await prisma.outboxEvent.findMany({ where: { status: "PENDING", availableAt: { lte: now } }, orderBy: { availableAt: "asc" }, take: limit });
  let processed = 0;
  for (const evt of events) {
    const claim = await prisma.outboxEvent.updateMany({ where: { id: evt.id, status: "PENDING" }, data: { status: "PROCESSING", attempts: { increment: 1 }, lockedAt: new Date(), lastError: null } });
    if (claim.count !== 1) continue;
    const locked = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: evt.id } });
    try {
      const payload = (evt.payload && typeof evt.payload === "object" ? evt.payload : {}) as Record<string, unknown>;
      if (evt.type === "PAYMENT_CONFIRMED") {
        const orderId = String(payload.orderId ?? ""); const paymentId = String(payload.paymentId ?? "");
        const { confirmBookingFromPaidOrder } = await import("../bookings/bookings.workflow.service.js");
        const bookingResult = await confirmBookingFromPaidOrder(evt.tenantId, evt.siteId, { orderId, paymentId });
        if (bookingResult.isBookingOrder) {
          const order = await prisma.order.findFirst({ where: { id: orderId, tenantId: evt.tenantId, siteId: evt.siteId }, include: { items: true } });
          if (order) {
            const buyer = order.buyer as { email?: string; firstName?: string; lastName?: string };
            if (bookingResult.confirmed) {
              await enqueueNotification({ tenantId: evt.tenantId, siteId: evt.siteId, event: "PAYMENT_CONFIRMED", templateKey: "PAYMENT_CONFIRMED", orderId, recipientEmail: buyer.email ?? "", recipientName: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim(), dedupeKey: `payment-confirmed:${paymentId}:payment` });
            } else if (bookingResult.bookingId) {
              await prisma.notificationEvent.create({ data: { tenantId: evt.tenantId, siteId: evt.siteId, type: "BOOKING_PAYMENT_REQUIRES_RESOLUTION", aggregateId: bookingResult.bookingId, payload: { paymentId, orderId, reason: bookingResult.reason ?? null, incident: bookingResult.incident ?? null } as Prisma.InputJsonValue } });
            }
          }
        } else {
        const result = await processPaymentConfirmed(evt.tenantId, evt.siteId, { orderId, paymentId });
        if (result.fulfilled) {
          const order = await prisma.order.findFirst({ where: { id: orderId, tenantId: evt.tenantId, siteId: evt.siteId }, include: { items: true } });
          if (order) {
            const buyer = order.buyer as { email?: string; firstName?: string; lastName?: string };
            const allDigital = order.items.every((i) => i.productType === "DIGITAL");
            const rule = await prisma.notificationRule.findUnique({ where: { siteId_event: { siteId: evt.siteId, event: "PAYMENT_CONFIRMED" } } });
            const combine = allDigital && (rule ? (rule.config as { combineWithDigitalDelivery?: boolean } | null)?.combineWithDigitalDelivery !== false : true);
            const grants = await prisma.downloadGrant.findMany({ where: { orderId, tenantId: evt.tenantId, siteId: evt.siteId, status: "ENABLED" } });
            const grantIds = grants.map((g) => g.id);
            if (combine) await enqueueNotification({ tenantId: evt.tenantId, siteId: evt.siteId, event: "DIGITAL_DELIVERY", templateKey: "DIGITAL_DELIVERY", orderId, recipientEmail: buyer.email ?? "", recipientName: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim(), payload: { grantIds }, dedupeKey: `payment-confirmed:${paymentId}:delivery`, environment: (order.items.length ? "SANDBOX" : "SANDBOX") });
            else {
              await enqueueNotification({ tenantId: evt.tenantId, siteId: evt.siteId, event: "PAYMENT_CONFIRMED", templateKey: "PAYMENT_CONFIRMED", orderId, recipientEmail: buyer.email ?? "", recipientName: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim(), dedupeKey: `payment-confirmed:${paymentId}:payment` });
              if (grantIds.length) await enqueueNotification({ tenantId: evt.tenantId, siteId: evt.siteId, event: "DIGITAL_DELIVERY", templateKey: "DIGITAL_DELIVERY", orderId, recipientEmail: buyer.email ?? "", recipientName: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim(), payload: { grantIds }, dedupeKey: `payment-confirmed:${paymentId}:delivery` });
            }
          }
        }
        }
      } else if (["BOOKING_RECEIVED", "BOOKING_CONFIRMED", "BOOKING_RESCHEDULED", "BOOKING_CANCELLED", "BOOKING_MEETING_LINK"].includes(evt.type)) {
        const { handleBookingOutboxNotification } = await import("../bookings/bookings.workflow.service.js");
        await handleBookingOutboxNotification(evt as never);
      } else if (evt.type === "ORDER_RECEIVED") {
        const order = await prisma.order.findFirst({ where: { id: String(evt.aggregateId), tenantId: evt.tenantId, siteId: evt.siteId }, include: { items: true } });
        if (order && !order.items.every((i) => i.productType === "DIGITAL")) {
          const buyer = order.buyer as { email?: string; firstName?: string; lastName?: string };
          await enqueueNotification({ tenantId: evt.tenantId, siteId: evt.siteId, event: "ORDER_RECEIVED", orderId: order.id, recipientEmail: buyer.email ?? "", recipientName: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim(), dedupeKey: `order-received:${order.id}` });
        }
      } else if (evt.type === "ORDER_CANCELLED") {
        const order = await prisma.order.findFirst({ where: { id: String(evt.aggregateId), tenantId: evt.tenantId, siteId: evt.siteId } });
        if (order) {
          const buyer = order.buyer as { email?: string; firstName?: string; lastName?: string };
          await enqueueNotification({ tenantId: evt.tenantId, siteId: evt.siteId, event: "ORDER_CANCELLED", orderId: order.id, recipientEmail: buyer.email ?? "", recipientName: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim(), dedupeKey: `order-cancelled:${order.id}` });
        }
      }
      await prisma.$transaction(async (tx) => {
        await tx.outboxEvent.update({ where: { id: evt.id }, data: { status: "PROCESSED", processedAt: new Date(), lockedAt: null, lastError: null } });
        await tx.notificationEvent.create({ data: { tenantId: evt.tenantId, siteId: evt.siteId, type: `OUTBOX_${evt.type}`, aggregateId: evt.aggregateId, payload: sanitizeForStorage(evt.payload) as Prisma.InputJsonValue } });
      });
      processed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : "Outbox error";
      if (locked.attempts >= locked.maxAttempts) await prisma.outboxEvent.update({ where: { id: evt.id }, data: { status: "FAILED", lockedAt: null, lastError: message } });
      else await prisma.outboxEvent.update({ where: { id: evt.id }, data: { status: "PENDING", lockedAt: null, availableAt: new Date(Date.now() + Math.min(60_000, 1000 * 2 ** locked.attempts)), lastError: message } });
    }
  }
  return processed;
}

export async function previewTemplate(scope: PaymentScope, input: unknown) {
  const data = validateTemplate(input);
  const sampleVars = { CUSTOMER_NAME: "Cliente de ejemplo", ORDER_NUMBER: "ORD-2026-000000", ORDER_DATE: "21 de diciembre de 2026", PRODUCT_NAME: "Guía de ejemplo", TOTAL: "24.00", CURRENCY: "USD", PAYMENT_STATUS: "PAID", STORE_NAME: "Pao Barzallo", SUPPORT_EMAIL: "info@paobarzallo.com", SITE_URL: "https://ejemplo.invalid", ORDER_URL: "https://ejemplo.invalid/mi-cuenta", DOWNLOAD_URL: "https://ejemplo.invalid/mi-cuenta/descargas?token=PREVIEW", VERIFY_URL: "https://ejemplo.invalid/mi-cuenta/verificar?token=PREVIEW", RESET_URL: "https://ejemplo.invalid/mi-cuenta/restablecer?token=PREVIEW", BOOKING_NUMBER: "RES-2026-000000", BOOKING_DATE: "21 de diciembre de 2026", BOOKING_TIME: "10:00", BOOKING_TIMEZONE: "America/Guayaquil", BOOKING_DURATION: "60 minutos", BOOKING_MODALITY: "Virtual", BOOKING_SERVICE: "Asesoría de ejemplo", BOOKING_STATUS: "CONFIRMED", BOOKING_URL: "https://ejemplo.invalid/mi-cuenta/asesorias", MEETING_URL: "https://ejemplo.invalid/reunion-demo", BOOKING_INSTRUCTIONS: "Puedes gestionar tu reserva desde tu cuenta." };
  const trusted = { PRODUCTS_LIST: "<ul><li>Guía de ejemplo × 1 — $24.00 USD</li></ul>", DOWNLOAD_LINKS: "<ul><li><strong>Guía de ejemplo</strong> — <a href=\"#\">Descargar</a></li></ul>" };
  const assets = await prisma.mediaAsset.findMany({ where: { id: { in: [data.logoMediaId, data.headerImageMediaId].filter((x): x is string => Boolean(x)) }, tenantId: scope.tenantId, siteId: scope.siteId }, select: { id: true, fileName: true } });
  const base = `/api/uploads/${scope.tenantId}/${scope.siteId}/`;
  const url = (id?: string | null) => id && assets.find((a) => a.id === id) ? `${env.STOREFRONT_PUBLIC_URL.replace(/\/+$/, "")}${base}${assets.find((a) => a.id === id)!.fileName}` : null;
  return renderEmailTemplate(data, sampleVars, trusted, { logoUrl: url(data.logoMediaId), headerImageUrl: url(data.headerImageMediaId) });
}
export async function sendTemplateTest(scope: PaymentScope, id: string, toEmail: string) {
  const t = await prisma.notificationTemplate.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!t) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Plantilla no encontrada");
  const cfg = await prisma.mailTransportConfig.findUnique({ where: { siteId_environment: { siteId: scope.siteId, environment: "SANDBOX" } } });
  if (!cfg || !cfg.enabled) throw new AppError(400, "MAIL_CONFIG_DISABLED", "Configuración SMTP Sandbox no disponible");
  const rendered = await previewTemplate(scope, t.draftData);
  await smtpTransport.send(mailContext(cfg), { to: toEmail, subject: `[PRUEBA] ${rendered.subject}`, html: rendered.html, text: rendered.text });
  return { ok: true, message: "Correo de prueba enviado al buzón local." };
}
export { TEMPLATE_EVENTS };
