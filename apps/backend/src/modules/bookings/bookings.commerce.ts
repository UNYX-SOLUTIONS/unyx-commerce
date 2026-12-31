import { Prisma, type BookingModality, type BookingOrigin, type BookingStatus } from "@prisma/client";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "../cms/scope.js";
import { computeTax } from "../commerce/commerce.checkout.js";
import { deriveOrderAccessToken, sha256 } from "../commerce/commerce.tokens.js";
import { commercialDataForService, type ResolvedSlot, type ServiceRecord } from "./bookings.availability.js";
import { addBookingEvent, addBookingHistory, addBookingOutbox, scheduleBookingReminders } from "./bookings.workflow.service.js";

export interface NormalizedAnswer {
  questionId: string;
  label: string;
  type: string;
  value: Prisma.InputJsonValue;
}

function asText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function validateAnswers(service: ServiceRecord, rawAnswers: Array<{ questionId: string; value: unknown }>): NormalizedAnswer[] {
  const answerMap = new Map<string, unknown>();
  for (const answer of rawAnswers) answerMap.set(answer.questionId, answer.value);
  const validIds = new Set(service.questions.map((q) => q.id));
  for (const key of answerMap.keys()) {
    if (!validIds.has(key)) throw new AppError(400, "INVALID_ANSWER_QUESTION", "Una respuesta corresponde a una pregunta que no pertenece al servicio");
  }
  const normalized: NormalizedAnswer[] = [];
  for (const question of service.questions) {
    const value = answerMap.get(question.id);
    const options = Array.isArray(question.options) ? question.options.filter((o): o is string => typeof o === "string") : [];
    if (question.type === "SHORT_TEXT" || question.type === "LONG_TEXT") {
      if (value == null || value === "") {
        if (question.required) throw new AppError(400, "ANSWER_REQUIRED", `La pregunta "${question.label}" es obligatoria`);
        continue;
      }
      const text = asText(value);
      if (text === null) throw new AppError(400, "INVALID_ANSWER", `La respuesta a "${question.label}" debe ser texto`);
      const trimmed = text.trim();
      if (question.required && !trimmed) throw new AppError(400, "ANSWER_REQUIRED", `La pregunta "${question.label}" es obligatoria`);
      const max = question.maxLength ?? (question.type === "SHORT_TEXT" ? 500 : 4000);
      if (trimmed.length > max) throw new AppError(400, "ANSWER_TOO_LONG", `La respuesta a "${question.label}" supera el máximo permitido`);
      if (trimmed || question.required) normalized.push({ questionId: question.id, label: question.label, type: question.type, value: trimmed });
    } else if (question.type === "SINGLE_SELECT") {
      const text = asText(value);
      if (!text) {
        if (question.required) throw new AppError(400, "ANSWER_REQUIRED", `La pregunta "${question.label}" es obligatoria`);
        continue;
      }
      if (!options.includes(text)) throw new AppError(400, "INVALID_ANSWER_OPTION", `La opción seleccionada en "${question.label}" no es válida`);
      normalized.push({ questionId: question.id, label: question.label, type: question.type, value: text });
    } else if (question.type === "MULTI_SELECT") {
      if (value == null) {
        if (question.required) throw new AppError(400, "ANSWER_REQUIRED", `La pregunta "${question.label}" es obligatoria`);
        continue;
      }
      if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
        throw new AppError(400, "INVALID_ANSWER", `La respuesta a "${question.label}" debe ser una lista de opciones`);
      }
      const selected = [...new Set(value as string[])];
      if (selected.length === 0) {
        if (question.required) throw new AppError(400, "ANSWER_REQUIRED", `La pregunta "${question.label}" es obligatoria`);
        continue;
      }
      if (selected.some((item) => !options.includes(item))) throw new AppError(400, "INVALID_ANSWER_OPTION", `Una opción seleccionada en "${question.label}" no es válida`);
      normalized.push({ questionId: question.id, label: question.label, type: question.type, value: selected as Prisma.InputJsonValue });
    } else if (question.type === "CHECKBOX") {
      if (value == null) {
        if (question.required) throw new AppError(400, "ANSWER_REQUIRED", `Debes confirmar "${question.label}"`);
        continue;
      }
      if (typeof value !== "boolean") throw new AppError(400, "INVALID_ANSWER", `La respuesta a "${question.label}" debe ser booleana`);
      if (question.required && value !== true) throw new AppError(400, "ANSWER_REQUIRED", `Debes confirmar "${question.label}"`);
      normalized.push({ questionId: question.id, label: question.label, type: question.type, value });
    }
  }
  return normalized;
}

