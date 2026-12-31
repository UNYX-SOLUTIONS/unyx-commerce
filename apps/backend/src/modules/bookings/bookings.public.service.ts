import { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { isDevTestBlocked } from "../../config/environment.js";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "../cms/scope.js";
import { evaluateProductOffer } from "../commerce/commerce.pricing.js";
import {
  bookingTimezone,
  commercialDataForService,
  computeServiceCompleteness,
  expireStaleHoldsAndBookings,
  findResourceForSlot,
  getServiceAvailability,
  loadServiceBySlug,
  serviceInclude,
  type ServiceRecord,
} from "./bookings.availability.js";
import { createBookingOrderInTx, validateAnswers } from "./bookings.commerce.js";
import { buildBookingIcs, icsFileName } from "./bookings.ics.js";
import { bookingTokenHash, deriveBookingAccessToken, generateBookingToken } from "./bookings.workflow.service.js";
import { cancelBooking, isExclusionViolation, policyObject, rescheduleBooking } from "./bookings.service.js";
import { formatLocalDateTime, formatLocalTime, formatReadableDate, isValidTimeZone, localDateString } from "./bookings.time.js";

const publicServiceInclude = {
  ...serviceInclude,
} satisfies Prisma.BookingServiceInclude;

function publicQuestions(service: ServiceRecord) {
  return service.questions
    .filter((q) => q.active)
    .map((q) => ({
      id: q.id,
      key: q.key,
      label: q.label,
      helpText: q.helpText,
      type: q.type,
      required: q.required,
      options: Array.isArray(q.options) ? q.options : [],
      maxLength: q.maxLength,
      position: q.position,
    }));
}

function servicePublicTimezone(scope: SiteScope, service: ServiceRecord): string {
  const resource = service.resourceAssignments.map((a) => a.resource).find((r) => r.active) ?? service.resourceAssignments[0]?.resource;
  if (resource) return bookingTimezone(service, resource);
  return isValidTimeZone(scope.site.timezone) ? scope.site.timezone : "America/Guayaquil";
}

export function serializePublicService(scope: SiteScope, service: ServiceRecord) {
  const commercial = commercialDataForService(service);
  const completeness = computeServiceCompleteness(service);
  const timezone = servicePublicTimezone(scope, service);
  return {
    id: service.id,
    productId: service.productId,
    slug: commercial.productSlug,
    sku: commercial.sku,
    name: commercial.name,
    shortDescription: commercial.shortDescription,
    description: commercial.description,
    primaryImageId: commercial.primaryImageId,
    priceCents: commercial.priceCents,
    compareAtPriceCents: commercial.compareAtPriceCents,
    currency: commercial.currency,
    pricePending: commercial.pricePending,
    taxCents: commercial.taxCents,
    totalCents: commercial.totalCents,
    durationMinutes: commercial.durationMinutes,
    modality: commercial.modality,
    timezone,
    attributes: commercial.attributes,
    availability: commercial.availability,
    bookable: completeness.complete,
    availabilityStatus: completeness.complete ? "AVAILABLE" : "INCOMPLETE",
    unavailableReason: completeness.complete ? null : completeness.blockingIssues[0]?.message ?? "Servicio no disponible para reservas en línea.",
    isTestData: service.isTestData,
    minNoticeMinutes: service.minNoticeMinutes,
    maxHorizonDays: service.maxHorizonDays,
    questions: publicQuestions(service),
    cancellationPolicy: service.cancellationPolicy,
    reschedulePolicy: service.reschedulePolicy,
    meetingProvider: service.meetingProvider,
    offer: evaluateProductOffer({
      id: service.product.id,
      status: service.product.status,
      visible: commercial.visible,
      availability: commercial.availability,
      priceCents: commercial.priceCents,
      compareAtPriceCents: commercial.compareAtPriceCents,
      currency: commercial.currency,
      type: service.product.type,
      taxConfig: commercial.taxConfig,
    }),
  };
}

export async function listPublicServices(scope: SiteScope) {
  const rows = await prisma.bookingService.findMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId, active: true, product: { status: "PUBLISHED", type: "BOOKABLE_SERVICE" } },
    include: publicServiceInclude,
    orderBy: [{ product: { sortOrder: "asc" } }, { createdAt: "asc" }],
  });
  const visible = rows.filter((row) => {
    const pub = (row.product.publishedData && typeof row.product.publishedData === "object" ? row.product.publishedData : {}) as Record<string, unknown>;
    return pub.visible !== false && row.product.visible && !isDevTestBlocked(row.product.attributes);
  });
  return { data: visible.map((row) => serializePublicService(scope, row)), meetingProviders: ["MANUAL"] };
}

