import { createHmac, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";
import { sha256 } from "../commerce/commerce.tokens.js";
import { addMinutes } from "./bookings.time.js";

export function generateBookingToken(): string {
  return randomBytes(32).toString("base64url");
}

export function deriveBookingAccessToken(siteId: string, key: string): string {
  return createHmac("sha256", env.JWT_SECRET).update(`booking:${siteId}:${key}`).digest("base64url");
}

export function bookingTokenHash(token: string): string {
  return sha256(token);
}

export async function addBookingHistory(
  tx: Prisma.TransactionClient,
  booking: { id: string; tenantId: string; siteId: string },
  toStatus: Prisma.BookingStatusHistoryCreateInput["toStatus"],
  note: string,
  options: { fromStatus?: Prisma.BookingStatusHistoryCreateInput["fromStatus"] | null; changedById?: string | null; changedByType?: string; metadata?: Prisma.InputJsonValue } = {}
) {
  return tx.bookingStatusHistory.create({
    data: {
      bookingId: booking.id,
      tenantId: booking.tenantId,
      siteId: booking.siteId,
      fromStatus: options.fromStatus ?? null,
      toStatus,
      note,
      changedById: options.changedById ?? null,
      changedByType: options.changedByType ?? "SYSTEM",
      metadata: options.metadata,
    },
  });
}

export async function addBookingEvent(
  tx: Prisma.TransactionClient,
  booking: { id: string; tenantId: string; siteId: string },
  type: string,
  payload?: Prisma.InputJsonValue
) {
  return tx.bookingEvent.create({
    data: { bookingId: booking.id, tenantId: booking.tenantId, siteId: booking.siteId, type, payload },
  });
}

export async function addBookingOutbox(
  tx: Prisma.TransactionClient,
  booking: { id: string; tenantId: string; siteId: string; orderId?: string | null },
  type: string,
  dedupeKey: string,
  payload?: Prisma.InputJsonValue
) {
  try {
    await tx.outboxEvent.create({
      data: {
        tenantId: booking.tenantId,
        siteId: booking.siteId,
        aggregateType: "Booking",
        aggregateId: booking.id,
        type,
        dedupeKey,
        payload: { bookingId: booking.id, orderId: booking.orderId ?? null, ...(payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {}) } as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    if (!(typeof error === "object" && error && "code" in error && String((error as { code?: string }).code) === "P2002")) throw error;
  }
}

export async function cancelPendingReminders(tx: Prisma.TransactionClient, bookingId: string) {
  return tx.bookingReminder.updateMany({ where: { bookingId, status: { in: ["PENDING", "QUEUED"] } }, data: { status: "CANCELLED" } });
}

export async function scheduleBookingReminders(
  tx: Prisma.TransactionClient,
  booking: { id: string; tenantId: string; siteId: string; startsAt: Date; endsAt: Date },
  config: { reminderOffsetsMinutes?: unknown; followUpDelayMinutes?: number | null },
  now = new Date()
) {
  await cancelPendingReminders(tx, booking.id);
  const offsetsRaw = Array.isArray(config.reminderOffsetsMinutes) ? config.reminderOffsetsMinutes : [];
  const offsets = [...new Set(offsetsRaw.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0))];
  const created: Array<{ id: string; dueAt: Date; type: "REMINDER" | "FOLLOW_UP"; offsetMinutes: number }> = [];
  for (const offset of offsets) {
    const dueAt = addMinutes(booking.startsAt, -offset);
    if (dueAt.getTime() <= now.getTime()) continue;
    const dedupeKey = `booking-reminder:${booking.id}:REMINDER:${offset}:${booking.startsAt.toISOString()}`;
    const row = await tx.bookingReminder.create({
      data: {
        bookingId: booking.id,
        tenantId: booking.tenantId,
        siteId: booking.siteId,
        type: "REMINDER",
        offsetMinutes: offset,
        dueAt,
        status: "PENDING",
        dedupeKey,
      },
    });
    created.push({ id: row.id, dueAt: row.dueAt, type: "REMINDER", offsetMinutes: offset });
  }
  if (typeof config.followUpDelayMinutes === "number" && Number.isFinite(config.followUpDelayMinutes) && config.followUpDelayMinutes >= 0) {
    const dueAt = addMinutes(booking.endsAt, config.followUpDelayMinutes);
    if (dueAt.getTime() > now.getTime()) {
      const dedupeKey = `booking-reminder:${booking.id}:FOLLOW_UP:${config.followUpDelayMinutes}:${booking.startsAt.toISOString()}`;
      const row = await tx.bookingReminder.create({
        data: {
          bookingId: booking.id,
          tenantId: booking.tenantId,
          siteId: booking.siteId,
          type: "FOLLOW_UP",
          offsetMinutes: config.followUpDelayMinutes,
          dueAt,
          status: "PENDING",
          dedupeKey,
        },
      });
      created.push({ id: row.id, dueAt: row.dueAt, type: "FOLLOW_UP", offsetMinutes: config.followUpDelayMinutes });
    }
  }
  return created;
}

export function bookingRecipient(booking: { buyer: Prisma.JsonValue; buyerEmail: string; buyerName: string }) {
  const buyer = (booking.buyer && typeof booking.buyer === "object" ? booking.buyer : {}) as { email?: string; firstName?: string; lastName?: string };
  return {
    email: (buyer.email ?? booking.buyerEmail).toLowerCase(),
    name: `${buyer.firstName ?? ""} ${buyer.lastName ?? ""}`.trim() || booking.buyerName,
  };
}

export interface ConfirmBookingResult {
  isBookingOrder: boolean;
  confirmed: boolean;
  reason?: string;
  bookingId?: string;
  bookingNumber?: string;
  status?: string;
  incident?: string;
}

/**
 * Confirma una reserva únicamente a partir del evento de pago capturado.
 * Verifica pedido, pago, importe, moneda, entorno, incidencias y disponibilidad.
 * Nunca confirma con base en respuestas del navegador.
 */
export async function confirmBookingFromPaidOrder(
  tenantId: string,
  siteId: string,
  input: { orderId: string; paymentId: string }
): Promise<ConfirmBookingResult> {
  const order = await prisma.order.findFirst({
    where: { id: input.orderId, tenantId, siteId },
    include: { items: true, booking: { include: { service: true } }, payments: { include: { reconciliations: true, providerConfig: true } } },
  });
  if (!order) return { isBookingOrder: false, confirmed: false, reason: "ORDER_NOT_FOUND" };
  const payment = order.payments.find((p) => p.id === input.paymentId);
  if (!order.booking) return { isBookingOrder: false, confirmed: false, reason: "NOT_BOOKING_ORDER" };
  const booking = order.booking;
  if (!payment) return { isBookingOrder: true, confirmed: false, reason: "PAYMENT_NOT_FOUND", bookingId: booking.id, bookingNumber: booking.bookingNumber };
  if (payment.status !== "PAID" || order.paymentStatus !== "PAID") {
    return { isBookingOrder: true, confirmed: false, reason: "PAYMENT_NOT_CAPTURED", bookingId: booking.id, bookingNumber: booking.bookingNumber };
  }
  if (payment.confirmedAmountCents !== order.totalCents || payment.currency !== order.currency) {
    return { isBookingOrder: true, confirmed: false, reason: "PAYMENT_AMOUNT_MISMATCH", bookingId: booking.id, bookingNumber: booking.bookingNumber };
  }
  if (payment.environment === "PRODUCTION" && payment.providerConfig.environment !== "PRODUCTION") {
    return { isBookingOrder: true, confirmed: false, reason: "ENVIRONMENT_MISMATCH", bookingId: booking.id, bookingNumber: booking.bookingNumber };
  }
  if (payment.environment === "SANDBOX" && !env.PAYMENTS_SANDBOX_ENABLED) {
    return { isBookingOrder: true, confirmed: false, reason: "SANDBOX_DISABLED", bookingId: booking.id, bookingNumber: booking.bookingNumber };
  }
  const blockingIncident = payment.reconciliations.some((r) => r.status === "INCIDENT" && !String(r.issueType).startsWith("LATE_PAYMENT_BOOKING"));
  if (blockingIncident) {
    return { isBookingOrder: true, confirmed: false, reason: "FINANCIAL_INCIDENT", bookingId: booking.id, bookingNumber: booking.bookingNumber };
  }
  if (["CONFIRMED", "RESCHEDULED", "COMPLETED"].includes(booking.status)) {
    return { isBookingOrder: true, confirmed: true, reason: "ALREADY_CONFIRMED", bookingId: booking.id, bookingNumber: booking.bookingNumber, status: booking.status };
  }

  const now = new Date();
  const requirements = (booking.service.confirmationRequirements && typeof booking.service.confirmationRequirements === "object" ? booking.service.confirmationRequirements : {}) as { requiresManualApproval?: boolean; autoConfirmOnPayment?: boolean };
  const requiresManualApproval = requirements.requiresManualApproval === true || requirements.autoConfirmOnPayment === false;

  if (booking.status === "PENDING_PAYMENT" && booking.holdExpiresAt && booking.holdExpiresAt.getTime() > now.getTime() && !requiresManualApproval) {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const fresh = await tx.booking.findUnique({ where: { id: booking.id } });
        if (!fresh) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
        if (!["PENDING_PAYMENT"].includes(fresh.status)) return fresh;
        const row = await tx.booking.update({ where: { id: fresh.id }, data: { status: "CONFIRMED", confirmedAt: now, incidentReason: null } });
        await addBookingHistory(tx, row, "CONFIRMED", "Pago verificado y reserva confirmada", { fromStatus: "PENDING_PAYMENT", changedByType: "SYSTEM", metadata: { paymentId: payment.id, amountCents: payment.confirmedAmountCents, currency: payment.currency, environment: payment.environment } as Prisma.InputJsonValue });
        await addBookingEvent(tx, row, "PAYMENT_CONFIRMED_AND_BOOKING_CONFIRMED", { paymentId: payment.id, orderId: order.id, amountCents: payment.confirmedAmountCents, currency: payment.currency } as Prisma.InputJsonValue);
        await scheduleBookingReminders(tx, row, { reminderOffsetsMinutes: booking.service.reminderOffsetsMinutes, followUpDelayMinutes: booking.service.followUpDelayMinutes }, now);
        await addBookingOutbox(tx, row, "BOOKING_CONFIRMED", `booking-confirmed:${row.id}:${payment.id}`, { paymentId: payment.id, orderId: order.id } as Prisma.InputJsonValue);
        if (row.orderId) {
          await tx.order.update({ where: { id: row.orderId }, data: { status: "CONFIRMED", fulfillmentStatus: "PENDING" } });
        }
        return row;
      });
      return { isBookingOrder: true, confirmed: true, bookingId: updated.id, bookingNumber: updated.bookingNumber, status: updated.status };
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && String((error as { code?: string }).code) === "P2002") {
        return { isBookingOrder: true, confirmed: true, reason: "ALREADY_CONFIRMED", bookingId: booking.id, bookingNumber: booking.bookingNumber, status: "CONFIRMED" };
      }
      throw error;
    }
  }

  // Pago tardío: bloqueo expirado, reserva cancelada o requiere aprobación manual.
  // Nunca reasignar silenciosamente ni crear una segunda reserva confirmada.
  const conflicting = await prisma.booking.findFirst({
    where: {
      tenantId,
      siteId,
      resourceId: booking.resourceId,
      id: { not: booking.id },
      status: { in: ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED"] },
      occupancyStartAt: { lt: booking.occupancyEndAt },
      occupancyEndAt: { gt: booking.occupancyStartAt },
      OR: [{ status: { not: "PENDING_PAYMENT" } }, { holdExpiresAt: null }, { holdExpiresAt: { gt: now } }],
    },
    select: { id: true, bookingNumber: true, status: true, startsAt: true, endsAt: true },
  });
  const conflictingHold = conflicting
    ? null
    : await prisma.bookingHold.findFirst({
        where: {
          tenantId,
          siteId,
          resourceId: booking.resourceId,
          status: "ACTIVE",
          expiresAt: { gt: now },
          occupancyStartAt: { lt: booking.occupancyEndAt },
          occupancyEndAt: { gt: booking.occupancyStartAt },
        },
        select: { id: true },
      });
  const occupied = Boolean(conflicting || conflictingHold);
  const incidentDetail = occupied
    ? "Pago tardío: el recurso ya está ocupado por otra reserva o bloqueo activo; requiere resolución administrativa."
    : requiresManualApproval
      ? "Pago confirmado: la reserva requiere aprobación administrativa antes de confirmarse."
      : booking.status === "PENDING_PAYMENT"
        ? "Pago recibido después de expirar el bloqueo temporal; requiere resolución administrativa."
        : `Pago recibido con la reserva en estado ${booking.status}; requiere resolución administrativa.`;

  const result = await prisma.$transaction(async (tx) => {
    const fresh = await tx.booking.findUnique({ where: { id: booking.id } });
    if (!fresh) throw new AppError(404, "BOOKING_NOT_FOUND", "Reserva no encontrada");
    if (["CONFIRMED", "RESCHEDULED", "COMPLETED"].includes(fresh.status)) return { booking: fresh, alreadyResolved: true };
    const row = await tx.booking.update({
      where: { id: fresh.id },
      data: { status: "PENDING_RESOLUTION", incidentReason: incidentDetail },
    });
    await addBookingHistory(tx, row, "PENDING_RESOLUTION", incidentDetail, {
      fromStatus: fresh.status,
      changedByType: "SYSTEM",
      metadata: { paymentId: payment.id, orderId: order.id, conflictingBookingId: conflicting?.id ?? null, occupied, requiresManualApproval, paymentLate: true } as Prisma.InputJsonValue,
    });
    await addBookingEvent(tx, row, "PAYMENT_LATE_OR_REQUIRES_RESOLUTION", {
      paymentId: payment.id,
      orderId: order.id,
      conflictingBookingId: conflicting?.id ?? null,
      conflictingHoldId: conflictingHold?.id ?? null,
      occupied,
      requiresManualApproval,
      amountCents: payment.confirmedAmountCents,
      currency: payment.currency,
    } as Prisma.InputJsonValue);
    const existingIncident = await tx.paymentReconciliation.findFirst({ where: { paymentId: payment.id, issueType: occupied ? "LATE_PAYMENT_BOOKING_CONFLICT" : "LATE_PAYMENT_BOOKING_EXPIRED_HOLD", status: "INCIDENT" } });
    if (!existingIncident) {
      await tx.paymentReconciliation.create({
        data: {
          paymentId: payment.id,
          tenantId,
          siteId,
          status: "INCIDENT",
          issueType: occupied ? "LATE_PAYMENT_BOOKING_CONFLICT" : "LATE_PAYMENT_BOOKING_EXPIRED_HOLD",
          expectedAmountCents: order.totalCents,
          confirmedAmountCents: payment.confirmedAmountCents,
          expectedCurrency: order.currency,
          confirmedCurrency: payment.currency,
          notes: incidentDetail,
        },
      });
    }
    await tx.orderEvent.create({ data: { orderId: order.id, tenantId, siteId, type: "BOOKING_PAYMENT_REQUIRES_RESOLUTION", payload: { bookingId: row.id, paymentId: payment.id, occupied, reason: incidentDetail } as Prisma.InputJsonValue } });
    await tx.outboxEvent.upsert({
      where: { dedupeKey: `booking-resolution:${row.id}:${payment.id}` },
      update: {},
      create: { tenantId, siteId, aggregateType: "Booking", aggregateId: row.id, type: "BOOKING_PAYMENT_LATE_INCIDENT", dedupeKey: `booking-resolution:${row.id}:${payment.id}`, payload: { bookingId: row.id, paymentId: payment.id, orderId: order.id, occupied, reason: incidentDetail } as Prisma.InputJsonValue },
    });
    return { booking: row, alreadyResolved: false };
  });
  return {
    isBookingOrder: true,
    confirmed: false,
    reason: result.alreadyResolved ? "ALREADY_RESOLVED" : "PENDING_RESOLUTION",
    bookingId: result.booking.id,
    bookingNumber: result.booking.bookingNumber,
    status: result.booking.status,
    incident: incidentDetail,
  };
}