export interface BookingBuyerSnapshot {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  country: string;
  idType: string;
  idNumber: string;
  billing?: Record<string, unknown>;
  marketingOptIn?: boolean;
}

export interface CreateBookingOrderInTxInput {
  service: ServiceRecord;
  resource: ResolvedSlot["resource"];
  slot: ResolvedSlot;
  buyer: BookingBuyerSnapshot;
  customerId?: string | null;
  origin: BookingOrigin;
  modality?: BookingModality;
  answers: NormalizedAnswer[];
  idempotencyKey: string;
  termsVersion: string;
  marketingOptIn?: boolean;
  billing?: Record<string, unknown>;
  adminNotes?: string | null;
  holdId?: string | null;
  holdExpiresAt?: Date | null;
  bookingTokenHash?: string | null;
  actorId?: string | null;
  now?: Date;
  confirmWithoutPayment?: boolean;
}

export interface CreatedBookingOrder {
  orderId: string;
  orderNumber: string;
  bookingId: string;
  bookingNumber: string;
  status: BookingStatus;
  totalCents: number;
  subtotalCents: number;
  taxCents: number;
  currency: string;
  accessToken: string;
  bookingAccessToken?: string;
}

export async function createBookingOrderInTx(
  tx: Prisma.TransactionClient,
  scope: SiteScope,
  input: CreateBookingOrderInTxInput
): Promise<CreatedBookingOrder> {
  const { service, resource, slot, buyer, origin } = input;
  const now = input.now ?? new Date();
  const commercial = commercialDataForService(service);
  if (!commercial.offer.purchasable || commercial.priceCents == null) {
    throw new AppError(409, "SERVICE_NOT_PURCHASABLE", "El servicio no está disponible comercialmente para reservar");
  }
  const priceCents = commercial.priceCents;
  const tax = computeTax(priceCents, commercial.taxConfig);
  if (tax.issue) throw new AppError(409, "TAX_CONFIG_INCOMPLETE", "La configuración tributaria del servicio está incompleta");
  const subtotalCents = priceCents;
  const taxCents = tax.taxCents;
  const totalCents = tax.totalCents;
  const currency = commercial.currency.toUpperCase();
  const email = buyer.email.trim().toLowerCase();
  const buyerName = `${buyer.firstName} ${buyer.lastName}`.trim();

  let customerId = input.customerId ?? null;
  if (customerId) {
    const existing = await tx.customer.findFirst({ where: { id: customerId, tenantId: scope.tenantId, siteId: scope.siteId } });
    if (!existing) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Cliente no encontrado");
  } else {
    let customer = await tx.customer.findUnique({ where: { siteId_email: { siteId: scope.siteId, email } } });
    if (!customer) {
      customer = await tx.customer.create({
        data: {
          tenantId: scope.tenantId,
          siteId: scope.siteId,
          email,
          firstName: buyer.firstName,
          lastName: buyer.lastName,
          phone: buyer.phone || null,
          country: buyer.country || null,
          idType: buyer.idType || null,
          idNumber: buyer.idNumber || null,
          marketingOptIn: buyer.marketingOptIn ?? false,
          accountStatus: "GUEST",
          lastActivityAt: now,
        },
      });
      customerId = customer.id;
    } else if (customer.accountStatus === "GUEST" || origin === "ADMIN") {
      customer = await tx.customer.update({
        where: { id: customer.id },
        data: {
          firstName: buyer.firstName,
          lastName: buyer.lastName,
          phone: buyer.phone || customer.phone,
          country: buyer.country || customer.country,
          idType: buyer.idType || customer.idType,
          idNumber: buyer.idNumber || customer.idNumber,
          marketingOptIn: buyer.marketingOptIn ?? customer.marketingOptIn,
          lastActivityAt: now,
        },
      });
      customerId = customer.id;
    }
  }

  const year = now.getFullYear();
  const sequence = await tx.orderSequence.upsert({
    where: { siteId_year: { siteId: scope.siteId, year } },
    update: { lastNumber: { increment: 1 } },
    create: { siteId: scope.siteId, year, lastNumber: 1 },
  });
  const orderNumber = `ORD-${year}-${String(sequence.lastNumber).padStart(6, "0")}`;
  const bookingNumber = `RES-${year}-${String(sequence.lastNumber).padStart(6, "0")}`;
  const accessToken = deriveOrderAccessToken(scope.siteId, input.idempotencyKey);

  const modality = input.modality ?? service.modality;
  const policies = {
    cancellation: service.cancellationPolicy ?? null,
    reschedule: service.reschedulePolicy ?? null,
    confirmationRequirements: service.confirmationRequirements ?? null,
    isTestPolicy: Boolean(
      (service.cancellationPolicy as { isTestPolicy?: boolean } | null)?.isTestPolicy ||
        (service.reschedulePolicy as { isTestPolicy?: boolean } | null)?.isTestPolicy
    ),
  };
  const lineSnapshot = {
    booking: {
      serviceId: service.id,
      productId: service.productId,
      productSlug: commercial.productSlug,
      serviceName: commercial.name,
      resource: { id: resource.id, name: resource.name, type: resource.type, isTestData: resource.isTestData },
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
      occupancyStartAt: slot.occupancyStartAt.toISOString(),
      occupancyEndAt: slot.occupancyEndAt.toISOString(),
      timezone: slot.timeZone,
      durationMinutes: service.durationMinutes,
      modality,
      priceCents,
      currency,
      policies,
    },
    serviceConfig: {
      bufferBeforeMinutes: service.bufferBeforeMinutes,
      bufferAfterMinutes: service.bufferAfterMinutes,
      minNoticeMinutes: service.minNoticeMinutes,
      maxHorizonDays: service.maxHorizonDays,
      slotIntervalMinutes: service.slotIntervalMinutes,
      meetingProvider: service.meetingProvider,
      reminderOffsetsMinutes: service.reminderOffsetsMinutes,
      followUpDelayMinutes: service.followUpDelayMinutes,
      isTestData: service.isTestData,
    },
    rescheduleHistory: [],
  };
  const serviceSnapshot = {
    serviceId: service.id,
    productId: service.productId,
    productName: commercial.name,
    productSlug: commercial.productSlug,
    resource: { id: resource.id, name: resource.name, type: resource.type, timezone: resource.timezone, isTestData: resource.isTestData },
    durationMinutes: service.durationMinutes,
    bufferBeforeMinutes: service.bufferBeforeMinutes,
    bufferAfterMinutes: service.bufferAfterMinutes,
    modality,
    minNoticeMinutes: service.minNoticeMinutes,
    maxHorizonDays: service.maxHorizonDays,
    slotIntervalMinutes: service.slotIntervalMinutes,
    meetingProvider: service.meetingProvider,
    reminderOffsetsMinutes: service.reminderOffsetsMinutes,
    followUpDelayMinutes: service.followUpDelayMinutes,
    isTestData: service.isTestData,
    cancellationPolicy: service.cancellationPolicy ?? null,
    reschedulePolicy: service.reschedulePolicy ?? null,
    confirmationRequirements: service.confirmationRequirements ?? null,
  };

  const initialBookingStatus: BookingStatus = input.confirmWithoutPayment && totalCents === 0 ? "CONFIRMED" : "PENDING_PAYMENT";
  const order = await tx.order.create({
    data: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      customerId,
      orderNumber,
      buyer: {
        firstName: buyer.firstName,
        lastName: buyer.lastName,
        email,
        phone: buyer.phone,
        country: buyer.country,
        idType: buyer.idType,
        idNumber: buyer.idNumber,
      } as Prisma.InputJsonValue,
      billing: (input.billing ?? {}) as Prisma.InputJsonValue,
      currency,
      subtotalCents,
      discountCents: 0,
      taxCents,
      totalCents,
      status: initialBookingStatus === "CONFIRMED" ? "CONFIRMED" : "PENDING_PAYMENT",
      paymentStatus: "PENDING",
      fulfillmentStatus: "PENDING",
      termsVersion: input.termsVersion,
      termsAcceptedAt: now,
      marketingOptIn: input.marketingOptIn ?? buyer.marketingOptIn ?? false,
      idempotencyKey: input.idempotencyKey,
      publicTokenHash: sha256(accessToken),
      items: {
        create: {
          tenantId: scope.tenantId,
          siteId: scope.siteId,
          productId: service.productId,
          variantId: null,
          productName: commercial.name,
          sku: commercial.sku,
          productType: "BOOKABLE_SERVICE",
          imageUrl: null,
          quantity: 1,
          unitPriceCents: priceCents,
          subtotalCents,
          discountCents: 0,
          taxCents,
          totalCents,
          currency,
          taxConfig: (commercial.taxConfig ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          digitalAssetId: null,
          digitalAssetVersion: null,
          metadata: lineSnapshot as Prisma.InputJsonValue,
        },
      },
    },
    include: { items: true },
  });

  const booking = await tx.booking.create({
    data: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      bookingNumber,
      serviceId: service.id,
      productId: service.productId,
      resourceId: resource.id,
      customerId,
      orderId: order.id,
      holdId: input.holdId ?? null,
      origin,
      status: initialBookingStatus,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      occupancyStartAt: slot.occupancyStartAt,
      occupancyEndAt: slot.occupancyEndAt,
      timezone: slot.timeZone,
      durationMinutes: service.durationMinutes,
      modality,
      buyer: {
        firstName: buyer.firstName,
        lastName: buyer.lastName,
        email,
        phone: buyer.phone,
        country: buyer.country,
        idType: buyer.idType,
        idNumber: buyer.idNumber,
      } as Prisma.InputJsonValue,
      buyerEmail: email,
      buyerName,
      productNameSnapshot: commercial.name,
      productSkuSnapshot: commercial.sku,
      priceCents,
      currency,
      taxCents,
      totalCents,
      serviceSnapshot: serviceSnapshot as Prisma.InputJsonValue,
      policySnapshot: policies as Prisma.InputJsonValue,
      accessTokenHash: input.bookingTokenHash ?? null,
      holdExpiresAt: input.holdExpiresAt ?? null,
      confirmedAt: initialBookingStatus === "CONFIRMED" ? now : null,
      adminNotes: input.adminNotes?.trim() || null,
      idempotencyKey: input.idempotencyKey,
      answers: input.answers.length
        ? {
            create: input.answers.map((answer) => ({
              questionId: answer.questionId,
              tenantId: scope.tenantId,
              siteId: scope.siteId,
              labelSnapshot: answer.label,
              typeSnapshot: answer.type as never,
              value: answer.value,
            })),
          }
        : undefined,
    },
    include: { answers: true },
  });

  await tx.orderStatusHistory.create({
    data: {
      orderId: order.id,
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      toStatus: initialBookingStatus === "CONFIRMED" ? "CONFIRMED" : "PENDING_PAYMENT",
      paymentTo: "PENDING",
      fulfillmentTo: "PENDING",
      note: initialBookingStatus === "CONFIRMED" ? "Reserva administrativa sin importe; no requiere pago" : "Pedido de reserva creado; pendiente de pago",
      changedById: input.actorId ?? customerId,
    },
  });
  await tx.orderEvent.create({
    data: {
      orderId: order.id,
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      type: "BOOKING_ORDER_CREATED",
      payload: { bookingId: booking.id, bookingNumber, serviceId: service.id, resourceId: resource.id, startsAt: slot.startsAt.toISOString(), totalCents, currency } as Prisma.InputJsonValue,
    },
  });
  if (input.holdId) {
    await tx.bookingHold.update({
      where: { id: input.holdId },
      data: { status: "CONSUMED", orderId: order.id },
    });
  }
  await addBookingHistory(tx, booking, initialBookingStatus, initialBookingStatus === "CONFIRMED" ? "Reserva administrativa sin importe confirmada sin pago" : "Reserva creada; pendiente de pago", {
    changedById: input.actorId ?? null,
    changedByType: origin === "ADMIN" ? "ADMIN" : "CUSTOMER",
    metadata: { orderId: order.id, orderNumber, totalCents, currency, origin } as Prisma.InputJsonValue,
  });
  await addBookingEvent(tx, booking, "BOOKING_CREATED", {
    origin,
    orderId: order.id,
    orderNumber,
    startsAt: slot.startsAt.toISOString(),
    endsAt: slot.endsAt.toISOString(),
    resourceId: resource.id,
    timezone: slot.timeZone,
    priceCents,
    currency,
    policies,
  } as Prisma.InputJsonValue);
  await addBookingOutbox(tx, booking, "BOOKING_RECEIVED", `booking-received:${booking.id}`, { orderId: order.id, orderNumber } as Prisma.InputJsonValue);
  if (initialBookingStatus === "CONFIRMED") {
    await scheduleBookingReminders(tx, booking, { reminderOffsetsMinutes: service.reminderOffsetsMinutes, followUpDelayMinutes: service.followUpDelayMinutes }, now);
    await addBookingOutbox(tx, booking, "BOOKING_CONFIRMED", `booking-confirmed:${booking.id}:admin-free`, { orderId: order.id } as Prisma.InputJsonValue);
  }
  return {
    orderId: order.id,
    orderNumber,
    bookingId: booking.id,
    bookingNumber,
    status: booking.status,
    totalCents,
    subtotalCents,
    taxCents,
    currency,
    accessToken,
  };
}