export async function getPublicService(scope: SiteScope, slug: string) {
  const service = await loadServiceBySlug(scope, slug);
  if (!service.active || service.product.status !== "PUBLISHED" || service.product.type !== "BOOKABLE_SERVICE" || isDevTestBlocked(service.product.attributes)) {
    throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  }
  return { service: serializePublicService(scope, service) };
}

export async function getPublicAvailability(scope: SiteScope, slug: string, query: { from?: string; to?: string; timezone?: string; days?: number }) {
  const service = await loadServiceBySlug(scope, slug);
  if (isDevTestBlocked(service.product.attributes)) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  const completeness = computeServiceCompleteness(service);
  if (!completeness.complete) {
    throw new AppError(409, completeness.blockingIssues[0]?.code ?? "SERVICE_INCOMPLETE", completeness.blockingIssues[0]?.message ?? "El servicio está incompleto y no puede recibir reservas");
  }
  const timezone = servicePublicTimezone(scope, service);
  const now = new Date();
  const today = localDateString(now, timezone);
  const days = query.days ?? 31;
  const from = query.from ?? today;
  const to = query.to ?? addDaysString(from, Math.max(0, days - 1));
  if (query.timezone && !isValidTimeZone(query.timezone)) throw new AppError(400, "INVALID_TIMEZONE", "La zona horaria solicitada no es válida");
  const availability = await getServiceAvailability(scope, service, {
    from,
    to,
    displayTimeZone: query.timezone,
    includeUnavailableDays: true,
    now,
  });
  const publicDays = availability.days.map((day) => ({
    date: day.date,
    timezone: day.timezone,
    displayTimezone: day.displayTimezone,
    available: day.slots.length > 0,
    slots: day.slots.map((slot) => ({
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      localTime: slot.localTime,
      displayTime: slot.displayTime,
      displayDate: slot.displayDate,
    })),
  }));
  return {
    serviceId: availability.serviceId,
    productId: availability.productId,
    slug,
    timezone: availability.timezone,
    displayTimezone: availability.displayTimezone,
    from: availability.from,
    to: availability.to,
    now: availability.now,
    days: publicDays,
    publicCalendarPolicy: "La disponibilidad pública es informativa; el horario solo queda bloqueado cuando el servidor crea un BookingHold válido.",
  };
}