export async function processBookingReminders(limit = 20) {
  const now = new Date();
  const due = await prisma.bookingReminder.findMany({
    where: { status: "PENDING", dueAt: { lte: now } },
    orderBy: { dueAt: "asc" },
    take: limit,
  });
  let queued = 0;
  for (const reminder of due) {
    const claim = await prisma.bookingReminder.updateMany({ where: { id: reminder.id, status: "PENDING" }, data: { status: "QUEUED" } });
    if (claim.count !== 1) continue;
    const booking = await prisma.booking.findFirst({ where: { id: reminder.bookingId, tenantId: reminder.tenantId, siteId: reminder.siteId } });
    if (!booking) {
      await prisma.bookingReminder.update({ where: { id: reminder.id }, data: { status: "CANCELLED" } });
      continue;
    }
    const validStatus = reminder.type === "REMINDER" ? ["CONFIRMED", "RESCHEDULED"].includes(booking.status) : ["COMPLETED"].includes(booking.status);
    if (!validStatus) {
      await prisma.bookingReminder.update({ where: { id: reminder.id }, data: { status: "CANCELLED" } });
      continue;
    }
    const recipient = bookingRecipient(booking);
    const event = reminder.type === "FOLLOW_UP" ? "BOOKING_FOLLOW_UP" : "BOOKING_REMINDER";
    try {
      const { enqueueNotification } = await import("../notifications/notifications.service.js");
      const job = await enqueueNotification({
        tenantId: booking.tenantId,
        siteId: booking.siteId,
        event,
        templateKey: event,
        orderId: booking.orderId ?? undefined,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        payload: { bookingId: booking.id, reminderId: reminder.id, offsetMinutes: reminder.offsetMinutes } as Record<string, unknown>,
        dedupeKey: reminder.dedupeKey ?? `booking-reminder:${booking.id}:${reminder.type}:${reminder.offsetMinutes}:${booking.startsAt.toISOString()}`,
      });
      if (job) {
        await prisma.bookingReminder.update({ where: { id: reminder.id }, data: { status: "QUEUED", notificationJobId: job.id } });
        queued += 1;
      } else {
        await prisma.bookingReminder.update({ where: { id: reminder.id }, data: { status: "CANCELLED" } });
      }
    } catch {
      await prisma.bookingReminder.update({ where: { id: reminder.id }, data: { status: "PENDING" } });
    }
  }
  return queued;
}

