import { Prisma, type BookingModality, type BookingResource } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "../cms/scope.js";
import {
  commercialDataForService,
  computeServiceCompleteness,
  findResourceForSlot,
  getServiceAvailability,
  loadService,
  serviceInclude,
  type ServiceRecord,
} from "./bookings.availability.js";
import { createBookingOrderInTx, validateAnswers } from "./bookings.commerce.js";
import {
  addBookingEvent,
  addBookingHistory,
  addBookingOutbox,
  cancelPendingReminders,
  generateBookingToken,
  bookingTokenHash,
  scheduleBookingReminders,
} from "./bookings.workflow.service.js";
import { assertMeetingProviderSupported, listMeetingProviders, validateAuthorizedMeetingUrl } from "./bookings.meeting.js";
import { isValidMinuteRange, isValidTimeZone, localDateString } from "./bookings.time.js";

export function isExclusionViolation(error: unknown): boolean {
  if (error instanceof AppError) return false;
  const text = `${error instanceof Error ? error.message : ""} ${JSON.stringify(error ?? {})}`;
  return /23P01|Booking_resource_no_overlap|BookingHold_resource_no_overlap|exclusion constraint/i.test(text);
}

function serializeQuestions(questions: ServiceRecord["questions"]) {
  return questions.map((q) => ({
    id: q.id,
    key: q.key,
    label: q.label,
    helpText: q.helpText,
    type: q.type,
    required: q.required,
    options: Array.isArray(q.options) ? q.options : [],
    maxLength: q.maxLength,
    position: q.position,
    active: q.active,
  }));
}

export function serializeService(service: ServiceRecord) {
  const commercial = commercialDataForService(service);
  const completeness = computeServiceCompleteness(service);
  const resources = service.resourceAssignments.map((assignment) => ({
    id: assignment.resource.id,
    assignmentId: assignment.id,
    name: assignment.resource.name,
    type: assignment.resource.type,
    email: assignment.resource.email,
    timezone: assignment.resource.timezone,
    capacity: assignment.resource.capacity,
    active: assignment.resource.active,
    isTestData: assignment.resource.isTestData,
    availabilityScheduleId: assignment.resource.availabilityScheduleId,
    priority: assignment.priority,
  }));
  return {
    id: service.id,
    tenantId: service.tenantId,
    siteId: service.siteId,
    productId: service.productId,
    product: {
      id: service.product.id,
      name: service.product.name,
      slug: service.product.slug,
      sku: service.product.sku,
      type: service.product.type,
      status: service.product.status,
      visible: service.product.visible,
      availability: service.product.availability,
      priceCents: service.product.priceCents,
      currency: service.product.currency,
      primaryImageId: service.product.primaryImageId,
    },
    commercial,
    durationMinutes: service.durationMinutes,
    bufferBeforeMinutes: service.bufferBeforeMinutes,
    bufferAfterMinutes: service.bufferAfterMinutes,
    modality: service.modality,
    capacity: service.capacity,
    availabilityScheduleId: service.availabilityScheduleId,
    availabilitySchedule: service.availabilitySchedule
      ? {
          id: service.availabilitySchedule.id,
          name: service.availabilitySchedule.name,
          timezone: service.availabilitySchedule.timezone,
          active: service.availabilitySchedule.active,
          isTestData: service.availabilitySchedule.isTestData,
          rules: service.availabilitySchedule.rules.map((r) => ({ id: r.id, dayOfWeek: r.dayOfWeek, startMinute: r.startMinute, endMinute: r.endMinute, label: r.label })),
        }
      : null,
    minNoticeMinutes: service.minNoticeMinutes,
    maxHorizonDays: service.maxHorizonDays,
    slotIntervalMinutes: service.slotIntervalMinutes,
    cancellationPolicy: service.cancellationPolicy,
    reschedulePolicy: service.reschedulePolicy,
    confirmationRequirements: service.confirmationRequirements,
    reminderOffsetsMinutes: service.reminderOffsetsMinutes,
    followUpDelayMinutes: service.followUpDelayMinutes,
    meetingProvider: service.meetingProvider,
    active: service.active,
    isTestData: service.isTestData,
    internalNotes: service.internalNotes,
    resources,
    resourceIds: resources.map((r) => r.id),
    questions: serializeQuestions(service.questions),
    completeness: {
      complete: completeness.complete,
      issues: completeness.issues,
      blockingIssues: completeness.blockingIssues,
      warnings: completeness.warnings,
    },
    createdAt: service.createdAt.toISOString(),
    updatedAt: service.updatedAt.toISOString(),
  };
}

export function serializeResource(resource: BookingResource, extras: { scheduleName?: string | null; assignmentsCount?: number } = {}) {
  return {
    id: resource.id,
    name: resource.name,
    type: resource.type,
    description: resource.description,
    email: resource.email,
    timezone: resource.timezone,
    capacity: resource.capacity,
    active: resource.active,
    isTestData: resource.isTestData,
    availabilityScheduleId: resource.availabilityScheduleId,
    scheduleName: extras.scheduleName ?? null,
    assignmentsCount: extras.assignmentsCount ?? 0,
    createdAt: resource.createdAt.toISOString(),
    updatedAt: resource.updatedAt.toISOString(),
  };
}

export function serializeSchedule(schedule: Prisma.AvailabilityScheduleGetPayload<{ include: { rules: true; exceptions: true; _count: { select: { services: true; resources: true } } } }>) {
  return {
    id: schedule.id,
    name: schedule.name,
    description: schedule.description,
    timezone: schedule.timezone,
    active: schedule.active,
    isTestData: schedule.isTestData,
    rules: schedule.rules
      .slice()
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute)
      .map((r) => ({ id: r.id, dayOfWeek: r.dayOfWeek, startMinute: r.startMinute, endMinute: r.endMinute, label: r.label })),
    exceptions: schedule.exceptions.map(serializeException),
    servicesCount: schedule._count.services,
    resourcesCount: schedule._count.resources,
    createdAt: schedule.createdAt.toISOString(),
    updatedAt: schedule.updatedAt.toISOString(),
  };
}

export function serializeException(exception: Prisma.AvailabilityExceptionGetPayload<Record<string, never>>) {
  return {
    id: exception.id,
    scheduleId: exception.scheduleId,
    resourceId: exception.resourceId,
    serviceId: exception.serviceId,
    type: exception.type,
    startDate: exception.startDate.toISOString().slice(0, 10),
    endDate: exception.endDate.toISOString().slice(0, 10),
    startMinute: exception.startMinute,
    endMinute: exception.endMinute,
    reason: exception.reason,
    isTestData: exception.isTestData,
    createdAt: exception.createdAt.toISOString(),
  };
}

// ---------- Servicios ----------