function addDaysString(date: string, days: number): string {
  const d = new Date(date + "T00:00:00.000Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface PublicCustomer {
  id: string;
  email: string;
  tenantId: string;
  siteId: string;
  firstName: string;
  lastName: string;
}

export async function createBookingHold(scope: SiteScope, input: { serviceId?: string; serviceSlug?: string; startsAt: string }, options: { customer?: PublicCustomer | null; sessionKey?: string | null } = {}) {
  const service = input.serviceId
    ? await prisma.bookingService.findFirst({ where: { id: input.serviceId, tenantId: scope.tenantId, siteId: scope.siteId }, include: publicServiceInclude })
    : input.serviceSlug
      ? await loadServiceBySlug(scope, input.serviceSlug)
      : null;
  if (!service || !service.active || isDevTestBlocked(service.product.attributes)) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  const completeness = computeServiceCompleteness(service);
  if (!completeness.complete) throw new AppError(409, completeness.blockingIssues[0]?.code ?? "SERVICE_INCOMPLETE", completeness.blockingIssues[0]?.message ?? "El servicio está incompleto y no puede recibir reservas");
  const commercial = commercialDataForService(service);
  if (!commercial.offer.purchasable || commercial.priceCents == null) throw new AppError(409, "SERVICE_NOT_PURCHASABLE", "El servicio no está disponible comercialmente");
  const now = new Date();
  await expireStaleHoldsAndBookings(scope);
  const rawToken = generateBookingToken();
  const ttlMinutes = env.BOOKING_HOLD_TTL_MINUTES;
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.bookingHold.updateMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "ACTIVE", expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
      await tx.booking.updateMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "PENDING_PAYMENT", holdExpiresAt: { lte: now } }, data: { status: "EXPIRED" } });
      const slot = await findResourceForSlot(scope, service, input.startsAt, tx, now);
      const freshService = await tx.bookingService.findFirst({ where: { id: service.id } });
      if (!freshService) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
      const hold = await tx.bookingHold.create({
        data: {
          tenantId: scope.tenantId,
          siteId: scope.siteId,
          serviceId: service.id,
          resourceId: slot.resource.id,
          customerId: options.customer?.id ?? null,
          sessionKeyHash: options.sessionKey ? bookingTokenHash(options.sessionKey) : null,
          tokenHash: bookingTokenHash(rawToken),
          origin: "PUBLIC",
          status: "ACTIVE",
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          occupancyStartAt: slot.occupancyStartAt,
          occupancyEndAt: slot.occupancyEndAt,
          durationMinutes: service.durationMinutes,
          modality: service.modality,
          timezone: slot.timeZone,
          priceCents: commercial.priceCents!,
          currency: commercial.currency.toUpperCase(),
          expiresAt: new Date(now.getTime() + ttlMinutes * 60_000),
        },
      });
      return { hold, slot };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const displayTimeZone = result.slot.timeZone;
    return {
      holdToken: rawToken,
      hold: {
        id: result.hold.id,
        serviceId: service.id,
        productId: service.productId,
        slug: commercial.productSlug,
        serviceName: commercial.name,
        startsAt: result.hold.startsAt.toISOString(),
        endsAt: result.hold.endsAt.toISOString(),
        timezone: result.hold.timezone,
        expiresAt: result.hold.expiresAt.toISOString(),
        ttlMinutes,
        priceCents: result.hold.priceCents,
        taxCents: commercial.taxCents,
        totalCents: commercial.totalCents,
        currency: result.hold.currency,
        localDate: formatReadableDate(result.hold.startsAt, displayTimeZone),
        localTime: formatLocalTime(result.hold.startsAt, displayTimeZone),
        displayDateTime: formatLocalDateTime(result.hold.startsAt, displayTimeZone),
        modality: result.hold.modality,
        durationMinutes: result.hold.durationMinutes,
        startsAtDisplay: result.hold.startsAt.toISOString(),
      },
    };
  } catch (error) {
    if (isExclusionViolation(error)) throw new AppError(409, "SLOT_UNAVAILABLE", "El horario seleccionado ya no está disponible");
    if (error instanceof AppError) throw error;
    if (typeof error === "object" && error && "code" in error && String((error as { code?: string }).code) === "P2034") {
      throw new AppError(409, "SLOT_UNAVAILABLE", "El horario seleccionado ya no está disponible");
    }
    throw error;
  }
}

export async function getBookingHold(scope: SiteScope, rawToken: string) {
  const hold = await prisma.bookingHold.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, tokenHash: bookingTokenHash(rawToken) } });
  if (!hold) throw new AppError(404, "HOLD_NOT_FOUND", "Bloqueo temporal no encontrado");
  const now = new Date();
  return {
    id: hold.id,
    status: hold.status,
    expiresAt: hold.expiresAt.toISOString(),
    expired: hold.expiresAt <= now,
    remainingSeconds: Math.max(0, Math.floor((hold.expiresAt.getTime() - now.getTime()) / 1000)),
    startsAt: hold.startsAt.toISOString(),
    endsAt: hold.endsAt.toISOString(),
    timezone: hold.timezone,
    priceCents: hold.priceCents,
    currency: hold.currency,
    serviceId: hold.serviceId,
    resourceId: hold.resourceId,
  };
}

