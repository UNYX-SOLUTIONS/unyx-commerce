import { type Request, type Response } from "express";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveSiteScope } from "../cms/scope.js";
import { getActor, getParam } from "../cms/cms.utils.js";
import { requirePortalCustomer, type PortalCustomer } from "../commerce/portal.service.js";
import * as adminService from "./bookings.service.js";
import * as publicService from "./bookings.public.service.js";
import {
  adminBookingCreateSchema,
  adminBookingListQuerySchema,
  adminCalendarQuerySchema,
  availabilityQuerySchema,
  bookingCheckoutSchema,
  bookingNotesSchema,
  cancelBookingSchema,
  exceptionInputSchema,
  holdInputSchema,
  meetingLinkSchema,
  rescheduleSchema,
  resolveBookingSchema,
  resourceInputSchema,
  scheduleInputSchema,
  serviceInputSchema,
} from "./bookings.schemas.js";
import { addDays, localDateString } from "./bookings.time.js";

async function adminScope(req: Request) {
  return resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
}

async function publicScope(siteKey: string) {
  const key = siteKey.trim().toLowerCase();
  const site = await prisma.site.findFirst({ where: { OR: [{ id: siteKey }, { slug: key }, { domain: key }] }, include: { tenant: true } });
  if (!site || site.status !== "ACTIVE" || site.tenant.status === "SUSPENDED") throw new AppError(404, "SITE_NOT_FOUND", "Sitio no encontrado");
  return { tenantId: site.tenantId, siteId: site.id, site };
}

function headerValue(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value) && value[0]?.trim()) return value[0].trim();
  return undefined;
}

function bearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return undefined;
  const token = header.slice(7).trim();
  if (!token) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { aud?: string };
    if (payload.aud !== "customer") return undefined;
    return token;
  } catch {
    return undefined;
  }
}

async function optionalCustomer(req: Request, scope: Awaited<ReturnType<typeof publicScope>>): Promise<PortalCustomer | null> {
  const token = bearer(req);
  if (!token) return null;
  try {
    return await requirePortalCustomer(scope, token);
  } catch {
    return null;
  }
}

async function requiredCustomer(req: Request, scope: Awaited<ReturnType<typeof publicScope>>): Promise<PortalCustomer> {
  const token = bearer(req);
  if (!token) throw new AppError(401, "CUSTOMER_AUTH_REQUIRED", "Inicia sesión como cliente");
  return requirePortalCustomer(scope, token);
}

// ---------- Admin: servicios ----------
export async function listServices(req: Request, res: Response) { res.json(await adminService.listServices(await adminScope(req))); }
export async function getService(req: Request, res: Response) { res.json(await adminService.getServiceAdmin(await adminScope(req), getParam(req, "id"))); }
export async function createService(req: Request, res: Response) { res.status(201).json(await adminService.createService(await adminScope(req), serviceInputSchema.parse(req.body))); }
export async function updateService(req: Request, res: Response) { res.json(await adminService.updateService(await adminScope(req), getParam(req, "id"), serviceInputSchema.parse(req.body))); }
export async function deleteService(req: Request, res: Response) { res.json(await adminService.deleteService(await adminScope(req), getParam(req, "id"))); }

// ---------- Admin: recursos ----------
export async function listResources(req: Request, res: Response) { res.json({ data: await adminService.listResources(await adminScope(req)) }); }
export async function createResource(req: Request, res: Response) { res.status(201).json(await adminService.createResource(await adminScope(req), resourceInputSchema.parse(req.body))); }
export async function updateResource(req: Request, res: Response) { res.json(await adminService.updateResource(await adminScope(req), getParam(req, "id"), resourceInputSchema.parse(req.body))); }
export async function deleteResource(req: Request, res: Response) { res.json(await adminService.deleteResource(await adminScope(req), getParam(req, "id"))); }

