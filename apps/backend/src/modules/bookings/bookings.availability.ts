import { Prisma, type AvailabilityExceptionType, type Product } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "../cms/scope.js";
import { evaluateProductOffer, type ProductOffer } from "../commerce/commerce.pricing.js";
import { computeTax } from "../commerce/commerce.checkout.js";
import { publicProductRecord } from "../commerce/commerce.service.js";
import {
  addDays,
  addMinutes,
  dayOfWeekFromDate,
  enumerateDates,
  formatLocalTime,
  isValidMinuteRange,
  isValidTimeZone,
  localDateString,
  localMinutesToUtc,
} from "./bookings.time.js";

export type BookingQueryClient = Prisma.TransactionClient | typeof prisma;

export interface SlotRule {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  label?: string | null;
}

export interface SlotException {
  type: AvailabilityExceptionType;
  startDate: string;
  endDate: string;
  startMinute?: number | null;
  endMinute?: number | null;
  resourceId?: string | null;
  serviceId?: string | null;
}

export interface OccupiedInterval {
  start: Date;
  end: Date;
}

export interface GeneratedSlot {
  startsAt: string;
  endsAt: string;
  occupancyStartAt: string;
  occupancyEndAt: string;
  localTime: string;
  date: string;
  resourceId?: string;
}

export interface SlotComputationInput {
  date: string;
  timeZone: string;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  slotIntervalMinutes: number;
  rules: SlotRule[];
  exceptions: SlotException[];
  occupied: OccupiedInterval[];
  now: Date;
  minNoticeMinutes: number;
  maxHorizonDays: number;
}

function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && aEnd.getTime() > bStart.getTime();
}

/**
 * Motor puro de cálculo de horarios. No consulta la base de datos ni confía en
 * el navegador: recibe reglas, excepciones y ocupación ya resuelta.
 */