export async function releaseBookingHold(scope: SiteScope, rawToken: string) {
  const hold = await prisma.bookingHold.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, tokenHash: bookingTokenHash(rawToken) } });
  if (!hold) throw new AppError(404, "HOLD_NOT_FOUND", "Bloqueo temporal no encontrado");
  if (hold.status === "ACTIVE") await prisma.bookingHold.update({ where: { id: hold.id }, data: { status: "RELEASED" } });
  return { id: hold.id, status: hold.status === "ACTIVE" ? "RELEASED" : hold.status };
}

export interface BookingConfirmationDto {
  id: string;
  bookingNumber: string;
  status: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  localDate: string;
  localTime: string;
  durationMinutes: number;
  modality: string;
  service: { id: string; productId: string; slug: string; name: string; sku: string | null };
  resource: { id: string; name: string; type: string } | null;
  buyer: unknown;
  priceCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  productName: string;
  order: { id: string; orderNumber: string; status: string; paymentStatus: string; totalCents: number; currency: string } | null;
  holdExpiresAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  rescheduleCount: number;
  refundRequired: boolean;
  incidentReason: string | null;
  meetingUrl: string | null;
  meetingProvider: string | null;
  answers: Array<{ questionId: string; label: string; type: string; value: unknown }>;
  allowedActions: { canReschedule: boolean; canCancel: boolean; canDownloadIcs: boolean };
  policy: { cancellation: unknown; reschedule: unknown; isTestPolicy: boolean };
  isTestData: boolean;
  statusHistory?: Array<{ fromStatus: string | null; toStatus: string; note: string | null; createdAt: string }>;
}

function bookingPolicy(booking: { policySnapshot: Prisma.JsonValue; service: { cancellationPolicy: Prisma.JsonValue; reschedulePolicy: Prisma.JsonValue } }) {
  const snapshot = policyObject(booking.policySnapshot);
  return {
    cancellation: snapshot.cancellation ?? booking.service.cancellationPolicy ?? null,
    reschedule: snapshot.reschedule ?? booking.service.reschedulePolicy ?? null,
    isTestPolicy: Boolean(snapshot.isTestPolicy),
  };
}