// ---------- Admin: horarios y excepciones ----------
export async function listSchedules(req: Request, res: Response) { res.json({ data: await adminService.listSchedules(await adminScope(req)) }); }
export async function createSchedule(req: Request, res: Response) { res.status(201).json(await adminService.createSchedule(await adminScope(req), scheduleInputSchema.parse(req.body))); }
export async function updateSchedule(req: Request, res: Response) { res.json(await adminService.updateSchedule(await adminScope(req), getParam(req, "id"), scheduleInputSchema.parse(req.body))); }
export async function deleteSchedule(req: Request, res: Response) { res.json(await adminService.deleteSchedule(await adminScope(req), getParam(req, "id"))); }
export async function listExceptions(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.json({ data: await adminService.listExceptions(scope, { scheduleId: typeof req.query.scheduleId === "string" ? req.query.scheduleId : undefined, from: typeof req.query.from === "string" ? req.query.from : undefined, to: typeof req.query.to === "string" ? req.query.to : undefined, resourceId: typeof req.query.resourceId === "string" ? req.query.resourceId : undefined, serviceId: typeof req.query.serviceId === "string" ? req.query.serviceId : undefined }) });
}
export async function createException(req: Request, res: Response) { res.status(201).json(await adminService.createException(await adminScope(req), getActor(req).id, exceptionInputSchema.parse(req.body))); }
export async function updateException(req: Request, res: Response) { res.json(await adminService.updateException(await adminScope(req), getParam(req, "id"), exceptionInputSchema.parse(req.body))); }
export async function deleteException(req: Request, res: Response) { res.json(await adminService.deleteException(await adminScope(req), getParam(req, "id"))); }