export function generateDaySlots(input: SlotComputationInput): GeneratedSlot[] {
  const {
    date,
    timeZone,
    durationMinutes,
    bufferBeforeMinutes,
    bufferAfterMinutes,
    slotIntervalMinutes,
    rules,
    exceptions,
    occupied,
    now,
    minNoticeMinutes,
    maxHorizonDays,
  } = input;

  if (
    !isValidTimeZone(timeZone) ||
    durationMinutes <= 0 ||
    slotIntervalMinutes <= 0 ||
    bufferBeforeMinutes < 0 ||
    bufferAfterMinutes < 0
  ) {
    return [];
  }

  const todayLocal = localDateString(now, timeZone);
  if (date < todayLocal) return [];
  const horizonDate = addDays(todayLocal, Math.max(0, maxHorizonDays));
  if (date > horizonDate) return [];

  const applicable = exceptions.filter((e) => e.startDate <= date && e.endDate >= date);
  const fullDayBlocked = applicable.some(
    (e) =>
      (e.type === "VACATION" || (e.type === "UNAVAILABLE" && e.startMinute == null) || (e.type === "BLOCKED" && e.startMinute == null) || (e.type === "BLOCKED" && e.startMinute != null && e.endMinute == null))
  );
  if (fullDayBlocked) return [];

  const customHours = applicable
    .filter((e) => e.type === "CUSTOM_HOURS" && e.startMinute != null && e.endMinute != null)
    .map((e) => ({ startMinute: e.startMinute!, endMinute: e.endMinute! }))
    .filter((e) => isValidMinuteRange(e.startMinute, e.endMinute));

  const blockedIntervals: Array<{ start: Date; end: Date }> = [];
  for (const e of applicable) {
    if (e.type === "CUSTOM_HOURS") continue;
    if (e.startMinute != null && e.endMinute != null && isValidMinuteRange(e.startMinute, e.endMinute)) {
      const s = localMinutesToUtc(date, e.startMinute, timeZone);
      const en = localMinutesToUtc(date, e.endMinute, timeZone);
      if (s && en) blockedIntervals.push({ start: s, end: en });
    }
  }

  const dow = dayOfWeekFromDate(date);
  const baseIntervals = customHours.length > 0
    ? customHours
    : rules
        .filter((r) => r.dayOfWeek === dow)
        .map((r) => ({ startMinute: r.startMinute, endMinute: r.endMinute }))
        .filter((r) => isValidMinuteRange(r.startMinute, r.endMinute))
        .sort((a, b) => a.startMinute - b.startMinute);

  if (baseIntervals.length === 0) return [];

  const slots: GeneratedSlot[] = [];
  const seen = new Set<string>();

  for (const interval of baseIntervals) {
    for (
      let cursor = interval.startMinute;
      cursor + durationMinutes <= interval.endMinute;
      cursor += slotIntervalMinutes
    ) {
      const endMinute = cursor + durationMinutes;
      const occStartMinute = cursor - bufferBeforeMinutes;
      const occEndMinute = endMinute + bufferAfterMinutes;
      // No generar horarios cuya ocupación efectiva se extienda fuera del intervalo disponible.
      if (occStartMinute < interval.startMinute || occEndMinute > interval.endMinute) continue;

      const startsAt = localMinutesToUtc(date, cursor, timeZone);
      if (!startsAt) continue;
      const endsAt = addMinutes(startsAt, durationMinutes);
      const occStart = addMinutes(startsAt, -bufferBeforeMinutes);
      const occEnd = addMinutes(startsAt, occEndMinute - cursor);

      if (startsAt.getTime() - now.getTime() < minNoticeMinutes * 60_000) continue;
      if (startsAt.getTime() <= now.getTime()) continue;

      const key = startsAt.toISOString();
      if (seen.has(key)) continue;

      const conflictsWithBlock = blockedIntervals.some((b) => rangesOverlap(occStart, occEnd, b.start, b.end));
      if (conflictsWithBlock) continue;

      const conflictsWithOccupied = occupied.some((o) => rangesOverlap(occStart, occEnd, o.start, o.end));
      if (conflictsWithOccupied) continue;

      seen.add(key);
      slots.push({
        startsAt: key,
        endsAt: endsAt.toISOString(),
        occupancyStartAt: occStart.toISOString(),
        occupancyEndAt: occEnd.toISOString(),
        localTime: formatLocalTime(startsAt, timeZone),
        date,
      });
    }
  }

  return slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export const serviceInclude = {
  product: true,
  availabilitySchedule: { include: { rules: true } },
  questions: { where: { active: true }, orderBy: { position: "asc" as const } },
  resourceAssignments: {
    orderBy: { priority: "asc" as const },
    include: {
      resource: { include: { availabilitySchedule: { include: { rules: true } } } },
    },
  },
} satisfies Prisma.BookingServiceInclude;

export type ServiceRecord = Prisma.BookingServiceGetPayload<{ include: typeof serviceInclude }>;

export interface ServiceIssue {
  code: string;
  message: string;
  severity: "BLOCKING" | "WARNING";
}

export interface ServiceCompleteness {
  complete: boolean;
  issues: ServiceIssue[];
  blockingIssues: ServiceIssue[];
  warnings: ServiceIssue[];
}

function publishedData(product: Product): Record<string, unknown> {
  return (product.publishedData && typeof product.publishedData === "object" ? product.publishedData : publicProductRecord(product)) as Record<string, unknown>;
}

export function commercialDataForService(service: Pick<ServiceRecord, "product" | "durationMinutes" | "modality">) {
  const product = service.product;
  const pub = publishedData(product);
  const visible = pub.visible === true;
  const availability = (pub.availability ?? product.availability) as "AVAILABLE" | "COMING_SOON" | "OUT_OF_STOCK" | "UNAVAILABLE";
  const priceCents = typeof pub.priceCents === "number" ? pub.priceCents : null;
  const currency = typeof pub.currency === "string" ? pub.currency : product.currency;
  const compareAtPriceCents = typeof pub.compareAtPriceCents === "number" ? pub.compareAtPriceCents : null;
  const taxConfig = pub.taxConfig ?? null;
  const offer: ProductOffer = evaluateProductOffer({
    id: product.id,
    status: product.status,
    visible,
    availability,
    priceCents,
    compareAtPriceCents,
    currency,
    type: product.type,
    taxConfig,
  });
  const tax = computeTax(priceCents ?? 0, taxConfig);
  return {
    productId: product.id,
    productSlug: product.slug,
    sku: product.sku,
    name: String(pub.name ?? product.name),
    shortDescription: String(pub.shortDescription ?? product.shortDescription ?? ""),
    description: String(pub.description ?? product.description ?? ""),
    primaryImageId: (pub.primaryImageId ?? product.primaryImageId) as string | null,
    priceCents,
    compareAtPriceCents,
    currency,
    taxConfig,
    attributes: (pub.attributes ?? product.attributes ?? {}) as Record<string, unknown>,
    availability,
    visible,
    pricePending: offer.pricePending,
    offer,
    taxCents: tax.taxCents,
    totalCents: tax.totalCents,
    durationMinutes: service.durationMinutes,
    modality: service.modality,
  };
}

export function computeServiceCompleteness(service: ServiceRecord): ServiceCompleteness {
  const issues: ServiceIssue[] = [];
  const block = (code: string, message: string) => issues.push({ code, message, severity: "BLOCKING" });
  const warn = (code: string, message: string) => issues.push({ code, message, severity: "WARNING" });

  if (service.product.type !== "BOOKABLE_SERVICE") {
    block("PRODUCT_NOT_BOOKABLE", "El producto asociado no es de tipo BOOKABLE_SERVICE.");
  }
  const commercial = commercialDataForService(service);
  if (!commercial.offer.purchasable) {
    const reason = commercial.offer.reason ?? "NOT_PURCHASABLE";
    const messages: Record<string, string> = {
      NOT_PUBLISHED: "El producto comercial debe estar publicado.",
      HIDDEN: "El producto comercial está oculto.",
      PRICE_PENDING: "El precio del producto está pendiente de definir.",
      INVALID_PRICE: "El precio del producto no es válido.",
      INVALID_CURRENCY: "La moneda del producto no es válida.",
      INVALID_PROMOTIONAL_PRICE: "El precio promocional del producto no es válido.",
      COMING_SOON: "El producto está marcado como próximamente.",
      OUT_OF_STOCK: "El producto no está disponible.",
      UNAVAILABLE: "El producto no está disponible comercialmente.",
    };
    block(`PRODUCT_${reason}`, messages[reason] ?? "El producto no está habilitado comercialmente.");
  }
  if (commercial.offer.purchasable && computeTax(commercial.priceCents ?? 0, commercial.taxConfig).issue) {
    block("TAX_CONFIG_INCOMPLETE", "La configuración tributaria del producto está incompleta.");
  }
  if (!service.active) block("SERVICE_INACTIVE", "El servicio está inactivo.");
  if (!Number.isFinite(service.durationMinutes) || service.durationMinutes <= 0) {
    block("DURATION_PENDING", "La duración del servicio está pendiente o no es válida.");
  }
  if (service.bufferBeforeMinutes < 0 || service.bufferAfterMinutes < 0) {
    block("INVALID_BUFFERS", "Los tiempos de preparación y descanso no pueden ser negativos.");
  }
  if (service.slotIntervalMinutes <= 0) block("INVALID_SLOT_INTERVAL", "El intervalo entre horarios debe ser mayor a cero.");
  if (service.capacity !== 1) {
    block("CAPACITY_UNSUPPORTED", "En esta fase los servicios deben tener capacidad 1; la capacidad mayor está pendiente.");
  }
  if (service.minNoticeMinutes < 0) block("INVALID_MIN_NOTICE", "La anticipación mínima no puede ser negativa.");
  if (service.maxHorizonDays <= 0) block("INVALID_HORIZON", "El horizonte máximo de agendamiento debe ser mayor a cero.");

  const activeResources = service.resourceAssignments.filter((a) => a.resource.active);
  if (activeResources.length === 0) {
    block("NO_RESOURCE_ASSIGNED", "El servicio no tiene un profesional o recurso activo asociado.");
  }
  if (activeResources.some((a) => a.resource.capacity !== 1)) {
    block("RESOURCE_CAPACITY_UNSUPPORTED", "Los recursos con capacidad distinta de 1 están pendientes para esta fase.");
  }

  const schedules = new Set<string>();
  if (service.availabilitySchedule && service.availabilitySchedule.active && service.availabilitySchedule.rules.length > 0) schedules.add(service.availabilitySchedule.id);
  for (const a of activeResources) {
    if (a.resource.availabilitySchedule?.active && a.resource.availabilitySchedule.rules.length > 0) schedules.add(a.resource.availabilitySchedule.id);
  }
  if (schedules.size === 0) {
    block("NO_AVAILABILITY_SCHEDULE", "El servicio o su recurso no tienen un horario de disponibilidad activo con reglas.");
  }
  const allSchedules = [
    ...(service.availabilitySchedule ? [service.availabilitySchedule] : []),
    ...activeResources.map((a) => a.resource.availabilitySchedule).filter((s): s is NonNullable<typeof s> => Boolean(s)),
  ];
  for (const schedule of allSchedules) {
    if (!isValidTimeZone(schedule.timezone)) block("INVALID_TIMEZONE", `Zona horaria inválida en el horario ${schedule.name}.`);
    if (schedule.rules.some((r) => r.dayOfWeek < 0 || r.dayOfWeek > 6 || !isValidMinuteRange(r.startMinute, r.endMinute))) {
      block("INVALID_AVAILABILITY_RULE", `El horario ${schedule.name} tiene reglas de día u hora inválidas.`);
    }
  }
  for (const q of service.questions) {
    if (q.required && (q.type === "SINGLE_SELECT" || q.type === "MULTI_SELECT") && !Array.isArray(q.options)) {
      block("INVALID_QUESTION", `La pregunta obligatoria "${q.label}" requiere opciones.`);
    }
  }
  if (!service.cancellationPolicy || typeof service.cancellationPolicy !== "object") {
    warn("CANCELLATION_POLICY_PENDING", "La política de cancelación está pendiente de configurar.");
  }
  if (!service.reschedulePolicy || typeof service.reschedulePolicy !== "object") {
    warn("RESCHEDULE_POLICY_PENDING", "La política de reprogramación está pendiente de configurar.");
  }
  if (service.isTestData) {
    warn("TEST_DATA", "Servicio marcado como dato de desarrollo/pruebas.");
  }
  return {
    complete: issues.every((i) => i.severity !== "BLOCKING"),
    issues,
    blockingIssues: issues.filter((i) => i.severity === "BLOCKING"),
    warnings: issues.filter((i) => i.severity === "WARNING"),
  };
}

export function effectiveScheduleFor(service: ServiceRecord, resource: ServiceRecord["resourceAssignments"][number]["resource"]) {
  if (service.availabilitySchedule && service.availabilitySchedule.active) return service.availabilitySchedule;
  if (resource.availabilitySchedule && resource.availabilitySchedule.active) return resource.availabilitySchedule;
  return null;
}

export function bookingTimezone(service: ServiceRecord, resource: ServiceRecord["resourceAssignments"][number]["resource"]): string {
  const schedule = effectiveScheduleFor(service, resource);
  if (schedule && isValidTimeZone(schedule.timezone)) return schedule.timezone;
  if (isValidTimeZone(resource.timezone)) return resource.timezone;
  return "America/Guayaquil";
}

export async function loadService(scope: SiteScope, serviceId: string, client: BookingQueryClient = prisma) {
  const service = await client.bookingService.findFirst({
    where: { id: serviceId, tenantId: scope.tenantId, siteId: scope.siteId },
    include: serviceInclude,
  });
  if (!service) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  return service;
}

export async function loadServiceBySlug(scope: SiteScope, slug: string, client: BookingQueryClient = prisma) {
  const service = await client.bookingService.findFirst({
    where: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      product: { slug, tenantId: scope.tenantId, siteId: scope.siteId },
    },
    include: serviceInclude,
  });
  if (!service) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  return service;
}