export function serializePublicBooking(
  booking: Prisma.BookingGetPayload<{
    include: {
      service: { include: { product: true } };
      resource: true;
      order: { select: { id: true; orderNumber: true; status: true; paymentStatus: true; totalCents: true; currency: true } };
      answers: true;
      statusHistory: { orderBy: { createdAt: "desc" } };
    };
  }>,
  options: { includeMeetingUrl: boolean; includeHistory?: boolean }
): BookingConfirmationDto {
  const tz = booking.timezone;
  const policy = bookingPolicy(booking);
  const now = new Date();
  const reschedulePolicy = policyObject(policy.reschedule);
  const cancellationPolicy = policyObject(policy.cancellation);
  const allowRescheduleStatus = ["CONFIRMED", "RESCHEDULED"].includes(booking.status) && booking.startsAt > now && reschedulePolicy.allowCustomerReschedule === true && (typeof reschedulePolicy.minNoticeMinutes !== "number" || booking.startsAt.getTime() - now.getTime() >= reschedulePolicy.minNoticeMinutes * 60_000) && (typeof reschedulePolicy.maxReschedules !== "number" || booking.rescheduleCount < reschedulePolicy.maxReschedules);
  const allowCancelStatus = ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED"].includes(booking.status) && booking.startsAt > now && cancellationPolicy.allowCustomerCancellation === true && (typeof cancellationPolicy.minNoticeMinutes !== "number" || booking.startsAt.getTime() - now.getTime() >= cancellationPolicy.minNoticeMinutes * 60_000);
  const serviceSnapshot = policyObject(booking.serviceSnapshot);
  return {
    id: booking.id,
    bookingNumber: booking.bookingNumber,
    status: booking.status,
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    timezone: tz,
    localDate: formatReadableDate(booking.startsAt, tz),
    localTime: formatLocalTime(booking.startsAt, tz),
    durationMinutes: booking.durationMinutes,
    modality: booking.modality,
    service: { id: booking.service.id, productId: booking.productId, slug: booking.service.product.slug, name: booking.productNameSnapshot, sku: booking.productSkuSnapshot },
    resource: { id: booking.resource.id, name: booking.resource.name, type: booking.resource.type },
    buyer: booking.buyer,
    priceCents: booking.priceCents,
    taxCents: booking.taxCents,
    totalCents: booking.totalCents,
    currency: booking.currency,
    productName: booking.productNameSnapshot,
    order: booking.order ? { id: booking.order.id, orderNumber: booking.order.orderNumber, status: booking.order.status, paymentStatus: booking.order.paymentStatus, totalCents: booking.order.totalCents, currency: booking.order.currency } : null,
    holdExpiresAt: booking.holdExpiresAt?.toISOString() ?? null,
    confirmedAt: booking.confirmedAt?.toISOString() ?? null,
    cancelledAt: booking.cancelledAt?.toISOString() ?? null,
    rescheduleCount: booking.rescheduleCount,
    refundRequired: booking.refundRequired,
    incidentReason: booking.incidentReason,
    meetingUrl: options.includeMeetingUrl && ["CONFIRMED", "RESCHEDULED"].includes(booking.status) && booking.meetingUrl ? booking.meetingUrl : null,
    meetingProvider: options.includeMeetingUrl && booking.meetingUrl ? booking.meetingProvider : null,
    answers: booking.answers.map((a) => ({ questionId: a.questionId, label: a.labelSnapshot, type: a.typeSnapshot, value: a.value })),
    allowedActions: { canReschedule: allowRescheduleStatus, canCancel: allowCancelStatus, canDownloadIcs: ["CONFIRMED", "RESCHEDULED", "COMPLETED", "CANCELLED"].includes(booking.status) },
    policy: { cancellation: policy.cancellation, reschedule: policy.reschedule, isTestPolicy: policy.isTestPolicy || Boolean(serviceSnapshot.isTestData) },
    isTestData: Boolean(serviceSnapshot.isTestData),
    ...(options.includeHistory ? { statusHistory: booking.statusHistory.map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, createdAt: h.createdAt.toISOString() })) } : {}),
  };
}

const publicBookingInclude = {
  service: { include: { product: true } },
  resource: true,
  order: { select: { id: true, orderNumber: true, status: true, paymentStatus: true, totalCents: true, currency: true } },
  answers: true,
  statusHistory: { orderBy: { createdAt: "desc" as const } },
} satisfies Prisma.BookingInclude;