async function validateServiceInput(scope: SiteScope, input: { productId: string; resourceIds?: string[]; availabilityScheduleId?: string | null }, existingServiceId?: string) {
  const product = await prisma.product.findFirst({ where: { id: input.productId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!product) throw new AppError(400, "INVALID_PRODUCT_REFERENCE", "El producto seleccionado no pertenece al sitio");
  if (product.type !== "BOOKABLE_SERVICE") throw new AppError(400, "PRODUCT_NOT_BOOKABLE", "Solo se pueden configurar productos de tipo BOOKABLE_SERVICE");
  const duplicate = await prisma.bookingService.findFirst({ where: { productId: input.productId, tenantId: scope.tenantId, siteId: scope.siteId, ...(existingServiceId ? { id: { not: existingServiceId } } : {}) } });
  if (duplicate) throw new AppError(409, "SERVICE_PRODUCT_CONFLICT", "Ese producto ya tiene una configuración de servicio");
  if (input.availabilityScheduleId) {
    const schedule = await prisma.availabilitySchedule.findFirst({ where: { id: input.availabilityScheduleId, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (!schedule) throw new AppError(400, "INVALID_SCHEDULE_REFERENCE", "El horario de disponibilidad no pertenece al sitio");
  }
  const resourceIds = [...new Set(input.resourceIds ?? [])];
  if (resourceIds.length > 0) {
    const found = await prisma.bookingResource.count({ where: { id: { in: resourceIds }, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (found !== resourceIds.length) throw new AppError(400, "INVALID_RESOURCE_REFERENCE", "Uno de los recursos no pertenece al sitio");
  }
}

async function syncQuestions(tx: Prisma.TransactionClient, scope: SiteScope, serviceId: string, questions: Array<{ id?: string; key?: string | null; label: string; helpText?: string | null; type: string; required: boolean; options?: string[] | null; maxLength?: number | null; active: boolean }> | undefined) {
  if (questions === undefined) return;
  const existing = await tx.bookingQuestion.findMany({ where: { serviceId, tenantId: scope.tenantId, siteId: scope.siteId } });
  const keptIds = new Set<string>();
  for (let index = 0; index < questions.length; index += 1) {
    const q = questions[index]!;
    const options = q.type === "SINGLE_SELECT" || q.type === "MULTI_SELECT" ? (q.options ?? []).filter((o) => o.trim().length > 0) : null;
    if (q.required && (q.type === "SINGLE_SELECT" || q.type === "MULTI_SELECT") && (!options || options.length === 0)) {
      throw new AppError(400, "INVALID_QUESTION_OPTIONS", `La pregunta "${q.label}" requiere al menos una opción`);
    }
    const data = {
      key: q.key?.trim() || null,
      label: q.label.trim(),
      helpText: q.helpText?.trim() || null,
      type: q.type as never,
      required: q.required,
      options: options ? (options as Prisma.InputJsonValue) : Prisma.JsonNull,
      maxLength: q.maxLength ?? null,
      position: index,
      active: q.active,
    };
    if (q.id && existing.some((e) => e.id === q.id)) {
      await tx.bookingQuestion.update({ where: { id: q.id }, data });
      keptIds.add(q.id);
    } else {
      const created = await tx.bookingQuestion.create({ data: { ...data, tenantId: scope.tenantId, siteId: scope.siteId, serviceId } });
      keptIds.add(created.id);
    }
  }
  for (const old of existing) {
    if (!keptIds.has(old.id) && old.active) await tx.bookingQuestion.update({ where: { id: old.id }, data: { active: false } });
  }
}

export async function listServices(scope: SiteScope) {
  const rows = await prisma.bookingService.findMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId },
    include: serviceInclude,
    orderBy: [{ active: "desc" }, { createdAt: "asc" }],
  });
  return {
    data: rows.map(serializeService),
    meetingProviders: listMeetingProviders(),
    summary: {
      total: rows.length,
      complete: rows.filter((r) => computeServiceCompleteness(r).complete).length,
      incomplete: rows.filter((r) => !computeServiceCompleteness(r).complete).length,
      active: rows.filter((r) => r.active).length,
    },
  };
}

export async function getServiceAdmin(scope: SiteScope, id: string) {
  return serializeService(await loadService(scope, id));
}

export async function createService(scope: SiteScope, input: Record<string, unknown>) {
  const typed = input as unknown as {
    productId: string;
    durationMinutes: number;
    bufferBeforeMinutes: number;
    bufferAfterMinutes: number;
    modality: BookingModality;
    capacity: number;
    availabilityScheduleId?: string | null;
    minNoticeMinutes: number;
    maxHorizonDays: number;
    slotIntervalMinutes: number;
    cancellationPolicy?: unknown;
    reschedulePolicy?: unknown;
    confirmationRequirements?: unknown;
    reminderOffsetsMinutes?: number[] | null;
    followUpDelayMinutes?: number | null;
    meetingProvider: string;
    active: boolean;
    isTestData: boolean;
    internalNotes?: string | null;
    resourceIds?: string[];
    questions?: Array<{ id?: string; key?: string | null; label: string; helpText?: string | null; type: string; required: boolean; options?: string[] | null; maxLength?: number | null; active: boolean }>;
  };
  await validateServiceInput(scope, typed);
  assertMeetingProviderSupported(typed.meetingProvider);
  const createdId = await prisma.$transaction(async (tx) => {
    const created = await tx.bookingService.create({
      data: {
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        productId: typed.productId,
        durationMinutes: typed.durationMinutes,
        bufferBeforeMinutes: typed.bufferBeforeMinutes,
        bufferAfterMinutes: typed.bufferAfterMinutes,
        modality: typed.modality,
        capacity: typed.capacity,
        availabilityScheduleId: typed.availabilityScheduleId ?? null,
        minNoticeMinutes: typed.minNoticeMinutes,
        maxHorizonDays: typed.maxHorizonDays,
        slotIntervalMinutes: typed.slotIntervalMinutes,
        cancellationPolicy: (typed.cancellationPolicy ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        reschedulePolicy: (typed.reschedulePolicy ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        confirmationRequirements: (typed.confirmationRequirements ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        reminderOffsetsMinutes: (typed.reminderOffsetsMinutes ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        followUpDelayMinutes: typed.followUpDelayMinutes ?? null,
        meetingProvider: typed.meetingProvider,
        active: typed.active,
        isTestData: typed.isTestData,
        internalNotes: typed.internalNotes?.trim() || null,
      },
    });
    const resourceIds = [...new Set(typed.resourceIds ?? [])];
    if (resourceIds.length) {
      await tx.bookingResourceAssignment.createMany({
        data: resourceIds.map((resourceId, index) => ({ tenantId: scope.tenantId, siteId: scope.siteId, serviceId: created.id, resourceId, priority: index })),
      });
    }
    await syncQuestions(tx, scope, created.id, typed.questions);
    return created.id;
  });
  return getServiceAdmin(scope, createdId);
}

export async function updateService(scope: SiteScope, id: string, input: Record<string, unknown>) {
  const existing = await prisma.bookingService.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!existing) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  const typed = input as unknown as Parameters<typeof createService>[1];
  await validateServiceInput(scope, typed as never, id);
  if (typeof (typed as { meetingProvider?: string }).meetingProvider === "string") assertMeetingProviderSupported((typed as { meetingProvider: string }).meetingProvider);
  await prisma.$transaction(async (tx) => {
    await tx.bookingService.update({
      where: { id },
      data: {
        productId: (typed as { productId: string }).productId,
        durationMinutes: (typed as { durationMinutes: number }).durationMinutes,
        bufferBeforeMinutes: (typed as { bufferBeforeMinutes: number }).bufferBeforeMinutes,
        bufferAfterMinutes: (typed as { bufferAfterMinutes: number }).bufferAfterMinutes,
        modality: (typed as { modality: BookingModality }).modality,
        capacity: (typed as { capacity: number }).capacity,
        availabilityScheduleId: (typed as { availabilityScheduleId?: string | null }).availabilityScheduleId ?? null,
        minNoticeMinutes: (typed as { minNoticeMinutes: number }).minNoticeMinutes,
        maxHorizonDays: (typed as { maxHorizonDays: number }).maxHorizonDays,
        slotIntervalMinutes: (typed as { slotIntervalMinutes: number }).slotIntervalMinutes,
        cancellationPolicy: ((typed as { cancellationPolicy?: unknown }).cancellationPolicy ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        reschedulePolicy: ((typed as { reschedulePolicy?: unknown }).reschedulePolicy ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        confirmationRequirements: ((typed as { confirmationRequirements?: unknown }).confirmationRequirements ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        reminderOffsetsMinutes: ((typed as { reminderOffsetsMinutes?: number[] | null }).reminderOffsetsMinutes ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        followUpDelayMinutes: (typed as { followUpDelayMinutes?: number | null }).followUpDelayMinutes ?? null,
        meetingProvider: (typed as { meetingProvider?: string }).meetingProvider ?? "MANUAL",
        active: (typed as { active: boolean }).active,
        isTestData: (typed as { isTestData: boolean }).isTestData,
        internalNotes: (typed as { internalNotes?: string | null }).internalNotes?.trim() || null,
      },
    });
    const resourceIds = (typed as { resourceIds?: string[] }).resourceIds;
    if (resourceIds !== undefined) {
      await tx.bookingResourceAssignment.deleteMany({ where: { serviceId: id, tenantId: scope.tenantId, siteId: scope.siteId } });
      const unique = [...new Set(resourceIds)];
      if (unique.length) {
        await tx.bookingResourceAssignment.createMany({ data: unique.map((resourceId, index) => ({ tenantId: scope.tenantId, siteId: scope.siteId, serviceId: id, resourceId, priority: index })) });
      }
    }
    await syncQuestions(tx, scope, id, (typed as { questions?: Parameters<typeof syncQuestions>[3] }).questions);
  });
  return getServiceAdmin(scope, id);
}

export async function deleteService(scope: SiteScope, id: string) {
  const existing = await prisma.bookingService.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId }, include: { _count: { select: { bookings: true, holds: true } } } });
  if (!existing) throw new AppError(404, "SERVICE_NOT_FOUND", "Servicio no encontrado");
  if (existing._count.bookings > 0 || existing._count.holds > 0) throw new AppError(409, "SERVICE_IN_USE", "El servicio tiene reservas o bloqueos asociados; desactívalo en lugar de eliminarlo");
  await prisma.bookingService.delete({ where: { id } });
  return { id };
}

// ---------- Recursos ----------

export async function listResources(scope: SiteScope) {
  const rows = await prisma.bookingResource.findMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId },
    include: { availabilitySchedule: { select: { name: true } }, _count: { select: { assignments: true, bookings: true } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  return rows.map((row) => serializeResource(row, { scheduleName: row.availabilitySchedule?.name ?? null, assignmentsCount: row._count.assignments }));
}

export async function createResource(scope: SiteScope, input: Record<string, unknown>) {
  const typed = input as unknown as {
    name: string; type: "PERSON" | "ROOM" | "SPACE" | "EQUIPMENT" | "OTHER"; description?: string | null; email?: string | null; timezone: string; capacity: number; active: boolean; isTestData: boolean; availabilityScheduleId?: string | null;
  };
  if (!isValidTimeZone(typed.timezone)) throw new AppError(400, "INVALID_TIMEZONE", "La zona horaria IANA no es válida");
  if (typed.availabilityScheduleId) {
    const schedule = await prisma.availabilitySchedule.findFirst({ where: { id: typed.availabilityScheduleId, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (!schedule) throw new AppError(400, "INVALID_SCHEDULE_REFERENCE", "El horario de disponibilidad no pertenece al sitio");
  }
  const created = await prisma.bookingResource.create({
    data: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      name: typed.name.trim(),
      type: typed.type,
      description: typed.description?.trim() || null,
      email: typed.email?.trim() || null,
      timezone: typed.timezone.trim(),
      capacity: typed.capacity,
      active: typed.active,
      isTestData: typed.isTestData,
      availabilityScheduleId: typed.availabilityScheduleId ?? null,
    },
    include: { availabilitySchedule: { select: { name: true } }, _count: { select: { assignments: true } } },
  });
  return serializeResource(created, { scheduleName: created.availabilitySchedule?.name ?? null, assignmentsCount: created._count.assignments });
}

export async function updateResource(scope: SiteScope, id: string, input: Record<string, unknown>) {
  const existing = await prisma.bookingResource.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!existing) throw new AppError(404, "RESOURCE_NOT_FOUND", "Recurso no encontrado");
  const typed = input as unknown as Parameters<typeof createResource>[1];
  if (!isValidTimeZone((typed as { timezone: string }).timezone)) throw new AppError(400, "INVALID_TIMEZONE", "La zona horaria IANA no es válida");
  if ((typed as { availabilityScheduleId?: string | null }).availabilityScheduleId) {
    const schedule = await prisma.availabilitySchedule.findFirst({ where: { id: (typed as { availabilityScheduleId: string }).availabilityScheduleId, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (!schedule) throw new AppError(400, "INVALID_SCHEDULE_REFERENCE", "El horario de disponibilidad no pertenece al sitio");
  }
  const updated = await prisma.bookingResource.update({
    where: { id },
    data: {
      name: (typed as { name: string }).name.trim(),
      type: (typed as { type: BookingResource["type"] }).type,
      description: (typed as { description?: string | null }).description?.trim() || null,
      email: (typed as { email?: string | null }).email?.trim() || null,
      timezone: (typed as { timezone: string }).timezone.trim(),
      capacity: (typed as { capacity: number }).capacity,
      active: (typed as { active: boolean }).active,
      isTestData: (typed as { isTestData: boolean }).isTestData,
      availabilityScheduleId: (typed as { availabilityScheduleId?: string | null }).availabilityScheduleId ?? null,
    },
    include: { availabilitySchedule: { select: { name: true } }, _count: { select: { assignments: true } } },
  });
  return serializeResource(updated, { scheduleName: updated.availabilitySchedule?.name ?? null, assignmentsCount: updated._count.assignments });
}

export async function deleteResource(scope: SiteScope, id: string) {
  const existing = await prisma.bookingResource.findFirst({
    where: { id, tenantId: scope.tenantId, siteId: scope.siteId },
    include: { _count: { select: { assignments: true, bookings: true, holds: true, exceptions: true } } },
  });
  if (!existing) throw new AppError(404, "RESOURCE_NOT_FOUND", "Recurso no encontrado");
  if (existing._count.assignments + existing._count.bookings + existing._count.holds + existing._count.exceptions > 0) {
    throw new AppError(409, "RESOURCE_IN_USE", "El recurso tiene servicios, reservas o excepciones asociadas; desactívalo en lugar de eliminarlo");
  }
  await prisma.bookingResource.delete({ where: { id } });
  return { id };
}

// ---------- Horarios y excepciones ----------

const scheduleInclude = { rules: true, exceptions: { orderBy: { startDate: "asc" as const } }, _count: { select: { services: true, resources: true } } } satisfies Prisma.AvailabilityScheduleInclude;

function validateRules(rules: Array<{ dayOfWeek: number; startMinute: number; endMinute: number }>) {
  for (const rule of rules) {
    if (rule.dayOfWeek < 0 || rule.dayOfWeek > 6) throw new AppError(400, "INVALID_AVAILABILITY_RULE", "Día de la semana inválido");
    if (!isValidMinuteRange(rule.startMinute, rule.endMinute)) throw new AppError(400, "INVALID_AVAILABILITY_RULE", "El intervalo horario debe tener inicio menor que fin dentro del día");
  }
}

export async function listSchedules(scope: SiteScope) {
  const rows = await prisma.availabilitySchedule.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, include: scheduleInclude, orderBy: [{ active: "desc" }, { name: "asc" }] });
  return rows.map(serializeSchedule);
}

export async function createSchedule(scope: SiteScope, input: Record<string, unknown>) {
  const typed = input as unknown as { name: string; description?: string | null; timezone: string; active: boolean; isTestData: boolean; rules: Array<{ dayOfWeek: number; startMinute: number; endMinute: number; label?: string | null }> };
  if (!isValidTimeZone(typed.timezone)) throw new AppError(400, "INVALID_TIMEZONE", "La zona horaria IANA no es válida");
  validateRules(typed.rules);
  const created = await prisma.availabilitySchedule.create({
    data: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      name: typed.name.trim(),
      description: typed.description?.trim() || null,
      timezone: typed.timezone.trim(),
      active: typed.active,
      isTestData: typed.isTestData,
      rules: { create: typed.rules.map((r) => ({ dayOfWeek: r.dayOfWeek, startMinute: r.startMinute, endMinute: r.endMinute, label: r.label?.trim() || null })) },
    },
    include: scheduleInclude,
  });
  return serializeSchedule(created);
}

export async function updateSchedule(scope: SiteScope, id: string, input: Record<string, unknown>) {
  const existing = await prisma.availabilitySchedule.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!existing) throw new AppError(404, "SCHEDULE_NOT_FOUND", "Horario no encontrado");
  const typed = input as unknown as Parameters<typeof createSchedule>[1];
  if (!isValidTimeZone((typed as { timezone: string }).timezone)) throw new AppError(400, "INVALID_TIMEZONE", "La zona horaria IANA no es válida");
  validateRules((typed as { rules: Array<{ dayOfWeek: number; startMinute: number; endMinute: number }> }).rules);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.availabilityRule.deleteMany({ where: { scheduleId: id } });
    return tx.availabilitySchedule.update({
      where: { id },
      data: {
        name: (typed as { name: string }).name.trim(),
        description: (typed as { description?: string | null }).description?.trim() || null,
        timezone: (typed as { timezone: string }).timezone.trim(),
        active: (typed as { active: boolean }).active,
        isTestData: (typed as { isTestData: boolean }).isTestData,
        rules: { create: (typed as { rules: Array<{ dayOfWeek: number; startMinute: number; endMinute: number; label?: string | null }> }).rules.map((r) => ({ dayOfWeek: r.dayOfWeek, startMinute: r.startMinute, endMinute: r.endMinute, label: r.label?.trim() || null })) },
      },
      include: scheduleInclude,
    });
  });
  return serializeSchedule(updated);
}

export async function deleteSchedule(scope: SiteScope, id: string) {
  const existing = await prisma.availabilitySchedule.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId }, include: { _count: { select: { services: true, resources: true } } } });
  if (!existing) throw new AppError(404, "SCHEDULE_NOT_FOUND", "Horario no encontrado");
  if (existing._count.services + existing._count.resources > 0) throw new AppError(409, "SCHEDULE_IN_USE", "El horario está asociado a servicios o recursos; desactívalo o reasígnalos primero");
  await prisma.availabilitySchedule.delete({ where: { id } });
  return { id };
}

export async function listExceptions(scope: SiteScope, query: { scheduleId?: string; from?: string; to?: string; resourceId?: string; serviceId?: string } = {}) {
  const where: Prisma.AvailabilityExceptionWhereInput = { tenantId: scope.tenantId, siteId: scope.siteId };
  if (query.scheduleId) where.scheduleId = query.scheduleId;
  if (query.resourceId) where.resourceId = query.resourceId;
  if (query.serviceId) where.serviceId = query.serviceId;
  if (query.from) where.endDate = { gte: new Date(query.from + "T00:00:00.000Z") };
  if (query.to) where.startDate = { lte: new Date(query.to + "T00:00:00.000Z") };
  const rows = await prisma.availabilityException.findMany({ where, orderBy: [{ startDate: "asc" }, { startMinute: "asc" }] });
  return rows.map(serializeException);
}

export async function createException(scope: SiteScope, actorId: string, input: Record<string, unknown>) {
  const typed = input as unknown as {
    scheduleId: string; resourceId?: string | null; serviceId?: string | null; type: "UNAVAILABLE" | "VACATION" | "BLOCKED" | "CUSTOM_HOURS";
    startDate: string; endDate: string; startMinute?: number | null; endMinute?: number | null; reason?: string | null; isTestData: boolean;
  };
  const schedule = await prisma.availabilitySchedule.findFirst({ where: { id: typed.scheduleId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!schedule) throw new AppError(400, "INVALID_SCHEDULE_REFERENCE", "El horario no pertenece al sitio");
  if (typed.endDate < typed.startDate) throw new AppError(400, "INVALID_EXCEPTION_RANGE", "La fecha final no puede ser anterior a la inicial");
  if (typed.resourceId) {
    const resource = await prisma.bookingResource.findFirst({ where: { id: typed.resourceId, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (!resource) throw new AppError(400, "INVALID_RESOURCE_REFERENCE", "El recurso no pertenece al sitio");
  }
  if (typed.serviceId) {
    const service = await prisma.bookingService.findFirst({ where: { id: typed.serviceId, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (!service) throw new AppError(400, "INVALID_SERVICE_REFERENCE", "El servicio no pertenece al sitio");
  }
  const hasMinutes = typed.startMinute != null || typed.endMinute != null;
  if (hasMinutes) {
    if (typed.startMinute == null || typed.endMinute == null || !isValidMinuteRange(typed.startMinute, typed.endMinute)) {
      throw new AppError(400, "INVALID_EXCEPTION_TIME", "El intervalo de excepción debe tener inicio menor que fin dentro del día");
    }
  }
  if (typed.type === "CUSTOM_HOURS" && (!hasMinutes || typed.startDate !== typed.endDate)) {
    throw new AppError(400, "INVALID_CUSTOM_HOURS", "Los horarios personalizados requieren una sola fecha e intervalo horario");
  }
  if ((typed.type === "VACATION") && hasMinutes) {
    throw new AppError(400, "INVALID_VACATION_RANGE", "Las vacaciones bloquean días completos");
  }
  const created = await prisma.availabilityException.create({
    data: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      scheduleId: typed.scheduleId,
      resourceId: typed.resourceId ?? null,
      serviceId: typed.serviceId ?? null,
      type: typed.type,
      startDate: new Date(typed.startDate + "T00:00:00.000Z"),
      endDate: new Date(typed.endDate + "T00:00:00.000Z"),
      startMinute: typed.startMinute ?? null,
      endMinute: typed.endMinute ?? null,
      reason: typed.reason?.trim() || null,
      isTestData: typed.isTestData,
      createdById: actorId,
    },
  });
  return serializeException(created);
}

export async function updateException(scope: SiteScope, id: string, input: Record<string, unknown>) {
  const existing = await prisma.availabilityException.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!existing) throw new AppError(404, "EXCEPTION_NOT_FOUND", "Excepción no encontrada");
  const typed = input as unknown as Parameters<typeof createException>[2];
  if ((typed as { scheduleId: string }).scheduleId !== existing.scheduleId) throw new AppError(400, "INVALID_EXCEPTION_SCHEDULE", "No se puede cambiar el horario de una excepción existente");
  const t = typed as unknown as { resourceId?: string | null; serviceId?: string | null; type: "UNAVAILABLE" | "VACATION" | "BLOCKED" | "CUSTOM_HOURS"; startDate: string; endDate: string; startMinute?: number | null; endMinute?: number | null; reason?: string | null; isTestData: boolean };
  if (t.endDate < t.startDate) throw new AppError(400, "INVALID_EXCEPTION_RANGE", "La fecha final no puede ser anterior a la inicial");
  const hasMinutes = t.startMinute != null || t.endMinute != null;
  if (hasMinutes && (t.startMinute == null || t.endMinute == null || !isValidMinuteRange(t.startMinute, t.endMinute))) throw new AppError(400, "INVALID_EXCEPTION_TIME", "El intervalo de excepción no es válido");
  if (t.type === "CUSTOM_HOURS" && (!hasMinutes || t.startDate !== t.endDate)) throw new AppError(400, "INVALID_CUSTOM_HOURS", "Los horarios personalizados requieren una sola fecha e intervalo horario");
  const updated = await prisma.availabilityException.update({
    where: { id },
    data: {
      resourceId: t.resourceId ?? null,
      serviceId: t.serviceId ?? null,
      type: t.type,
      startDate: new Date(t.startDate + "T00:00:00.000Z"),
      endDate: new Date(t.endDate + "T00:00:00.000Z"),
      startMinute: t.startMinute ?? null,
      endMinute: t.endMinute ?? null,
      reason: t.reason?.trim() || null,
      isTestData: t.isTestData,
    },
  });
  return serializeException(updated);
}

export async function deleteException(scope: SiteScope, id: string) {
  const existing = await prisma.availabilityException.findFirst({ where: { id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!existing) throw new AppError(404, "EXCEPTION_NOT_FOUND", "Excepción no encontrada");
  await prisma.availabilityException.delete({ where: { id } });
  return { id };
}

// ---------- Reservas administrativas ----------

const bookingListInclude = {
  service: { include: { product: { select: { name: true, slug: true, sku: true, priceCents: true, currency: true, status: true } } } },
  resource: { select: { id: true, name: true, type: true, timezone: true } },
  order: { select: { id: true, orderNumber: true, status: true, paymentStatus: true, totalCents: true, currency: true } },
} satisfies Prisma.BookingInclude;

type BookingListRecord = Prisma.BookingGetPayload<{ include: typeof bookingListInclude }>;

export function serializeBookingSummary(booking: BookingListRecord) {
  return {
    id: booking.id,
    bookingNumber: booking.bookingNumber,
    status: booking.status,
    origin: booking.origin,
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    occupancyStartAt: booking.occupancyStartAt.toISOString(),
    occupancyEndAt: booking.occupancyEndAt.toISOString(),
    timezone: booking.timezone,
    durationMinutes: booking.durationMinutes,
    modality: booking.modality,
    serviceId: booking.serviceId,
    serviceName: booking.productNameSnapshot,
    serviceSlug: booking.service.product.slug,
    productId: booking.productId,
    resource: booking.resource,
    buyerName: booking.buyerName,
    buyerEmail: booking.buyerEmail,
    priceCents: booking.priceCents,
    currency: booking.currency,
    totalCents: booking.totalCents,
    order: booking.order ? { id: booking.order.id, orderNumber: booking.order.orderNumber, status: booking.order.status, paymentStatus: booking.order.paymentStatus, totalCents: booking.order.totalCents, currency: booking.order.currency } : null,
    holdExpiresAt: booking.holdExpiresAt?.toISOString() ?? null,
    meetingProvider: booking.meetingProvider,
    hasMeetingLink: Boolean(booking.meetingUrl),
    refundRequired: booking.refundRequired,
    incidentReason: booking.incidentReason,
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}

function dateRangeUtc(from: string, to: string, timeZone: string) {
  const isDateOnly = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (isDateOnly(from) && isDateOnly(to)) {
    const start = new Date(`${from}T00:00:00.000Z`);
    const end = new Date(`${to}T23:59:59.999Z`);
    // Ajustar al huso del sitio usando el motor de zonas: rango amplio seguro.
    const offsetProbe = new Date(`${from}T12:00:00.000Z`);
    const local = localDateString(offsetProbe, timeZone);
    void local;
    return { start, end };
  }
  return { start: new Date(from), end: new Date(to) };
}

export async function listAdminBookings(scope: SiteScope, query: { serviceId?: string; resourceId?: string; status?: string; modality?: string; from?: string; to?: string; search?: string; sort?: string; page: number; pageSize: number }) {
  const where: Prisma.BookingWhereInput = { tenantId: scope.tenantId, siteId: scope.siteId };
  if (query.serviceId) where.serviceId = query.serviceId;
  if (query.resourceId) where.resourceId = query.resourceId;
  if (query.status) where.status = query.status as never;
  if (query.modality) where.modality = query.modality as never;
  if (query.from || query.to) {
    const from = query.from || "1970-01-01";
    const to = query.to || "2999-12-31";
    const range = dateRangeUtc(from, to, scope.site.timezone);
    where.startsAt = { gte: range.start, lte: range.end };
  }
  if (query.search) {
    where.OR = [
      { bookingNumber: { contains: query.search, mode: "insensitive" } },
      { buyerEmail: { contains: query.search, mode: "insensitive" } },
      { buyerName: { contains: query.search, mode: "insensitive" } },
      { order: { orderNumber: { contains: query.search, mode: "insensitive" } } },
    ];
  }
  const [rows, total, groupRows] = await Promise.all([
    prisma.booking.findMany({ where, include: bookingListInclude, orderBy: [{ startsAt: query.sort === "starts_asc" ? "asc" : "desc" }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.booking.count({ where }),
    prisma.booking.groupBy({ by: ["status"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true } }),
  ]);
  const now = new Date();
  const [todayCount, upcomingCount, pendingResolution] = await Promise.all([
    prisma.booking.count({ where: { tenantId: scope.tenantId, siteId: scope.siteId, startsAt: { gte: startOfDayUtc(now, scope.site.timezone) }, status: { in: ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED"] } } }),
    prisma.booking.count({ where: { tenantId: scope.tenantId, siteId: scope.siteId, startsAt: { gte: now }, status: { in: ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED"] } } }),
    prisma.booking.count({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "PENDING_RESOLUTION" } }),
  ]);
  const stats = { total, today: todayCount, upcoming: upcomingCount, pendingPayment: 0, confirmed: 0, rescheduled: 0, completed: 0, cancelled: 0, expired: 0, noShow: 0, pendingResolution };
  for (const group of groupRows) {
    const status = group.status;
    const count = group._count._all;
    if (status === "PENDING_PAYMENT") stats.pendingPayment = count;
    if (status === "CONFIRMED") stats.confirmed = count;
    if (status === "RESCHEDULED") stats.rescheduled = count;
    if (status === "COMPLETED") stats.completed = count;
    if (status === "CANCELLED") stats.cancelled = count;
    if (status === "EXPIRED") stats.expired = count;
    if (status === "NO_SHOW") stats.noShow = count;
  }
  return { data: rows.map(serializeBookingSummary), total, page: query.page, pageSize: query.pageSize, stats };
}

function startOfDayUtc(date: Date, timeZone: string): Date {
  const localDate = localDateString(date, timeZone);
  const [y, m, d] = localDate.split("-").map(Number);
  // Encontrar el UTC correspondiente a medianoche local iterando offset.
  let guess = Date.UTC(y!, m! - 1, d!, 0, 0, 0);
  for (let i = 0; i < 3; i += 1) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
    const offset = asUtc - guess;
    const next = Date.UTC(y!, m! - 1, d!, 0, 0, 0) - offset;
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

export async function getAdminBooking(scope: SiteScope, id: string) {
  const booking = await prisma.booking.findFirst({
    where: { id, tenantId: scope.tenantId, siteId: scope.siteId },
    include: {
      service: { include: { product: true } },
      resource: true,
      customer: true,
      hold: true,
      order: {
        include: {
          items: true,
          payments: { orderBy: { createdAt: "desc" }, include: { reconciliations: { orderBy: { createdAt: "desc" } }, history: { orderBy: { createdAt: "desc" } }, providerConfig: { select: { provider: true, displayName: true, environment: true } } } },
          history: { orderBy: { createdAt: "desc" } },
          events: { orderBy: { createdAt: "desc" }, take: 50 },
        },
      },
      answers: { include: { question: { select: { id: true, key: true, label: true, type: true, position: true } } }, orderBy: { createdAt: "asc" } },
      statusHistory: { orderBy: { createdAt: "desc" } },
      events: { orderBy: { createdAt: "desc" }, take: 100 },
      reminders: { orderBy: { dueAt: "asc" } },
    },
  });
  if (!booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
  const paid = booking.order?.paymentStatus === "PAID";
  return {
    id: booking.id,
    bookingNumber: booking.bookingNumber,
    status: booking.status,
    origin: booking.origin,
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    occupancyStartAt: booking.occupancyStartAt.toISOString(),
    occupancyEndAt: booking.occupancyEndAt.toISOString(),
    timezone: booking.timezone,
    durationMinutes: booking.durationMinutes,
    modality: booking.modality,
    buyer: booking.buyer,
    buyerName: booking.buyerName,
    buyerEmail: booking.buyerEmail,
    productName: booking.productNameSnapshot,
    productSku: booking.productSkuSnapshot,
    priceCents: booking.priceCents,
    taxCents: booking.taxCents,
    totalCents: booking.totalCents,
    currency: booking.currency,
    serviceIds: { serviceId: booking.serviceId, productId: booking.productId, resourceId: booking.resourceId },
    service: { id: booking.service.id, name: booking.service.product.name, slug: booking.service.product.slug, durationMinutes: booking.service.durationMinutes, modality: booking.service.modality, active: booking.service.active, isTestData: booking.service.isTestData },
    resource: { id: booking.resource.id, name: booking.resource.name, type: booking.resource.type, timezone: booking.resource.timezone, email: booking.resource.email, isTestData: booking.resource.isTestData },
    customer: booking.customer ? { id: booking.customer.id, email: booking.customer.email, firstName: booking.customer.firstName, lastName: booking.customer.lastName, phone: booking.customer.phone, accountStatus: booking.customer.accountStatus } : null,
    order: booking.order ? {
      id: booking.order.id,
      orderNumber: booking.order.orderNumber,
      status: booking.order.status,
      paymentStatus: booking.order.paymentStatus,
      fulfillmentStatus: booking.order.fulfillmentStatus,
      subtotalCents: booking.order.subtotalCents,
      taxCents: booking.order.taxCents,
      totalCents: booking.order.totalCents,
      currency: booking.order.currency,
      items: booking.order.items.map((i) => ({ id: i.id, productId: i.productId, productName: i.productName, sku: i.sku, productType: i.productType, unitPriceCents: i.unitPriceCents, taxCents: i.taxCents, totalCents: i.totalCents, currency: i.currency, metadata: i.metadata })),
      payments: booking.order.payments.map((p) => ({ id: p.id, provider: p.provider, providerName: p.providerConfig?.displayName ?? p.provider, environment: p.environment, status: p.status, amountCents: p.amountCents, confirmedAmountCents: p.confirmedAmountCents, currency: p.currency, externalReference: p.externalReference, failureCode: p.failureCode, failureMessage: p.failureMessage, createdAt: p.createdAt.toISOString(), reconciliations: p.reconciliations.map((r) => ({ id: r.id, status: r.status, issueType: r.issueType, notes: r.notes, resolvedAt: r.resolvedAt?.toISOString() ?? null })) })),
      history: booking.order.history.map((h) => ({ id: h.id, fromStatus: h.fromStatus, toStatus: h.toStatus, paymentFrom: h.paymentFrom, paymentTo: h.paymentTo, fulfillmentFrom: h.fulfillmentFrom, fulfillmentTo: h.fulfillmentTo, note: h.note, createdAt: h.createdAt.toISOString() })),
      events: booking.order.events.map((e) => ({ id: e.id, type: e.type, payload: e.payload, createdAt: e.createdAt.toISOString() })),
    } : null,
    hold: booking.hold ? { id: booking.hold.id, status: booking.hold.status, expiresAt: booking.hold.expiresAt.toISOString() } : null,
    holdExpiresAt: booking.holdExpiresAt?.toISOString() ?? null,
    answers: booking.answers.map((a) => ({ id: a.id, questionId: a.questionId, label: a.labelSnapshot, type: a.typeSnapshot, value: a.value, key: a.question?.key ?? null, position: a.question?.position ?? 0 })),
    adminNotes: booking.adminNotes,
    confirmedAt: booking.confirmedAt?.toISOString() ?? null,
    completedAt: booking.completedAt?.toISOString() ?? null,
    cancelledAt: booking.cancelledAt?.toISOString() ?? null,
    cancellationReason: booking.cancellationReason,
    noShowAt: booking.noShowAt?.toISOString() ?? null,
    rescheduleCount: booking.rescheduleCount,
    originalStartsAt: booking.originalStartsAt?.toISOString() ?? null,
    previousStartsAt: booking.previousStartsAt?.toISOString() ?? null,
    refundRequired: booking.refundRequired,
    refundNote: booking.refundNote,
    incidentReason: booking.incidentReason,
    resolvedAt: booking.resolvedAt?.toISOString() ?? null,
    meeting: { provider: booking.meetingProvider, url: booking.meetingUrl, addedAt: booking.meetingLinkAddedAt?.toISOString() ?? null },
    policySnapshot: booking.policySnapshot,
    serviceSnapshot: booking.serviceSnapshot,
    reminders: booking.reminders.map((r) => ({ id: r.id, type: r.type, offsetMinutes: r.offsetMinutes, dueAt: r.dueAt.toISOString(), status: r.status, sentAt: r.sentAt?.toISOString() ?? null })),
    statusHistory: booking.statusHistory.map((h) => ({ id: h.id, fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, changedById: h.changedById, changedByType: h.changedByType, metadata: h.metadata, createdAt: h.createdAt.toISOString() })),
    events: booking.events.map((e) => ({ id: e.id, type: e.type, payload: e.payload, createdAt: e.createdAt.toISOString() })),
    allowedActions: {
      canReschedule: ["CONFIRMED", "RESCHEDULED", "PENDING_RESOLUTION"].includes(booking.status),
      canCancel: ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED", "PENDING_RESOLUTION"].includes(booking.status),
      canComplete: ["CONFIRMED", "RESCHEDULED"].includes(booking.status) && booking.startsAt <= new Date(),
      canMarkNoShow: ["CONFIRMED", "RESCHEDULED"].includes(booking.status) && booking.startsAt <= new Date(),
      canAddMeetingLink: ["CONFIRMED", "RESCHEDULED"].includes(booking.status) && booking.modality !== "IN_PERSON",
      canResolve: booking.status === "PENDING_RESOLUTION",
      isPaid: paid,
      canEditAmount: false,
    },
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}

export async function getAdminCalendar(scope: SiteScope, query: { from: string; to: string; serviceId?: string; resourceId?: string; status?: string; modality?: string; timezone?: string }) {
  const fromDate = new Date(query.from + "T00:00:00.000Z");
  const toDate = new Date(query.to + "T23:59:59.999Z");
  const where: Prisma.BookingWhereInput = {
    tenantId: scope.tenantId,
    siteId: scope.siteId,
    occupancyEndAt: { gte: new Date(query.from + "T00:00:00.000Z") },
    occupancyStartAt: { lte: new Date(addDaysString(query.to, 2) + "T00:00:00.000Z") },
    ...(query.serviceId ? { serviceId: query.serviceId } : {}),
    ...(query.resourceId ? { resourceId: query.resourceId } : {}),
    ...(query.status ? { status: query.status as never } : {}),
    ...(query.modality ? { modality: query.modality as never } : {}),
  };
  void fromDate; void toDate;
  const [bookings, holds, exceptions, services, resources] = await Promise.all([
    prisma.booking.findMany({ where, include: bookingListInclude, orderBy: [{ startsAt: "asc" }] }),
    prisma.bookingHold.findMany({
      where: {
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        status: "ACTIVE",
        expiresAt: { gt: new Date() },
        occupancyStartAt: { lte: new Date(addDaysString(query.to, 2) + "T00:00:00.000Z") },
        occupancyEndAt: { gte: new Date(query.from + "T00:00:00.000Z") },
        ...(query.serviceId ? { serviceId: query.serviceId } : {}),
        ...(query.resourceId ? { resourceId: query.resourceId } : {}),
      },
      include: { service: { include: { product: { select: { name: true, slug: true } } } }, resource: { select: { id: true, name: true } } },
      orderBy: { startsAt: "asc" },
    }),
    prisma.availabilityException.findMany({
      where: { tenantId: scope.tenantId, siteId: scope.siteId, startDate: { lte: new Date(query.to + "T00:00:00.000Z") }, endDate: { gte: new Date(query.from + "T00:00:00.000Z") } },
      orderBy: { startDate: "asc" },
    }),
    prisma.bookingService.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, include: { product: { select: { name: true, slug: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.bookingResource.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { name: "asc" } }),
  ]);
  const timezone = query.timezone && isValidTimeZone(query.timezone) ? query.timezone : scope.site.timezone;
  return {
    from: query.from,
    to: query.to,
    timezone,
    bookings: bookings.map(serializeBookingSummary),
    holds: holds.map((hold) => ({
      id: hold.id,
      serviceId: hold.serviceId,
      serviceName: hold.service.product.name,
      serviceSlug: hold.service.product.slug,
      resource: hold.resource,
      startsAt: hold.startsAt.toISOString(),
      endsAt: hold.endsAt.toISOString(),
      expiresAt: hold.expiresAt.toISOString(),
      status: hold.status,
      origin: hold.origin,
    })),
    exceptions: exceptions.map((e) => ({ ...serializeException(e), scheduleId: e.scheduleId })),
    services: services.map((s) => ({ id: s.id, name: s.product.name, slug: s.product.slug, active: s.active, isTestData: s.isTestData })),
    resources: resources.map((r) => ({ id: r.id, name: r.name, type: r.type, active: r.active })),
  };
}

function addDaysString(date: string, days: number): string {
  const d = new Date(date + "T00:00:00.000Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function adminCreateBooking(scope: SiteScope, actorId: string, input: Record<string, unknown>) {
  const typed = input as unknown as {
    customerId?: string; serviceId: string; startsAt: string; resourceId?: string; modality?: BookingModality;
    firstName: string; lastName: string; email?: string; phone: string; country: string; idType: string; idNumber: string;
    answers: Array<{ questionId: string; value: unknown }>; adminNotes?: string | null; idempotencyKey?: string;
  };
  const service = await loadService(scope, typed.serviceId);
  const completeness = computeServiceCompleteness(service);
  if (!completeness.complete) {
    throw new AppError(409, completeness.blockingIssues[0]?.code ?? "SERVICE_INCOMPLETE", completeness.blockingIssues[0]?.message ?? "El servicio está incompleto y no puede recibir reservas");
  }
  let buyer = {
    firstName: typed.firstName,
    lastName: typed.lastName,
    email: typed.email ?? "",
    phone: typed.phone ?? "",
    country: typed.country ?? "",
    idType: typed.idType ?? "",
    idNumber: typed.idNumber ?? "",
  };
  if (typed.customerId) {
    const customer = await prisma.customer.findFirst({ where: { id: typed.customerId, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (!customer) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Cliente no encontrado");
    buyer = { firstName: customer.firstName, lastName: customer.lastName, email: customer.email, phone: customer.phone ?? "", country: customer.country ?? "", idType: customer.idType ?? "", idNumber: customer.idNumber ?? "" };
  }
  if (!buyer.email.trim() || !buyer.firstName.trim() || !buyer.lastName.trim()) throw new AppError(400, "BUYER_REQUIRED", "Selecciona un cliente o completa nombres, apellidos y correo");
  const answers = validateAnswers(service, typed.answers ?? []);
  const slot = await findResourceForSlot(scope, service, typed.startsAt, prisma, new Date(), typed.resourceId ?? null);
  const idempotencyKey = typed.idempotencyKey?.trim() || `admin-booking:${actorId}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
  const existing = await prisma.booking.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey } }, include: { order: true } });
  if (existing) {
    const result = await getAdminBooking(scope, existing.id);
    return { booking: result, order: existing.order ? { id: existing.order.id, orderNumber: existing.order.orderNumber, totalCents: existing.order.totalCents, currency: existing.order.currency, status: existing.order.status, paymentStatus: existing.order.paymentStatus } : null, reused: true };
  }
  const bookingToken = generateBookingToken();
  const now = new Date();
  const ttl = Number(process.env.BOOKING_HOLD_TTL_MINUTES ?? "15");
  const holdTtl = Number.isFinite(ttl) && ttl > 0 ? ttl : 15;
  try {
    const created = await prisma.$transaction(async (tx) => {
      return createBookingOrderInTx(tx, scope, {
        service,
        resource: slot.resource,
        slot,
        buyer,
        customerId: typed.customerId ?? null,
        origin: "ADMIN",
        modality: typed.modality ?? service.modality,
        answers,
        idempotencyKey,
        termsVersion: "admin-manual-booking",
        marketingOptIn: false,
        adminNotes: typed.adminNotes ?? null,
        holdExpiresAt: new Date(now.getTime() + holdTtl * 60_000),
        bookingTokenHash: bookingTokenHash(bookingToken),
        actorId,
        now,
        confirmWithoutPayment: true,
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const detail = await getAdminBooking(scope, created.bookingId);
    return {
      booking: detail,
      order: { id: created.orderId, orderNumber: created.orderNumber, totalCents: created.totalCents, currency: created.currency, status: created.status === "CONFIRMED" ? "CONFIRMED" : "PENDING_PAYMENT", paymentStatus: "PENDING" },
      bookingAccessToken: bookingToken,
      accessToken: created.accessToken,
      reused: false,
    };
  } catch (error) {
    if (isExclusionViolation(error)) throw new AppError(409, "SLOT_UNAVAILABLE", "El horario seleccionado ya está ocupado por otra reserva o bloqueo activo");
    if (error instanceof AppError) throw error;
    if (typeof error === "object" && error && "code" in error) {
      const code = String((error as { code?: string }).code);
      if (code === "P2002") {
        const dup = await prisma.booking.findUnique({ where: { siteId_idempotencyKey: { siteId: scope.siteId, idempotencyKey } } });
        if (dup) return { booking: await getAdminBooking(scope, dup.id), order: null, reused: true };
        throw new AppError(409, "BOOKING_CONFLICT", "Conflicto al crear la reserva; intenta nuevamente");
      }
      if (code === "P2034") throw new AppError(409, "BOOKING_CONFLICT", "Conflicto de concurrencia al crear la reserva; intenta nuevamente");
    }
    throw error;
  }
}

async function loadBookingForAction(scope: SiteScope, id: string) {
  const booking = await prisma.booking.findFirst({
    where: { id, tenantId: scope.tenantId, siteId: scope.siteId },
    include: {
      service: { include: serviceInclude },
      order: { include: { items: true, payments: true } },
      resource: true,
    },
  });
  if (!booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
  return booking;
}

function policyObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function assertPolicyNotice(booking: { startsAt: Date }, policy: Record<string, unknown>, now: Date, label: string) {
  const minNotice = typeof policy.minNoticeMinutes === "number" ? policy.minNoticeMinutes : 0;
  if (minNotice > 0 && booking.startsAt.getTime() - now.getTime() < minNotice * 60_000) {
    throw new AppError(409, "POLICY_NOTICE_REQUIRED", `No se cumple la anticipación mínima configurada para ${label}`);
  }
}

export async function rescheduleBooking(
  scope: SiteScope,
  actor: { id?: string | null; type: "ADMIN" | "CUSTOMER"; email?: string; customerId?: string },
  bookingId: string,
  input: { startsAt: string; resourceId?: string; reason?: string },
  options: { now?: Date } = {}
) {
  const booking = await loadBookingForAction(scope, bookingId);
  const now = options.now ?? new Date();
  const service = booking.service as ServiceRecord;
  const isAdmin = actor.type === "ADMIN";
  if (actor.type === "CUSTOMER") {
    if (booking.customerId !== actor.customerId && booking.buyerEmail !== (actor.email ?? "").toLowerCase()) throw new AppError(403, "BOOKING_FORBIDDEN", "No tienes acceso a esta reserva");
  }
  const allowedStatuses = isAdmin ? ["CONFIRMED", "RESCHEDULED", "PENDING_RESOLUTION"] : ["CONFIRMED", "RESCHEDULED"];
  if (!allowedStatuses.includes(booking.status)) throw new AppError(409, "BOOKING_NOT_RESCHEDULABLE", "La reserva no puede reprogramarse en su estado actual");
  const policyRoot = policyObject(booking.policySnapshot);
  const policy = policyObject(policyRoot.reschedule ?? service.reschedulePolicy);
  if (!isAdmin || booking.status !== "PENDING_RESOLUTION") {
    if (actor.type === "CUSTOMER" && policy.allowCustomerReschedule !== true) {
      throw new AppError(403, "RESCHEDULE_NOT_ALLOWED", "La política del servicio no permite reprogramación por parte del cliente");
    }
    assertPolicyNotice(booking, policy, now, "reprogramar");
    const maxReschedules = typeof policy.maxReschedules === "number" ? policy.maxReschedules : null;
    if (maxReschedules !== null && booking.rescheduleCount >= maxReschedules) {
      throw new AppError(409, "RESCHEDULE_LIMIT_REACHED", "Se alcanzó el número máximo de reprogramaciones permitido");
    }
    if (!isAdmin && booking.startsAt <= now) throw new AppError(409, "BOOKING_ALREADY_STARTED", "La reserva ya comenzó y no puede reprogramarse");
  }
  if (booking.startsAt <= now && booking.status !== "PENDING_RESOLUTION") throw new AppError(409, "BOOKING_ALREADY_STARTED", "La reserva ya comenzó y no puede reprogramarse");
  const completeness = computeServiceCompleteness(service);
  if (!completeness.complete) throw new AppError(409, completeness.blockingIssues[0]?.code ?? "SERVICE_INCOMPLETE", completeness.blockingIssues[0]?.message ?? "El servicio está incompleto");
  const preferredResourceId = isAdmin ? input.resourceId ?? booking.resourceId : booking.resourceId;
  const slot = await findResourceForSlot(scope, service, input.startsAt, prisma, now, preferredResourceId);
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const fresh = await tx.booking.findUnique({ where: { id: booking.id }, include: { order: { include: { items: true } } } });
      if (!fresh || !allowedStatuses.includes(fresh.status)) throw new AppError(409, "BOOKING_NOT_RESCHEDULABLE", "La reserva cambió de estado; recarga e intenta nuevamente");
      const oldStartsAt = fresh.startsAt;
      const oldEndsAt = fresh.endsAt;
      const oldResourceId = fresh.resourceId;
      const rescheduleCount = fresh.rescheduleCount + 1;
      const row = await tx.booking.update({
        where: { id: fresh.id },
        data: {
          resourceId: slot.resource.id,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          occupancyStartAt: slot.occupancyStartAt,
          occupancyEndAt: slot.occupancyEndAt,
          timezone: slot.timeZone,
          durationMinutes: service.durationMinutes,
          status: "RESCHEDULED",
          previousStartsAt: oldStartsAt,
          originalStartsAt: fresh.originalStartsAt ?? oldStartsAt,
          rescheduleCount,
          resolvedAt: fresh.status === "PENDING_RESOLUTION" ? now : fresh.resolvedAt,
        },
      });
      if (fresh.order) {
        const item = fresh.order.items.find((i) => i.productType === "BOOKABLE_SERVICE");
        if (item) {
          const metadata = (item.metadata && typeof item.metadata === "object" ? item.metadata : {}) as Record<string, unknown>;
          const history = Array.isArray(metadata.rescheduleHistory) ? metadata.rescheduleHistory : [];
          history.push({
            at: now.toISOString(),
            by: actor.type,
            actorId: actor.id ?? null,
            reason: input.reason ?? null,
            from: { resourceId: oldResourceId, startsAt: oldStartsAt.toISOString(), endsAt: oldEndsAt.toISOString() },
            to: { resourceId: slot.resource.id, startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), timezone: slot.timeZone },
          });
          await tx.orderItem.update({
            where: { id: item.id },
            data: { metadata: { ...metadata, currentSchedule: { resourceId: slot.resource.id, startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), timezone: slot.timeZone }, rescheduleHistory: history } as Prisma.InputJsonValue },
          });
        }
      }
      await addBookingHistory(tx, row, "RESCHEDULED", input.reason?.trim() || (isAdmin ? "Reserva reprogramada por administración" : "Reserva reprogramada por el comprador"), {
        fromStatus: fresh.status,
        changedById: actor.id ?? null,
        changedByType: actor.type,
        metadata: { from: { resourceId: oldResourceId, startsAt: oldStartsAt.toISOString(), endsAt: oldEndsAt.toISOString() }, to: { resourceId: slot.resource.id, startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), timezone: slot.timeZone }, rescheduleCount } as Prisma.InputJsonValue,
      });
      await addBookingEvent(tx, row, "BOOKING_RESCHEDULED", {
        from: { startsAt: oldStartsAt.toISOString(), endsAt: oldEndsAt.toISOString(), resourceId: oldResourceId },
        to: { startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), resourceId: slot.resource.id, timezone: slot.timeZone },
        rescheduleCount,
        actorType: actor.type,
        reason: input.reason ?? null,
      } as Prisma.InputJsonValue);
      await scheduleBookingReminders(tx, row, { reminderOffsetsMinutes: service.reminderOffsetsMinutes, followUpDelayMinutes: service.followUpDelayMinutes }, now);
      await addBookingOutbox(tx, row, "BOOKING_RESCHEDULED", `booking-rescheduled:${row.id}:${rescheduleCount}`, { previousStartsAt: oldStartsAt.toISOString(), startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), reason: input.reason ?? null } as Prisma.InputJsonValue);
      return row;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { booking: await getAdminBooking(scope, updated.id) };
  } catch (error) {
    if (isExclusionViolation(error)) throw new AppError(409, "SLOT_UNAVAILABLE", "El nuevo horario ya no está disponible");
    if (error instanceof AppError) throw error;
    if (typeof error === "object" && error && "code" in error && String((error as { code?: string }).code) === "P2034") {
      throw new AppError(409, "RESCHEDULE_CONFLICT", "Conflicto de concurrencia al reprogramar; intenta nuevamente");
    }
    throw error;
  }
}

export async function cancelBooking(
  scope: SiteScope,
  actor: { id?: string | null; type: "ADMIN" | "CUSTOMER" | "SYSTEM"; email?: string; customerId?: string },
  bookingId: string,
  input: { reason?: string },
  options: { now?: Date; skipPolicy?: boolean } = {}
) {
  const booking = await loadBookingForAction(scope, bookingId);
  const now = options.now ?? new Date();
  if (actor.type === "CUSTOMER") {
    if (booking.customerId !== actor.customerId && booking.buyerEmail !== (actor.email ?? "").toLowerCase()) throw new AppError(403, "BOOKING_FORBIDDEN", "No tienes acceso a esta reserva");
    const policyRoot = policyObject(booking.policySnapshot);
    const policy = policyObject(policyRoot.cancellation ?? booking.service.cancellationPolicy);
    if (policy.allowCustomerCancellation !== true) throw new AppError(403, "CANCELLATION_NOT_ALLOWED", "La política del servicio no permite cancelación por parte del cliente");
    assertPolicyNotice(booking, policy, now, "cancelar");
    if (booking.startsAt <= now) throw new AppError(409, "BOOKING_ALREADY_STARTED", "La reserva ya comenzó y no puede cancelarse");
  }
  if (!["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED", "PENDING_RESOLUTION"].includes(booking.status)) {
    throw new AppError(409, "BOOKING_NOT_CANCELLABLE", "La reserva no puede cancelarse en su estado actual");
  }
  const paid = booking.order?.paymentStatus === "PAID" || booking.order?.payments.some((p) => p.status === "PAID") === true;
  const refundRequired = paid && booking.totalCents > 0;
  const reason = input.reason?.trim() || (actor.type === "ADMIN" ? "Cancelación administrativa" : "Cancelación solicitada por el comprador");
  const updated = await prisma.$transaction(async (tx) => {
    const fresh = await tx.booking.findUnique({ where: { id: booking.id }, include: { order: true } });
    if (!fresh || !["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED", "PENDING_RESOLUTION"].includes(fresh.status)) {
      throw new AppError(409, "BOOKING_NOT_CANCELLABLE", "La reserva cambió de estado; recarga e intenta nuevamente");
    }
    const row = await tx.booking.update({
      where: { id: fresh.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelledById: actor.id ?? null,
        cancellationReason: reason,
        refundRequired,
        refundNote: refundRequired ? "Reserva pagada cancelada: requiere revisión administrativa de reembolso o conciliación. No se ejecuta devolución automática." : fresh.refundNote,
        resolvedAt: fresh.status === "PENDING_RESOLUTION" ? now : fresh.resolvedAt,
      },
    });
    if (fresh.order) {
      if (fresh.order.status === "PENDING_PAYMENT") {
        await tx.order.update({ where: { id: fresh.order.id }, data: { status: "CANCELLED", cancelledAt: now, fulfillmentStatus: "NOT_APPLICABLE" } });
        await tx.orderStatusHistory.create({ data: { orderId: fresh.order.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: fresh.order.status, toStatus: "CANCELLED", note: reason, changedById: actor.id ?? null } });
        await tx.orderEvent.create({ data: { orderId: fresh.order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "BOOKING_CANCELLED_UNPAID", payload: { bookingId: row.id, reason } as Prisma.InputJsonValue } });
        await tx.outboxEvent.upsert({ where: { dedupeKey: `order-cancelled:${fresh.order.id}` }, update: {}, create: { tenantId: scope.tenantId, siteId: scope.siteId, aggregateType: "Order", aggregateId: fresh.order.id, type: "ORDER_CANCELLED", dedupeKey: `order-cancelled:${fresh.order.id}`, payload: { orderId: fresh.order.id } as Prisma.InputJsonValue } }).catch(() => undefined);
      } else {
        await tx.orderEvent.create({ data: { orderId: fresh.order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: refundRequired ? "BOOKING_CANCELLED_REFUND_REVIEW" : "BOOKING_CANCELLED", payload: { bookingId: row.id, reason, paid, refundRequired, note: refundRequired ? "No se marcó reembolso; requiere procedimiento financiero autorizado" : null } as Prisma.InputJsonValue } });
      }
    }
    await cancelPendingReminders(tx, row.id);
    await addBookingHistory(tx, row, "CANCELLED", reason, {
      fromStatus: fresh.status,
      changedById: actor.id ?? null,
      changedByType: actor.type,
      metadata: { reason, paid, refundRequired, refundNote: row.refundNote } as Prisma.InputJsonValue,
    });
    await addBookingEvent(tx, row, "BOOKING_CANCELLED", { reason, actorType: actor.type, paid, refundRequired, slotReleased: true } as Prisma.InputJsonValue);
    await addBookingOutbox(tx, row, "BOOKING_CANCELLED", `booking-cancelled:${row.id}`, { reason, refundRequired } as Prisma.InputJsonValue);
    return row;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return { booking: await getAdminBooking(scope, updated.id) };
}

export async function completeBooking(scope: SiteScope, actorId: string, bookingId: string, options: { now?: Date } = {}) {
  const booking = await loadBookingForAction(scope, bookingId);
  const now = options.now ?? new Date();
  if (!["CONFIRMED", "RESCHEDULED"].includes(booking.status)) throw new AppError(409, "BOOKING_NOT_COMPLETABLE", "Solo una reserva confirmada o reprogramada puede marcarse como completada");
  if (booking.startsAt > now) throw new AppError(409, "BOOKING_NOT_STARTED", "No se puede completar una reserva que aún no inicia");
  const service = booking.service as ServiceRecord;
  const updated = await prisma.$transaction(async (tx) => {
    const fresh = await tx.booking.findUnique({ where: { id: booking.id }, include: { order: true } });
    if (!fresh || !["CONFIRMED", "RESCHEDULED"].includes(fresh.status)) throw new AppError(409, "BOOKING_NOT_COMPLETABLE", "La reserva cambió de estado");
    const row = await tx.booking.update({ where: { id: fresh.id }, data: { status: "COMPLETED", completedAt: now } });
    if (fresh.order) {
      await tx.order.update({ where: { id: fresh.order.id }, data: { status: "COMPLETED", fulfillmentStatus: "DELIVERED" } });
      await tx.orderStatusHistory.create({ data: { orderId: fresh.order.id, tenantId: scope.tenantId, siteId: scope.siteId, fromStatus: fresh.order.status, toStatus: "COMPLETED", fulfillmentFrom: fresh.order.fulfillmentStatus, fulfillmentTo: "DELIVERED", note: "Servicio atendido y marcado como completado", changedById: actorId } });
      await tx.orderEvent.create({ data: { orderId: fresh.order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "BOOKING_COMPLETED", payload: { bookingId: row.id } as Prisma.InputJsonValue } });
    }
    await cancelPendingReminders(tx, row.id);
    if (typeof service.followUpDelayMinutes === "number" && service.followUpDelayMinutes >= 0) {
      const dueAt = new Date(row.endsAt.getTime() + service.followUpDelayMinutes * 60_000);
      if (dueAt.getTime() > now.getTime()) {
        await tx.bookingReminder.create({ data: { bookingId: row.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "FOLLOW_UP", offsetMinutes: service.followUpDelayMinutes, dueAt, status: "PENDING", dedupeKey: `booking-followup:${row.id}:${row.startsAt.toISOString()}` } });
      }
    }
    await addBookingHistory(tx, row, "COMPLETED", "Servicio atendido; pedido marcado como completado", { fromStatus: fresh.status, changedById: actorId, changedByType: "ADMIN", metadata: { completedAt: now.toISOString() } as Prisma.InputJsonValue });
    await addBookingEvent(tx, row, "BOOKING_COMPLETED", { completedAt: now.toISOString(), fulfillmentStatus: "DELIVERED" } as Prisma.InputJsonValue);
    return row;
  });
  return { booking: await getAdminBooking(scope, updated.id) };
}

export async function markBookingNoShow(scope: SiteScope, actorId: string, bookingId: string, options: { now?: Date } = {}) {
  const booking = await loadBookingForAction(scope, bookingId);
  const now = options.now ?? new Date();
  if (!["CONFIRMED", "RESCHEDULED"].includes(booking.status)) throw new AppError(409, "BOOKING_NOT_MARKABLE", "Solo una reserva confirmada o reprogramada puede marcarse como no asistida");
  if (booking.startsAt > now) throw new AppError(409, "BOOKING_NOT_STARTED", "No se puede marcar no asistencia antes del inicio de la reserva");
  const updated = await prisma.$transaction(async (tx) => {
    const fresh = await tx.booking.findUnique({ where: { id: booking.id }, include: { order: true } });
    if (!fresh || !["CONFIRMED", "RESCHEDULED"].includes(fresh.status)) throw new AppError(409, "BOOKING_NOT_MARKABLE", "La reserva cambió de estado");
    const row = await tx.booking.update({ where: { id: fresh.id }, data: { status: "NO_SHOW", noShowAt: now } });
    if (fresh.order) {
      await tx.orderEvent.create({ data: { orderId: fresh.order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "BOOKING_NO_SHOW", payload: { bookingId: row.id } as Prisma.InputJsonValue } });
    }
    await cancelPendingReminders(tx, row.id);
    await addBookingHistory(tx, row, "NO_SHOW", "Comprador marcado como no asistente", { fromStatus: fresh.status, changedById: actorId, changedByType: "ADMIN", metadata: { noShowAt: now.toISOString() } as Prisma.InputJsonValue });
    await addBookingEvent(tx, row, "BOOKING_NO_SHOW", { noShowAt: now.toISOString() } as Prisma.InputJsonValue);
    return row;
  });
  return { booking: await getAdminBooking(scope, updated.id) };
}

export async function updateAdminBookingNotes(scope: SiteScope, actorId: string, bookingId: string, adminNotes: string | null | undefined) {
  const booking = await loadBookingForAction(scope, bookingId);
  const notes = adminNotes?.trim() || null;
  await prisma.$transaction(async (tx) => {
    await tx.booking.update({ where: { id: booking.id }, data: { adminNotes: notes } });
    await addBookingEvent(tx, booking, "ADMIN_NOTES_UPDATED", { changedById: actorId, hasNotes: Boolean(notes) } as Prisma.InputJsonValue);
  });
  return { booking: await getAdminBooking(scope, booking.id) };
}

export async function setBookingMeetingLink(scope: SiteScope, actorId: string, bookingId: string, input: { url: string; provider: string }) {
  const booking = await loadBookingForAction(scope, bookingId);
  if (!["CONFIRMED", "RESCHEDULED"].includes(booking.status)) throw new AppError(409, "MEETING_LINK_NOT_ALLOWED", "Solo se puede agregar enlace de reunión a una reserva confirmada o reprogramada");
  if (booking.modality === "IN_PERSON") throw new AppError(409, "MEETING_LINK_NOT_ALLOWED", "La reserva es presencial y no usa enlace de reunión");
  const provider = assertMeetingProviderSupported(input.provider);
  if (provider.id !== "MANUAL") throw new AppError(409, "MEETING_PROVIDER_NOT_IMPLEMENTED", "El proveedor de reunión no está integrado en esta fase");
  const url = validateAuthorizedMeetingUrl(input.url);
  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const fresh = await tx.booking.findUnique({ where: { id: booking.id } });
    if (!fresh || !["CONFIRMED", "RESCHEDULED"].includes(fresh.status)) throw new AppError(409, "MEETING_LINK_NOT_ALLOWED", "La reserva cambió de estado");
    const row = await tx.booking.update({ where: { id: fresh.id }, data: { meetingProvider: provider.id, meetingUrl: url, meetingLinkAddedAt: now } });
    await addBookingHistory(tx, row, fresh.status, "Enlace de reunión autorizado agregado", { fromStatus: fresh.status, changedById: actorId, changedByType: "ADMIN", metadata: { provider: provider.id, hasLink: true } as Prisma.InputJsonValue });
    await addBookingEvent(tx, row, "BOOKING_MEETING_LINK_SET", { provider: provider.id, addedAt: now.toISOString(), actorId } as Prisma.InputJsonValue);
    await addBookingOutbox(tx, row, "BOOKING_MEETING_LINK", `booking-meeting-link:${row.id}:${now.toISOString()}`, { provider: provider.id } as Prisma.InputJsonValue);
    return row;
  });
  return { booking: await getAdminBooking(scope, updated.id) };
}

export async function resolvePendingBooking(scope: SiteScope, actorId: string, bookingId: string, input: { action: "CONFIRM" | "CANCEL"; reason?: string }, options: { now?: Date } = {}) {
  const booking = await loadBookingForAction(scope, bookingId);
  const now = options.now ?? new Date();
  if (booking.status !== "PENDING_RESOLUTION") throw new AppError(409, "BOOKING_NOT_PENDING_RESOLUTION", "La reserva no está pendiente de resolución");
  if (input.action === "CANCEL") {
    const cancelled = await cancelBooking(scope, { id: actorId, type: "ADMIN" }, bookingId, { reason: input.reason ?? "Resolución administrativa: reserva cancelada" }, { now, skipPolicy: true });
    return { booking: cancelled.booking };
  }
  const conflicting = await prisma.booking.findFirst({
    where: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      resourceId: booking.resourceId,
      id: { not: booking.id },
      status: { in: ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED"] },
      occupancyStartAt: { lt: booking.occupancyEndAt },
      occupancyEndAt: { gt: booking.occupancyStartAt },
      OR: [{ status: { not: "PENDING_PAYMENT" } }, { holdExpiresAt: null }, { holdExpiresAt: { gt: now } }],
    },
  });
  const conflictingHold = conflicting ? null : await prisma.bookingHold.findFirst({ where: { tenantId: scope.tenantId, siteId: scope.siteId, resourceId: booking.resourceId, status: "ACTIVE", expiresAt: { gt: now }, occupancyStartAt: { lt: booking.occupancyEndAt }, occupancyEndAt: { gt: booking.occupancyStartAt } } });
  if (conflicting || conflictingHold) throw new AppError(409, "SLOT_UNAVAILABLE", "El horario original ya está ocupado; reprograma o cancela la reserva");
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const fresh = await tx.booking.findUnique({ where: { id: booking.id }, include: { service: { include: serviceInclude }, order: true } });
      if (!fresh || fresh.status !== "PENDING_RESOLUTION") throw new AppError(409, "BOOKING_NOT_PENDING_RESOLUTION", "La reserva cambió de estado");
      const service = fresh.service as ServiceRecord;
      const row = await tx.booking.update({ where: { id: fresh.id }, data: { status: "CONFIRMED", confirmedAt: now, resolvedAt: now, incidentReason: null } });
      if (fresh.order) {
        await tx.orderEvent.create({ data: { orderId: fresh.order.id, tenantId: scope.tenantId, siteId: scope.siteId, type: "BOOKING_RESOLUTION_CONFIRMED", payload: { bookingId: row.id, resolvedById: actorId, note: input.reason ?? null } as Prisma.InputJsonValue } });
      }
      await tx.paymentReconciliation.updateMany({ where: { paymentId: { in: fresh.order ? (await tx.payment.findMany({ where: { orderId: fresh.order.id, tenantId: scope.tenantId, siteId: scope.siteId }, select: { id: true } })).map((p) => p.id) : [] }, issueType: { in: ["LATE_PAYMENT_BOOKING_CONFLICT", "LATE_PAYMENT_BOOKING_EXPIRED_HOLD"] }, status: "INCIDENT" }, data: { status: "RESOLVED", resolvedAt: now, notes: input.reason ?? "Resuelto por administración" } });
      await scheduleBookingReminders(tx, row, { reminderOffsetsMinutes: service.reminderOffsetsMinutes, followUpDelayMinutes: service.followUpDelayMinutes }, now);
      await addBookingHistory(tx, row, "CONFIRMED", input.reason?.trim() || "Incidencia resuelta por administración; reserva confirmada", { fromStatus: "PENDING_RESOLUTION", changedById: actorId, changedByType: "ADMIN", metadata: { resolvedAt: now.toISOString() } as Prisma.InputJsonValue });
      await addBookingEvent(tx, row, "BOOKING_RESOLUTION_CONFIRMED", { resolvedAt: now.toISOString(), resolvedById: actorId } as Prisma.InputJsonValue);
      await addBookingOutbox(tx, row, "BOOKING_CONFIRMED", `booking-confirmed:${row.id}:resolved:${now.toISOString()}`, { resolved: true } as Prisma.InputJsonValue);
      return row;
    });
    return { booking: await getAdminBooking(scope, updated.id) };
  } catch (error) {
    if (isExclusionViolation(error)) throw new AppError(409, "SLOT_UNAVAILABLE", "El horario original ya está ocupado; reprograma o cancela la reserva");
    throw error;
  }
}

export async function getAdminAvailability(scope: SiteScope, serviceId: string, options: { from: string; to: string; timezone?: string }) {
  const service = await loadService(scope, serviceId);
  return getServiceAvailability(scope, service, { ...options, includeResourceIds: true, includeUnavailableDays: true });
}

export { loadBookingForAction, policyObject, assertPolicyNotice };