export async function adminAvailability(req: Request, res: Response) {
  const scope = await adminScope(req);
  const serviceId = getParam(req, "serviceId");
  const query = availabilityQuerySchema.parse(req.query);
  const service = await prisma.bookingService.findFirst({ where: { id: serviceId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!service) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  const timezone = query.timezone || scope.site.timezone;
  const today = localDateString(new Date(), timezone);
  const from = query.from ?? today;
  const to = query.to ?? addDays(from, Math.max(0, (query.days ?? 31) - 1));
  res.json(await adminService.getAdminAvailability(scope, serviceId, { from, to, timezone: query.timezone }));
}

// ---------- Admin: reservas ----------
export async function listBookings(req: Request, res: Response) {
  const scope = await adminScope(req);
  const query = adminBookingListQuerySchema.parse(req.query);
  res.json(await adminService.listAdminBookings(scope, query));
}
export async function getCalendar(req: Request, res: Response) {
  const scope = await adminScope(req);
  const query = adminCalendarQuerySchema.parse(req.query);
  res.json(await adminService.getAdminCalendar(scope, query));
}
export async function getBooking(req: Request, res: Response) { res.json(await adminService.getAdminBooking(await adminScope(req), getParam(req, "id"))); }
export async function getBookingHistory(req: Request, res: Response) {
  const booking = await adminService.getAdminBooking(await adminScope(req), getParam(req, "id"));
  res.json({ bookingId: booking.id, statusHistory: booking.statusHistory, events: booking.events });
}
export async function createBooking(req: Request, res: Response) {
  const scope = await adminScope(req);
  const input = adminBookingCreateSchema.parse(req.body);
  res.status(201).json(await adminService.adminCreateBooking(scope, getActor(req).id, input));
}
export async function rescheduleBooking(req: Request, res: Response) {
  const scope = await adminScope(req);
  const input = rescheduleSchema.parse(req.body);
  res.json(await adminService.rescheduleBooking(scope, { id: getActor(req).id, type: "ADMIN" }, getParam(req, "id"), input));
}
export async function cancelBooking(req: Request, res: Response) {
  const scope = await adminScope(req);
  const input = cancelBookingSchema.parse(req.body ?? {});
  res.json(await adminService.cancelBooking(scope, { id: getActor(req).id, type: "ADMIN" }, getParam(req, "id"), input));
}
export async function completeBooking(req: Request, res: Response) {
  res.json(await adminService.completeBooking(await adminScope(req), getActor(req).id, getParam(req, "id")));
}
export async function markNoShow(req: Request, res: Response) {
  res.json(await adminService.markBookingNoShow(await adminScope(req), getActor(req).id, getParam(req, "id")));
}
export async function updateBookingNotes(req: Request, res: Response) {
  const input = bookingNotesSchema.parse(req.body ?? {});
  res.json(await adminService.updateAdminBookingNotes(await adminScope(req), getActor(req).id, getParam(req, "id"), input.adminNotes));
}
export async function setMeetingLink(req: Request, res: Response) {
  const input = meetingLinkSchema.parse(req.body);
  res.json(await adminService.setBookingMeetingLink(await adminScope(req), getActor(req).id, getParam(req, "id"), input));
}
export async function resolveBooking(req: Request, res: Response) {
  const input = resolveBookingSchema.parse(req.body);
  res.json(await adminService.resolvePendingBooking(await adminScope(req), getActor(req).id, getParam(req, "id"), input));
}

// ---------- Storefront ----------
export async function publicListServices(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await publicService.listPublicServices(scope));
}
export async function publicGetService(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await publicService.getPublicService(scope, getParam(req, "slug")));
}
export async function publicAvailability(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const query = availabilityQuerySchema.parse(req.query);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await publicService.getPublicAvailability(scope, getParam(req, "slug"), query));
}
export async function publicCreateHold(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const input = holdInputSchema.parse(req.body);
  const customer = await optionalCustomer(req, scope);
  const sessionKey = headerValue(req, "x-booking-session") ?? headerValue(req, "x-cart-token");
  res.status(201).json(await publicService.createBookingHold(scope, input, { customer, sessionKey }));
}
export async function publicGetHold(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const token = headerValue(req, "x-hold-token");
  if (!token) throw new AppError(400, "HOLD_TOKEN_REQUIRED", "Falta el token del bloqueo temporal");
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await publicService.getBookingHold(scope, token));
}
export async function publicReleaseHold(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const token = headerValue(req, "x-hold-token") ?? (typeof req.body?.holdToken === "string" ? req.body.holdToken : undefined);
  if (!token) throw new AppError(400, "HOLD_TOKEN_REQUIRED", "Falta el token del bloqueo temporal");
  res.json(await publicService.releaseBookingHold(scope, token));
}
export async function publicCheckout(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const parsed = bookingCheckoutSchema.parse(req.body);
  const holdToken = parsed.holdToken ?? headerValue(req, "x-hold-token");
  if (!holdToken) throw new AppError(400, "HOLD_TOKEN_REQUIRED", "Selecciona un horario para generar el bloqueo temporal");
  const customer = await optionalCustomer(req, scope);
  const result = await publicService.checkoutBooking(scope, { ...parsed, holdToken }, { customer });
  res.status(result.reused ? 200 : 201).json(result);
}
export async function publicConfirmation(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const identifier = getParam(req, "identifier");
  const customer = await optionalCustomer(req, scope);
  const auth = {
    customer,
    orderToken: headerValue(req, "x-order-token"),
    bookingToken: headerValue(req, "x-booking-token"),
  };
  res.setHeader("Cache-Control", "private, no-store");
  if (identifier.startsWith("ORD-")) {
    // resolve via public order token first: getPublicBookingByOrder uses booking auth; support order token matching booking order
    const order = await prisma.order.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, orderNumber: identifier }, include: { booking: true } });
    if (!order || !order.booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
    const { sha256 } = await import("../commerce/commerce.tokens.js");
    const matchesOrderToken = Boolean(auth.orderToken && order.publicTokenHash === sha256(auth.orderToken));
    const matchesCustomer = Boolean(customer && (order.customerId === customer.id || order.booking.buyerEmail === customer.email.toLowerCase()));
    if (!matchesOrderToken && !matchesCustomer && !auth.bookingToken) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
    res.json(await publicService.getBookingConfirmation(scope, order.booking.bookingNumber, auth));
    return;
  }
  res.json(await publicService.getBookingConfirmation(scope, identifier, auth));
}
export async function publicMyBookings(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await requiredCustomer(req, scope);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await publicService.listCustomerBookings(scope, customer));
}
export async function publicMyBooking(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await requiredCustomer(req, scope);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await publicService.getCustomerBooking(scope, customer, getParam(req, "id")));
}
export async function publicRescheduleMyBooking(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await requiredCustomer(req, scope);
  const input = rescheduleSchema.parse(req.body);
  res.json(await publicService.rescheduleCustomerBooking(scope, customer, getParam(req, "id"), { startsAt: input.startsAt, reason: input.reason }));
}
export async function publicCancelMyBooking(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await requiredCustomer(req, scope);
  const input = cancelBookingSchema.parse(req.body ?? {});
  res.json(await publicService.cancelCustomerBooking(scope, customer, getParam(req, "id"), input));
}
export async function publicDownloadIcs(req: Request, res: Response) {
  const scope = await publicScope(getParam(req, "siteKey"));
  const customer = await optionalCustomer(req, scope);
  const token = typeof req.query.token === "string" ? req.query.token : undefined;
  // El token de calendario es de alcance limitado (order/booking token opaco); nunca un JWT de sesión.
  if (token && /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    throw new AppError(400, "JWT_IN_QUERY_NOT_ALLOWED", "No se aceptan JWT de sesión en la URL; usa Authorization: Bearer o un token específico de descarga");
  }
  const { ics, fileName } = await publicService.downloadBookingIcs(scope, getParam(req, "bookingNumber"), {
    customer,
    orderToken: headerValue(req, "x-order-token") ?? token ?? null,
    bookingToken: headerValue(req, "x-booking-token") ?? token ?? null,
  });
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName.replace(/["\r\n]/g, "")}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.send(ics);
}