export async function checkoutBooking(
  scope: SiteScope,
  input: {
    holdToken: string;
    firstName: string; lastName: string; email: string; phone: string; country: string; idType: string; idNumber: string;
    billing: Record<string, unknown>; marketingOptIn: boolean; acceptedTerms: true; termsVersion: string;
    expectedTotalCents: number; expectedCurrency: string; idempotencyKey: string;
    answers: Array<{ questionId: string; value: unknown }>;
  },
  options: { customer?: PublicCustomer | null } = {}
) {
  const existingBooking = await prisma.booking.findUnique({
    where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey: input.idempotencyKey } },
    include: { ...publicBookingInclude, order: { include: { items: true } } },
  });
  if (existingBooking) {
    const accessToken = deriveBookingAccessToken(scope.siteId, input.idempotencyKey);
    return {
      order: existingBooking.order ? { id: existingBooking.order.id, orderNumber: existingBooking.order.orderNumber, status: existingBooking.order.status, paymentStatus: existingBooking.order.paymentStatus, subtotalCents: existingBooking.order.subtotalCents, taxCents: existingBooking.order.taxCents, totalCents: existingBooking.order.totalCents, currency: existingBooking.order.currency, items: existingBooking.order.items.map((i) => ({ productName: i.productName, quantity: i.quantity, totalCents: i.totalCents })) } : null,
      booking: serializePublicBooking(existingBooking, { includeMeetingUrl: true }),
      accessToken,
      bookingAccessToken: deriveBookingAccessToken(scope.siteId, `booking-token:${input.idempotencyKey}`),
      paymentRequired: existingBooking.totalCents > 0,
      reused: true,
    };
  }

  const hold = await prisma.bookingHold.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, tokenHash: bookingTokenHash(input.holdToken) } });
  if (!hold) throw new AppError(404, "HOLD_NOT_FOUND", "El bloqueo temporal no existe o no pertenece al sitio");
  if (hold.status !== "ACTIVE") throw new AppError(409, "HOLD_NOT_ACTIVE", "El bloqueo temporal ya no está activo");
  const now = new Date();
  if (hold.expiresAt <= now) {
    await prisma.bookingHold.updateMany({ where: { id: hold.id, status: "ACTIVE" }, data: { status: "EXPIRED" } });
    throw new AppError(409, "HOLD_EXPIRED", "El bloqueo temporal expiró; selecciona nuevamente un horario disponible");
  }
  const service = await prisma.bookingService.findFirst({ where: { id: hold.serviceId, tenantId: scope.tenantId, siteId: scope.siteId }, include: publicServiceInclude });
  if (!service || isDevTestBlocked(service.product.attributes)) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  const completeness = computeServiceCompleteness(service);
  if (!completeness.complete) throw new AppError(409, completeness.blockingIssues[0]?.code ?? "SERVICE_INCOMPLETE", completeness.blockingIssues[0]?.message ?? "El servicio está incompleto");
  const commercial = commercialDataForService(service);
  if (!commercial.offer.purchasable || commercial.priceCents == null) throw new AppError(409, "SERVICE_NOT_PURCHASABLE", "El servicio no está disponible comercialmente");
  if (commercial.priceCents !== hold.priceCents || commercial.currency.toUpperCase() !== hold.currency.toUpperCase()) {
    throw new AppError(409, "PRICE_CHANGED", "El precio del servicio cambió; selecciona nuevamente el horario");
  }
  if (commercial.totalCents !== input.expectedTotalCents || commercial.currency.toUpperCase() !== input.expectedCurrency.toUpperCase()) {
    throw new AppError(409, "TOTAL_CHANGED", "El importe total cambió; revisa y confirma nuevamente la reserva");
  }
  const answers = validateAnswers(service, input.answers);
  const resource = service.resourceAssignments.find((a) => a.resourceId === hold.resourceId && a.resource.active)?.resource;
  if (!resource) throw new AppError(409, "RESOURCE_NOT_ASSIGNED", "El recurso del bloqueo ya no está asignado al servicio");
  const bookingAccessToken = deriveBookingAccessToken(scope.siteId, `booking-token:${input.idempotencyKey}`);
  try {
    const created = await prisma.$transaction(async (tx) => {
      const freshHold = await tx.bookingHold.findUnique({ where: { id: hold.id } });
      if (!freshHold || freshHold.status !== "ACTIVE" || freshHold.expiresAt <= now) throw new AppError(409, "HOLD_EXPIRED", "El bloqueo temporal expiró; selecciona nuevamente un horario disponible");
      const slot = {
        resource,
        timeZone: freshHold.timezone,
        startsAt: freshHold.startsAt,
        endsAt: freshHold.endsAt,
        occupancyStartAt: freshHold.occupancyStartAt,
        occupancyEndAt: freshHold.occupancyEndAt,
      };
      return createBookingOrderInTx(tx, scope, {
        service,
        resource,
        slot,
        buyer: {
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          phone: input.phone,
          country: input.country,
          idType: input.idType,
          idNumber: input.idNumber,
          marketingOptIn: input.marketingOptIn,
        },
        customerId: options.customer?.id ?? null,
        origin: "PUBLIC",
        modality: freshHold.modality,
        answers,
        idempotencyKey: input.idempotencyKey,
        termsVersion: input.termsVersion,
        marketingOptIn: input.marketingOptIn,
        billing: input.billing,
        holdId: freshHold.id,
        holdExpiresAt: freshHold.expiresAt,
        bookingTokenHash: bookingTokenHash(bookingAccessToken),
        now,
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const bookingRow = await prisma.booking.findUniqueOrThrow({ where: { id: created.bookingId }, include: publicBookingInclude });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: created.orderId }, include: { items: true } });
    return {
      order: { id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus, subtotalCents: order.subtotalCents, taxCents: order.taxCents, totalCents: order.totalCents, currency: order.currency, items: order.items.map((i) => ({ productName: i.productName, quantity: i.quantity, totalCents: i.totalCents })) },
      booking: serializePublicBooking(bookingRow, { includeMeetingUrl: true }),
      accessToken: created.accessToken,
      bookingAccessToken,
      paymentRequired: order.totalCents > 0,
      reused: false,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isExclusionViolation(error)) throw new AppError(409, "SLOT_UNAVAILABLE", "El horario seleccionado ya no está disponible");
    if (typeof error === "object" && error && "code" in error) {
      const code = String((error as { code?: string }).code);
      if (code === "P2002") {
        const dup = await prisma.booking.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey: input.idempotencyKey } }, include: { ...publicBookingInclude, order: { include: { items: true } } } });
        if (dup) {
          return {
            order: dup.order ? { id: dup.order.id, orderNumber: dup.order.orderNumber, status: dup.order.status, paymentStatus: dup.order.paymentStatus, subtotalCents: dup.order.subtotalCents, taxCents: dup.order.taxCents, totalCents: dup.order.totalCents, currency: dup.order.currency, items: dup.order.items.map((i) => ({ productName: i.productName, quantity: i.quantity, totalCents: i.totalCents })) } : null,
            booking: serializePublicBooking(dup, { includeMeetingUrl: true }),
            accessToken: deriveBookingAccessToken(scope.siteId, input.idempotencyKey),
            bookingAccessToken,
            paymentRequired: dup.totalCents > 0,
            reused: true,
          };
        }
        throw new AppError(409, "BOOKING_CONFLICT", "Conflicto al generar la reserva; intenta nuevamente");
      }
      if (code === "P2034") throw new AppError(409, "BOOKING_CONFLICT", "Conflicto de concurrencia al generar la reserva; intenta nuevamente");
    }
    throw error;
  }
}