export async function expireStaleHoldsAndBookings(scope: Pick<SiteScope, "tenantId" | "siteId">) {
  const now = new Date();
  const releasedHolds = await prisma.bookingHold.updateMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "ACTIVE", expiresAt: { lte: now } },
    data: { status: "EXPIRED" },
  });
  const expiredBookings = await prisma.booking.findMany({
    where: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      status: "PENDING_PAYMENT",
      holdExpiresAt: { lte: now },
    },
    select: { id: true, tenantId: true, siteId: true },
  });
  for (const booking of expiredBookings) {
    await prisma.$transaction(async (tx) => {
      const fresh = await tx.booking.findUnique({ where: { id: booking.id } });
      if (!fresh || fresh.status !== "PENDING_PAYMENT" || !fresh.holdExpiresAt || fresh.holdExpiresAt > now) return;
      await tx.booking.update({ where: { id: fresh.id }, data: { status: "EXPIRED" } });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: fresh.id,
          tenantId: fresh.tenantId,
          siteId: fresh.siteId,
          fromStatus: fresh.status,
          toStatus: "EXPIRED",
          note: "Bloqueo temporal vencido sin pago confirmado; horario liberado",
          changedByType: "SYSTEM",
        },
      });
      await tx.bookingEvent.create({
        data: { bookingId: fresh.id, tenantId: fresh.tenantId, siteId: fresh.siteId, type: "BOOKING_EXPIRED", payload: { holdExpiresAt: fresh.holdExpiresAt?.toISOString() } as Prisma.InputJsonValue },
      });
      await tx.bookingReminder.updateMany({ where: { bookingId: fresh.id, status: "PENDING" }, data: { status: "CANCELLED" } });
    });
  }
  return { releasedHolds: releasedHolds.count, expiredBookings: expiredBookings.length };
}