export async function processBookingMaintenance() {
  const now = new Date();
  const expiredHolds = await prisma.bookingHold.updateMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    data: { status: "EXPIRED" },
  });
  const expiredBookings = await prisma.booking.findMany({
    where: { status: "PENDING_PAYMENT", holdExpiresAt: { lte: now } },
    select: { id: true },
    take: 100,
  });
  let expiredCount = 0;
  for (const row of expiredBookings) {
    await prisma.$transaction(async (tx) => {
      const fresh = await tx.booking.findUnique({ where: { id: row.id } });
      if (!fresh || fresh.status !== "PENDING_PAYMENT" || !fresh.holdExpiresAt || fresh.holdExpiresAt > now) return;
      await tx.booking.update({ where: { id: fresh.id }, data: { status: "EXPIRED" } });
      await addBookingHistory(tx, fresh, "EXPIRED", "Bloqueo temporal vencido sin pago confirmado; horario liberado", {
        fromStatus: "PENDING_PAYMENT",
        changedByType: "SYSTEM",
        metadata: { holdExpiresAt: fresh.holdExpiresAt?.toISOString() } as Prisma.InputJsonValue,
      });
      await addBookingEvent(tx, fresh, "BOOKING_EXPIRED", { holdExpiresAt: fresh.holdExpiresAt?.toISOString() } as Prisma.InputJsonValue);
      await cancelPendingReminders(tx, fresh.id);
      await addBookingOutbox(tx, fresh, "BOOKING_EXPIRED", `booking-expired:${fresh.id}`, { reason: "HOLD_EXPIRED" } as Prisma.InputJsonValue);
    });
    expiredCount += 1;
  }
  const reminders = await processBookingReminders(20);
  return { expiredHolds: expiredHolds.count, expiredBookings: expiredCount, remindersQueued: reminders };
}