interface BookingAuthContext {
  customer?: PublicCustomer | null;
  orderToken?: string | null;
  bookingToken?: string | null;
}

async function findAuthorizedBooking(scope: SiteScope, bookingNumber: string, auth: BookingAuthContext, includeHistory = true) {
  const booking = await prisma.booking.findFirst({
    where: { tenantId: scope.tenantId, siteId: scope.siteId, bookingNumber },
    include: includeHistory ? publicBookingInclude : { ...publicBookingInclude, statusHistory: undefined },
  });
  if (!booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
  const customerMatches = Boolean(auth.customer && (booking.customerId === auth.customer.id || booking.buyerEmail === auth.customer.email.toLowerCase()));
  const orderTokenMatches = Boolean(auth.orderToken && booking.orderId && (await prisma.order.findFirst({ where: { id: booking.orderId, tenantId: scope.tenantId, siteId: scope.siteId, publicTokenHash: (await import("../commerce/commerce.tokens.js")).sha256(auth.orderToken) } })));
  const bookingTokenMatches = Boolean(auth.bookingToken && booking.accessTokenHash && booking.accessTokenHash === bookingTokenHash(auth.bookingToken));
  if (!customerMatches && !orderTokenMatches && !bookingTokenMatches) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
  return booking;
}

export async function getBookingConfirmation(scope: SiteScope, bookingNumber: string, auth: BookingAuthContext) {
  const booking = await findAuthorizedBooking(scope, bookingNumber, auth, true);
  return { booking: serializePublicBooking(booking as never, { includeMeetingUrl: true, includeHistory: true }) };
}

export async function listCustomerBookings(scope: SiteScope, customer: PublicCustomer) {
  const now = new Date();
  const rows = await prisma.booking.findMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId, OR: [{ customerId: customer.id }, { buyerEmail: customer.email.toLowerCase() }] },
    include: publicBookingInclude,
    orderBy: [{ startsAt: "desc" }],
  });
  const serialize = (row: (typeof rows)[number]) => serializePublicBooking(row as never, { includeMeetingUrl: true });
  const upcoming = rows.filter((b) => b.endsAt >= now && ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED", "PENDING_RESOLUTION"].includes(b.status)).map(serialize);
  const past = rows.filter((b) => !(b.endsAt >= now && ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED", "PENDING_RESOLUTION"].includes(b.status))).map(serialize);
  return { upcoming, past, data: [...upcoming, ...past] };
}

export async function getCustomerBooking(scope: SiteScope, customer: PublicCustomer, bookingId: string) {
  const booking = await prisma.booking.findFirst({ where: { id: bookingId, tenantId: scope.tenantId, siteId: scope.siteId, OR: [{ customerId: customer.id }, { buyerEmail: customer.email.toLowerCase() }] }, include: publicBookingInclude });
  if (!booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
  return { booking: serializePublicBooking(booking as never, { includeMeetingUrl: true, includeHistory: true }) };
}

export async function rescheduleCustomerBooking(scope: SiteScope, customer: PublicCustomer, bookingId: string, input: { startsAt: string; reason?: string }) {
  const result = await rescheduleBooking(scope, { id: customer.id, type: "CUSTOMER", email: customer.email, customerId: customer.id }, bookingId, { startsAt: input.startsAt, reason: input.reason });
  void result;
  return getCustomerBooking(scope, customer, bookingId);
}

export async function cancelCustomerBooking(scope: SiteScope, customer: PublicCustomer, bookingId: string, input: { reason?: string }) {
  await cancelBooking(scope, { id: customer.id, type: "CUSTOMER", email: customer.email, customerId: customer.id }, bookingId, input);
  return getCustomerBooking(scope, customer, bookingId);
}

export async function downloadBookingIcs(scope: SiteScope, bookingNumber: string, auth: BookingAuthContext) {
  const booking = await findAuthorizedBooking(scope, bookingNumber, auth, false);
  const site = await prisma.site.findUnique({ where: { id: scope.siteId }, select: { name: true } });
  const mailCfg = await prisma.mailTransportConfig.findUnique({ where: { siteId_environment: { siteId: scope.siteId, environment: "SANDBOX" } }, select: { fromEmail: true } });
  const ics = buildBookingIcs({
    id: booking.id,
    bookingNumber: booking.bookingNumber,
    status: booking.status,
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    timezone: booking.timezone,
    productName: booking.productNameSnapshot,
    modality: booking.modality,
    meetingUrl: ["CONFIRMED", "RESCHEDULED"].includes(booking.status) ? booking.meetingUrl : null,
    rescheduleCount: booking.rescheduleCount,
    cancelled: booking.status === "CANCELLED",
    siteName: site?.name ?? null,
    organizerEmail: mailCfg?.fromEmail ?? null,
    instructions: "Gracias por tu reserva. Si necesitas cambios, ingresa a tu cuenta o contacta al negocio.",
  });
  return { ics, fileName: icsFileName(booking.bookingNumber), bookingNumber: booking.bookingNumber };
}

export async function getPublicBookingByOrder(scope: SiteScope, orderNumber: string, auth: BookingAuthContext) {
  const order = await prisma.order.findFirst({
    where: { tenantId: scope.tenantId, siteId: scope.siteId, orderNumber },
    include: { booking: { include: publicBookingInclude } },
  });
  if (!order || !order.booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
  return getBookingConfirmation(scope, order.booking.bookingNumber, auth);
}

export { publicServiceInclude };