export async function loadOccupancy(
  scope: Pick<SiteScope, "tenantId" | "siteId">,
  resourceIds: string[],
  fromUtc: Date,
  toUtc: Date,
  client: BookingQueryClient = prisma
): Promise<Map<string, OccupiedInterval[]>> {
  const map = new Map<string, OccupiedInterval[]>();
  if (resourceIds.length === 0) return map;
  const now = new Date();
  const [bookings, holds] = await Promise.all([
    client.booking.findMany({
      where: {
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        resourceId: { in: resourceIds },
        status: { in: ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED"] },
        occupancyStartAt: { lt: toUtc },
        occupancyEndAt: { gt: fromUtc },
        OR: [
          { status: { not: "PENDING_PAYMENT" } },
          { holdExpiresAt: null },
          { holdExpiresAt: { gt: now } },
        ],
      },
      select: { resourceId: true, occupancyStartAt: true, occupancyEndAt: true },
    }),
    client.bookingHold.findMany({
      where: {
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        resourceId: { in: resourceIds },
        status: "ACTIVE",
        expiresAt: { gt: now },
        occupancyStartAt: { lt: toUtc },
        occupancyEndAt: { gt: fromUtc },
      },
      select: { resourceId: true, occupancyStartAt: true, occupancyEndAt: true },
    }),
  ]);
  for (const row of [...bookings, ...holds]) {
    const list = map.get(row.resourceId) ?? [];
    list.push({ start: row.occupancyStartAt, end: row.occupancyEndAt });
    map.set(row.resourceId, list);
  }
  return map;
}

export interface AvailabilityQueryOptions {
  from: string;
  to: string;
  displayTimeZone?: string;
  includeUnavailableDays?: boolean;
  client?: BookingQueryClient;
  now?: Date;
  includeResourceIds?: boolean;
}

export interface AvailabilityDay {
  date: string;
  timezone: string;
  displayTimezone: string;
  slots: Array<{
    startsAt: string;
    endsAt: string;
    localTime: string;
    displayTime?: string;
    displayDate?: string;
    resourceId?: string;
  }>;
}

export async function getServiceAvailability(
  scope: SiteScope,
  service: ServiceRecord,
  options: AvailabilityQueryOptions
): Promise<{ serviceId: string; productId: string; timezone: string; displayTimezone: string; from: string; to: string; now: string; days: AvailabilityDay[]; resourcesCount: number }> {
  const client = options.client ?? prisma;
  const now = options.now ?? new Date();
  const displayTimeZone = options.displayTimeZone && isValidTimeZone(options.displayTimeZone) ? options.displayTimeZone : undefined;
  const dates = enumerateDates(options.from, options.to);
  if (dates.length === 0 || dates.length > 93) throw new AppError(400, "INVALID_DATE_RANGE", "El rango de fechas debe ser de hasta 93 días");
  const fromUtc = new Date(addDays(options.from, -1) + "T00:00:00.000Z");
  const toUtc = new Date(addDays(options.to, 2) + "T00:00:00.000Z");
  const activeResources = service.resourceAssignments.map((a) => a.resource).filter((r) => r.active);
  const resourceIds = activeResources.map((r) => r.id);
  const occupancy = await loadOccupancy(scope, resourceIds, fromUtc, toUtc, client);
  const scheduleIds = [...new Set(activeResources.map((r) => effectiveScheduleFor(service, r)?.id).filter((id): id is string => Boolean(id)))];
  const exceptionsRaw = scheduleIds.length
    ? await client.availabilityException.findMany({
        where: {
          tenantId: scope.tenantId,
          siteId: scope.siteId,
          scheduleId: { in: scheduleIds },
          startDate: { lte: new Date(options.to + "T00:00:00.000Z") },
          endDate: { gte: new Date(options.from + "T00:00:00.000Z") },
          OR: [{ resourceId: null }, { resourceId: { in: resourceIds } }],
        },
      })
    : [];
  const exceptions: SlotException[] = exceptionsRaw
    .filter((e) => (!e.serviceId || e.serviceId === service.id) && (!e.resourceId || resourceIds.includes(e.resourceId)))
    .map((e) => ({
      type: e.type,
      startDate: e.startDate.toISOString().slice(0, 10),
      endDate: e.endDate.toISOString().slice(0, 10),
      startMinute: e.startMinute,
      endMinute: e.endMinute,
      resourceId: e.resourceId,
      serviceId: e.serviceId,
    }));

  const days: AvailabilityDay[] = [];
  let primaryTimezone = activeResources.length ? bookingTimezone(service, activeResources[0]!) : "America/Guayaquil";
  const timezones = new Set<string>();

  for (const date of dates) {
    const byStart = new Map<string, AvailabilityDay["slots"][number]>();
    for (const resource of activeResources) {
      const schedule = effectiveScheduleFor(service, resource);
      if (!schedule) continue;
      const tz = bookingTimezone(service, resource);
      timezones.add(tz);
      const resourceExceptions = exceptions.filter((e) => (!e.resourceId || e.resourceId === resource.id) && (!e.serviceId || e.serviceId === service.id));
      const slots = generateDaySlots({
        date,
        timeZone: tz,
        durationMinutes: service.durationMinutes,
        bufferBeforeMinutes: service.bufferBeforeMinutes,
        bufferAfterMinutes: service.bufferAfterMinutes,
        slotIntervalMinutes: service.slotIntervalMinutes,
        rules: schedule.rules,
        exceptions: resourceExceptions,
        occupied: occupancy.get(resource.id) ?? [],
        now,
        minNoticeMinutes: service.minNoticeMinutes,
        maxHorizonDays: service.maxHorizonDays,
      });
      for (const slot of slots) {
        if (!byStart.has(slot.startsAt)) {
          const startsAtDate = new Date(slot.startsAt);
          const endsAtDate = new Date(slot.endsAt);
          const displayTimeZoneResolved = displayTimeZone ?? tz;
          const entry: AvailabilityDay["slots"][number] = {
            startsAt: slot.startsAt,
            endsAt: slot.endsAt,
            localTime: slot.localTime,
            displayTime: isValidTimeZone(displayTimeZoneResolved) ? formatLocalTime(startsAtDate, displayTimeZoneResolved) : slot.localTime,
            displayDate: isValidTimeZone(displayTimeZoneResolved) ? localDateString(startsAtDate, displayTimeZoneResolved) : date,
          };
          if (options.includeResourceIds) entry.resourceId = resource.id;
          // preserve endsAt consistency in display; endsAt is UTC ISO
          void endsAtDate;
          byStart.set(slot.startsAt, entry);
        }
      }
    }
    const slots = [...byStart.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const dayTimeZone = timezones.size === 1 ? [...timezones][0]! : primaryTimezone;
    days.push({ date, timezone: dayTimeZone, displayTimezone: displayTimeZone ?? dayTimeZone, slots });
  }
  if (timezones.size > 1) primaryTimezone = activeResources.length ? bookingTimezone(service, activeResources[0]!) : primaryTimezone;
  return {
    serviceId: service.id,
    productId: service.productId,
    timezone: primaryTimezone,
    displayTimezone: displayTimeZone ?? primaryTimezone,
    from: options.from,
    to: options.to,
    now: now.toISOString(),
    days,
    resourcesCount: activeResources.length,
  };
}

export interface ResolvedSlot {
  resource: ServiceRecord["resourceAssignments"][number]["resource"];
  timeZone: string;
  startsAt: Date;
  endsAt: Date;
  occupancyStartAt: Date;
  occupancyEndAt: Date;
}

export async function findResourceForSlot(
  scope: SiteScope,
  service: ServiceRecord,
  startsAtIso: string,
  client: BookingQueryClient = prisma,
  now = new Date(),
  preferredResourceId?: string | null
): Promise<ResolvedSlot> {
  const startsAt = new Date(startsAtIso);
  if (!startsAtIso || Number.isNaN(startsAt.getTime())) throw new AppError(400, "INVALID_START_AT", "Horario de inicio inválido");
  const assignedResources = service.resourceAssignments.map((a) => a.resource).filter((r) => r.active);
  if (preferredResourceId && !assignedResources.some((r) => r.id === preferredResourceId)) {
    throw new AppError(400, "INVALID_RESOURCE_ASSIGNMENT", "El recurso seleccionado no está asignado al servicio");
  }
  const activeResources = preferredResourceId ? assignedResources.filter((r) => r.id === preferredResourceId) : assignedResources;
  if (activeResources.length === 0) throw new AppError(409, "NO_RESOURCE_ASSIGNED", "El servicio no tiene recursos activos");
  const resourceIds = activeResources.map((r) => r.id);
  const fromUtc = addMinutes(startsAt, -Math.max(service.bufferBeforeMinutes, 0) - 60);
  const toUtc = addMinutes(startsAt, service.durationMinutes + Math.max(service.bufferAfterMinutes, 0) + 60);
  const occupancy = await loadOccupancy(scope, resourceIds, fromUtc, toUtc, client);
  const scheduleIds = [...new Set(activeResources.map((r) => effectiveScheduleFor(service, r)?.id).filter((id): id is string => Boolean(id)))];
  const exceptionsRaw = scheduleIds.length
    ? await client.availabilityException.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, scheduleId: { in: scheduleIds } } })
    : [];

  for (const resource of activeResources) {
    const schedule = effectiveScheduleFor(service, resource);
    if (!schedule) continue;
    const tz = bookingTimezone(service, resource);
    if (!isValidTimeZone(tz)) continue;
    const localDate = localDateString(startsAt, tz);
    const exceptions: SlotException[] = exceptionsRaw
      .filter((e) => e.scheduleId === schedule.id && (!e.resourceId || e.resourceId === resource.id) && (!e.serviceId || e.serviceId === service.id))
      .filter((e) => e.startDate.toISOString().slice(0, 10) <= localDate && e.endDate.toISOString().slice(0, 10) >= localDate)
      .map((e) => ({
        type: e.type,
        startDate: e.startDate.toISOString().slice(0, 10),
        endDate: e.endDate.toISOString().slice(0, 10),
        startMinute: e.startMinute,
        endMinute: e.endMinute,
        resourceId: e.resourceId,
        serviceId: e.serviceId,
      }));
    const slots = generateDaySlots({
      date: localDate,
      timeZone: tz,
      durationMinutes: service.durationMinutes,
      bufferBeforeMinutes: service.bufferBeforeMinutes,
      bufferAfterMinutes: service.bufferAfterMinutes,
      slotIntervalMinutes: service.slotIntervalMinutes,
      rules: schedule.rules,
      exceptions,
      occupied: occupancy.get(resource.id) ?? [],
      now,
      minNoticeMinutes: service.minNoticeMinutes,
      maxHorizonDays: service.maxHorizonDays,
    });
    const match = slots.find((slot) => slot.startsAt === startsAt.toISOString());
    if (match) {
      return {
        resource,
        timeZone: tz,
        startsAt: new Date(match.startsAt),
        endsAt: new Date(match.endsAt),
        occupancyStartAt: new Date(match.occupancyStartAt),
        occupancyEndAt: new Date(match.occupancyEndAt),
      };
    }
  }
  throw new AppError(409, "SLOT_UNAVAILABLE", "El horario seleccionado ya no está disponible");
}