export async function handleBookingOutboxNotification(event: { id: string; tenantId: string; siteId: string; aggregateId: string; type: string; payload: Prisma.JsonValue }) {
  const payload = (event.payload && typeof event.payload === "object" ? event.payload : {}) as Record<string, unknown>;
  const bookingId = typeof payload.bookingId === "string" ? payload.bookingId : event.aggregateId;
  const booking = await prisma.booking.findFirst({ where: { id: bookingId, tenantId: event.tenantId, siteId: event.siteId } });
  if (!booking) return false;
  const map: Record<string, string> = {
    BOOKING_RECEIVED: "BOOKING_RECEIVED",
    BOOKING_CONFIRMED: "BOOKING_CONFIRMED",
    BOOKING_RESCHEDULED: "BOOKING_RESCHEDULED",
    BOOKING_CANCELLED: "BOOKING_CANCELLED",
    BOOKING_MEETING_LINK: "BOOKING_MEETING_LINK",
  };
  const templateKey = map[event.type];
  if (!templateKey) return false;
  const recipient = bookingRecipient(booking);
  if (!recipient.email) return false;
  const { enqueueNotification } = await import("../notifications/notifications.service.js");
  await enqueueNotification({
    tenantId: booking.tenantId,
    siteId: booking.siteId,
    event: templateKey,
    templateKey,
    orderId: booking.orderId ?? undefined,
    recipientEmail: recipient.email,
    recipientName: recipient.name,
    payload: { bookingId: booking.id, ...payload } as Record<string, unknown>,
    dedupeKey: `${event.type.toLowerCase()}:${booking.id}:${event.id}`,
  });
  return true;
}
