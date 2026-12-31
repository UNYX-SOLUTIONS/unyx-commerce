import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/config/prisma.js";
import type { SiteScope } from "../src/modules/cms/scope.js";
import {
  cancelBooking,
  completeBooking,
  adminCreateBooking,
  createService,
  deleteService,
  getAdminBooking,
  listServices,
  markBookingNoShow,
  rescheduleBooking,
  resolvePendingBooking,
  setBookingMeetingLink,
  updateService,
} from "../src/modules/bookings/bookings.service.js";
import {
  generateDaySlots,
  loadService,
} from "../src/modules/bookings/bookings.availability.js";
import {
  checkoutBooking,
  createBookingHold,
  downloadBookingIcs,
  getBookingConfirmation,
  getCustomerBooking,
  getPublicAvailability,
  getPublicService,
  listPublicServices,
  releaseBookingHold,
} from "../src/modules/bookings/bookings.public.service.js";
import {
  processBookingMaintenance,
  processBookingReminders,
} from "../src/modules/bookings/bookings.workflow.service.js";
import { processOutboxEvents } from "../src/modules/notifications/notifications.service.js";
import { sandboxSignature } from "../src/modules/payments/payments.adapters.js";
import { encryptSecretJson } from "../src/modules/payments/payments.crypto.js";
import { createPaymentForOrder, simulateSandboxPayment } from "../src/modules/payments/payments.service.js";
import { zonedToUtc } from "../src/modules/bookings/bookings.time.js";

const WEBHOOK_SECRET = "test-booking-webhook-secret-123456";
const createdTenants: string[] = [];

interface Fixture {
  scope: SiteScope;
  productId: string;
  serviceId: string;
  resourceId: string;
  scheduleId: string;
  questionId: string;
  configId: string;
  slug: string;
}

async function createFixture(options: {
  priceCents?: number | null;
  durationMinutes?: number;
  bufferBeforeMinutes?: number;
  bufferAfterMinutes?: number;
  slotIntervalMinutes?: number;
  maxHorizonDays?: number;
  rules?: Array<{ dayOfWeek: number; startMinute: number; endMinute: number }>;
} = {}): Promise<Fixture> {
  const suffix = randomUUID().slice(0, 10);
  const tenant = await prisma.tenant.create({ data: { name: `Booking Test ${suffix}`, slug: `booking-test-${suffix}`, status: "ACTIVE", contactEmail: "booking-test@demo.invalid" } });
  createdTenants.push(tenant.id);
  const site = await prisma.site.create({ data: { name: `Booking Site ${suffix}`, slug: `booking-site-${suffix}`, timezone: "America/Guayaquil", status: "ACTIVE", tenantId: tenant.id } });
  const priceCents = options.priceCents === undefined ? 5000 : options.priceCents;
  const taxConfig = { taxable: true, taxClass: "development-test", taxRateBps: 0, pricesIncludeTax: true };
  const slug = `servicio-test-${suffix}`;
  const product = await prisma.product.create({
    data: {
      tenantId: tenant.id, siteId: site.id, name: "Asesoría test", slug, sku: `SKU-${suffix}`, type: "BOOKABLE_SERVICE",
      shortDescription: "Servicio de prueba", description: "Servicio de prueba", priceCents, currency: "USD", taxConfig: taxConfig as never,
      status: "PUBLISHED", availability: "AVAILABLE", visible: true, sortOrder: 0,
      publishedData: { name: "Asesoría test", shortDescription: "Servicio de prueba", description: "Servicio de prueba", visible: true, availability: "AVAILABLE", priceCents, compareAtPriceCents: null, currency: "USD", taxConfig, attributes: {}, status: "PUBLISHED", type: "BOOKABLE_SERVICE" } as never,
    },
  });
  const rules = options.rules ?? [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startMinute: 8 * 60, endMinute: 20 * 60 }));
  const schedule = await prisma.availabilitySchedule.create({ data: { tenantId: tenant.id, siteId: site.id, name: "Horario test", timezone: "America/Guayaquil", active: true, isTestData: true, rules: { create: rules } } });
  const resource = await prisma.bookingResource.create({ data: { tenantId: tenant.id, siteId: site.id, name: "Profesional test", type: "PERSON", timezone: "America/Guayaquil", capacity: 1, active: true, isTestData: true, availabilityScheduleId: schedule.id } });
  const service = await prisma.bookingService.create({
    data: {
      tenantId: tenant.id, siteId: site.id, productId: product.id, durationMinutes: options.durationMinutes ?? 60, bufferBeforeMinutes: options.bufferBeforeMinutes ?? 0, bufferAfterMinutes: options.bufferAfterMinutes ?? 0,
      modality: "VIRTUAL", capacity: 1, availabilityScheduleId: schedule.id, minNoticeMinutes: 0, maxHorizonDays: options.maxHorizonDays ?? 365, slotIntervalMinutes: options.slotIntervalMinutes ?? 30,
      cancellationPolicy: { allowCustomerCancellation: true, allowCustomerReschedule: true, minNoticeMinutes: 0, maxReschedules: 2, isTestPolicy: true, text: "Política ficticia de prueba" } as never,
      reschedulePolicy: { allowCustomerReschedule: true, minNoticeMinutes: 0, maxReschedules: 2, isTestPolicy: true, text: "Política ficticia de prueba" } as never,
      confirmationRequirements: { requiresPayment: true, autoConfirmOnPayment: true, requiresManualApproval: false } as never,
      reminderOffsetsMinutes: [60, 15] as never, followUpDelayMinutes: 60, meetingProvider: "MANUAL", active: true, isTestData: true,
      resourceAssignments: { create: { tenantId: tenant.id, siteId: site.id, resourceId: resource.id, priority: 0 } },
      questions: { create: [{ tenantId: tenant.id, siteId: site.id, label: "Objetivo de la sesión", type: "SHORT_TEXT", required: true, maxLength: 300, position: 0, active: true }] },
    },
    include: { questions: true },
  });
  const config = await prisma.paymentProviderConfig.create({
    data: {
      tenantId: tenant.id, siteId: site.id, provider: "sandbox_local", displayName: "Sandbox test", environment: "SANDBOX", enabled: true, currencies: ["USD"], priority: 1,
      capabilities: { createSession: true, queryStatus: true, verifyWebhook: true, cancelSession: true, refunds: false, hostedRedirect: false } as never,
      credentialsCiphertext: encryptSecretJson({ webhookSecret: WEBHOOK_SECRET, simulateCreate: "ok" }),
      credentialFields: { configured: true, fields: ["simulateCreate", "webhookSecret"] } as never,
      lastConfiguredAt: new Date(),
    },
  });
  return {
    scope: { tenantId: tenant.id, siteId: site.id, site },
    productId: product.id,
    serviceId: service.id,
    resourceId: resource.id,
    scheduleId: schedule.id,
    questionId: service.questions[0]!.id,
    configId: config.id,
    slug,
  };
}

function slotIso(date: string, hour: number, minute = 0): string {
  const utc = zonedToUtc(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10)), hour, minute, "America/Guayaquil");
  if (!utc) throw new Error("invalid local time");
  return utc.toISOString();
}

async function holdAndCheckout(fixture: Fixture, date: string, hour: number, minute = 0, email = `buyer-${randomUUID().slice(0, 8)}@demo.invalid`, idem = `idem-${randomUUID()}`) {
  const startsAt = slotIso(date, hour, minute);
  const hold = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt });
  const checkout = await checkoutBooking(fixture.scope, {
    holdToken: hold.holdToken,
    firstName: "Comprador", lastName: "Prueba", email, phone: "+593900000000", country: "EC", idType: "", idNumber: "", billing: {}, marketingOptIn: false,
    acceptedTerms: true, termsVersion: "test-terms", expectedTotalCents: hold.hold.totalCents, expectedCurrency: hold.hold.currency,
    idempotencyKey: idem,
    answers: [{ questionId: fixture.questionId, value: "Objetivo de prueba" }],
  });
  const order = await prisma.order.findUniqueOrThrow({ where: { id: checkout.order!.id } });
  return { hold, checkout, order, email };
}

async function createConfirmed(fixture: Fixture, date: string, hour: number, minute = 0, email?: string) {
  const data = await holdAndCheckout(fixture, date, hour, minute, email);
  const payment = await createPaymentForOrder(fixture.scope, data.order, { idempotencyKey: `pay-${randomUUID()}` });
  await simulateSandboxPayment(fixture.scope, data.order, payment.payment.id, "approved");
  await processOutboxEvents(50);
  await processOutboxEvents(50);
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: data.checkout.booking.id } });
  return { ...data, payment, booking };
}

async function signedSandboxWebhook(fixture: Fixture, order: { totalCents: number; currency: string }, externalReference: string, eventId: string, status = "approved") {
  const rawBody = JSON.stringify({ id: eventId, type: `payment.${status}`, createdAt: new Date().toISOString(), data: { reference: externalReference, status, amountCents: order.totalCents, currency: order.currency, environment: "SANDBOX" } });
  const timestamp = String(Date.now());
  const signature = sandboxSignature(WEBHOOK_SECRET, timestamp, rawBody);
  return { rawBody, headers: { "content-type": "application/json", "x-sandbox-timestamp": timestamp, "x-sandbox-signature": signature } };
}

afterAll(async () => {
  if (createdTenants.length) {
    await prisma.notificationJob.deleteMany({ where: { tenantId: { in: createdTenants } } }).catch(() => undefined);
    await prisma.tenant.deleteMany({ where: { id: { in: createdTenants } } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

describe("Fase 8 - reservas contra PostgreSQL real", () => {
  it("valida servicios incompletos (precio pendiente) y no permite bloquear horarios", async () => {
    const fixture = await createFixture({ priceCents: null });
    const service = await loadService(fixture.scope, fixture.serviceId);
    expect(service).toBeTruthy();
    const publicService = await getPublicService(fixture.scope, fixture.slug);
    expect(publicService.service.bookable).toBe(false);
    expect(publicService.service.pricePending).toBe(true);
    await expect(createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt: slotIso("2027-01-11", 9) })).rejects.toMatchObject({ code: expect.stringMatching(/PRICE_PENDING|SERVICE_INCOMPLETE/) });
    const services = await listPublicServices(fixture.scope);
    expect(services.data[0]?.bookable).toBe(false);
  });

  it("administra servicios y detecta configuración completa/incompleta", async () => {
    const fixture = await createFixture();
    const list = await listServices(fixture.scope);
    expect(list.summary.total).toBe(1);
    expect(list.summary.complete).toBe(1);
    // Un segundo producto BOOKABLE_SERVICE puede configurarse, pero duplicar el mismo producto falla.
    await expect(createService(fixture.scope, {
      productId: fixture.productId, durationMinutes: 30, bufferBeforeMinutes: 0, bufferAfterMinutes: 0, modality: "VIRTUAL", capacity: 1,
      availabilityScheduleId: fixture.scheduleId, minNoticeMinutes: 0, maxHorizonDays: 30, slotIntervalMinutes: 30,
      cancellationPolicy: null, reschedulePolicy: null, confirmationRequirements: null, reminderOffsetsMinutes: null, followUpDelayMinutes: null,
      meetingProvider: "MANUAL", active: true, isTestData: true, internalNotes: null, resourceIds: [fixture.resourceId], questions: [],
    })).rejects.toMatchObject({ code: "SERVICE_PRODUCT_CONFLICT" });
    const updated = await updateService(fixture.scope, fixture.serviceId, {
      productId: fixture.productId, durationMinutes: 45, bufferBeforeMinutes: 5, bufferAfterMinutes: 10, modality: "VIRTUAL", capacity: 1,
      availabilityScheduleId: fixture.scheduleId, minNoticeMinutes: 0, maxHorizonDays: 60, slotIntervalMinutes: 30,
      cancellationPolicy: { allowCustomerCancellation: true, allowCustomerReschedule: true, isTestPolicy: true }, reschedulePolicy: { allowCustomerReschedule: true, isTestPolicy: true },
      confirmationRequirements: { requiresPayment: true, autoConfirmOnPayment: true }, reminderOffsetsMinutes: [60], followUpDelayMinutes: 30,
      meetingProvider: "MANUAL", active: true, isTestData: true, internalNotes: "nota", resourceIds: [fixture.resourceId],
      questions: [{ id: fixture.questionId, label: "Objetivo actualizado", type: "SHORT_TEXT", required: true, maxLength: 200, active: true }],
    });
    expect(updated.durationMinutes).toBe(45);
    expect(updated.questions[0]?.label).toBe("Objetivo actualizado");
    await expect(deleteService(fixture.scope, fixture.serviceId)).resolves.toEqual({ id: fixture.serviceId });
  });

  it("impide reservas simultáneas, solapamientos parciales y considera buffers", async () => {
    const fixture = await createFixture({ durationMinutes: 60, bufferAfterMinutes: 15, slotIntervalMinutes: 30 });
    const startsAt = slotIso("2027-01-11", 9);
    const results = await Promise.allSettled([
      createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt }),
      createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]!.reason?.code ?? rejected[0]!.reason?.message)).toMatch(/SLOT_UNAVAILABLE/);
    const winning = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof createBookingHold>>>).value;
    expect(winning.hold.startsAt).toBe(startsAt);
    // Solapamiento parcial: 09:30-10:30 solapa con 09:00-10:00 + buffer posterior 15 min.
    await expect(createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt: slotIso("2027-01-11", 9, 30) })).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE" });
    // 10:00 tampoco cabe: la ocupación efectiva previa termina 10:15.
    await expect(createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt: slotIso("2027-01-11", 10) })).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE" });
    // 10:30 ya no se solapa con la ocupación efectiva (10:15).
    const later = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt: slotIso("2027-01-11", 10, 30) });
    expect(later.hold.startsAt).toBe(slotIso("2027-01-11", 10, 30));
    await releaseBookingHold(fixture.scope, winning.holdToken);
    await releaseBookingHold(fixture.scope, later.holdToken);
  });

  it("libera bloqueos expirados y permite reservar nuevamente", async () => {
    const fixture = await createFixture();
    const startsAt = slotIso("2027-01-11", 11);
    const hold = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt });
    await prisma.bookingHold.update({ where: { id: hold.hold.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const maintenance = await processBookingMaintenance();
    expect(maintenance.expiredHolds).toBeGreaterThanOrEqual(1);
    const stored = await prisma.bookingHold.findUniqueOrThrow({ where: { id: hold.hold.id } });
    expect(stored.status).toBe("EXPIRED");
    const again = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt });
    expect(again.hold.id).not.toBe(hold.hold.id);
    // Checkout sobre hold expirado debe rechazarse y no crear pedido.
    await prisma.bookingHold.update({ where: { id: again.hold.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(checkoutBooking(fixture.scope, {
      holdToken: again.holdToken, firstName: "A", lastName: "B", email: "expired@demo.invalid", phone: "", country: "", idType: "", idNumber: "", billing: {}, marketingOptIn: false,
      acceptedTerms: true, termsVersion: "test", expectedTotalCents: again.hold.totalCents, expectedCurrency: again.hold.currency, idempotencyKey: `idem-${randomUUID()}`, answers: [{ questionId: fixture.questionId, value: "x" }],
    })).rejects.toMatchObject({ code: "HOLD_EXPIRED" });
  });

  it("checkout valida importe, consume el bloqueo y es idempotente", async () => {
    const fixture = await createFixture();
    const startsAt = slotIso("2027-01-12", 9);
    const hold = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt });
    const basePayload = {
      holdToken: hold.holdToken, firstName: "Comprador", lastName: "Prueba", email: "checkout@demo.invalid", phone: "", country: "", idType: "", idNumber: "", billing: {}, marketingOptIn: false,
      acceptedTerms: true as const, termsVersion: "test", expectedTotalCents: hold.hold.totalCents, expectedCurrency: hold.hold.currency, idempotencyKey: `idem-${randomUUID()}`,
      answers: [{ questionId: fixture.questionId, value: "Respuesta" }],
    };
    await expect(checkoutBooking(fixture.scope, { ...basePayload, expectedTotalCents: hold.hold.totalCents + 1 })).rejects.toMatchObject({ code: "TOTAL_CHANGED" });
    await expect(checkoutBooking(fixture.scope, { ...basePayload, answers: [] })).rejects.toMatchObject({ code: "ANSWER_REQUIRED" });
    const first = await checkoutBooking(fixture.scope, basePayload);
    expect(first.reused).toBe(false);
    expect(first.booking.status).toBe("PENDING_PAYMENT");
    expect(first.order?.paymentStatus).toBe("PENDING");
    expect(first.order?.status).toBe("PENDING_PAYMENT");
    const storedHold = await prisma.bookingHold.findUniqueOrThrow({ where: { id: hold.hold.id } });
    expect(storedHold.status).toBe("CONSUMED");
    const second = await checkoutBooking(fixture.scope, basePayload);
    expect(second.reused).toBe(true);
    expect(second.booking.id).toBe(first.booking.id);
    expect(second.order?.orderNumber).toBe(first.order?.orderNumber);
    const count = await prisma.booking.count({ where: { tenantId: fixture.scope.tenantId, siteId: fixture.scope.siteId } });
    expect(count).toBe(1);
    const itemMetadata = await prisma.orderItem.findFirstOrThrow({ where: { orderId: first.order!.id } });
    expect((itemMetadata.metadata as Record<string, unknown>)).toMatchObject({ booking: expect.objectContaining({ serviceId: fixture.serviceId, timezone: "America/Guayaquil", durationMinutes: 60, modality: "VIRTUAL", priceCents: 5000, currency: "USD" }) });
  });

  it("confirma reserva solo con pago capturado, tolera eventos duplicados y maneja rechazo/tardanza", async () => {
    const fixture = await createFixture();
    const data = await holdAndCheckout(fixture, "2027-01-13", 9);
    const paymentRes = await createPaymentForOrder(fixture.scope, data.order, { idempotencyKey: `pay-${randomUUID()}` });
    const externalReference = paymentRes.payment.externalReference!;
    const webhook = await signedSandboxWebhook(fixture, data.order, externalReference, `evt-${randomUUID()}`);
    const { processPaymentWebhook } = await import("../src/modules/payments/payments.service.js");
    const firstResult = await processPaymentWebhook("sandbox_local", fixture.configId, webhook.rawBody, webhook.headers);
    expect(firstResult.result).toBe("APPLIED");
    const duplicate = await processPaymentWebhook("sandbox_local", fixture.configId, webhook.rawBody, webhook.headers);
    expect(duplicate.result).toBe("DUPLICATE_EVENT");
    await processOutboxEvents(50);
    await processOutboxEvents(50);
    const confirmed = await prisma.booking.findUniqueOrThrow({ where: { id: data.checkout.booking.id } });
    expect(confirmed.status).toBe("CONFIRMED");
    expect(confirmed.confirmedAt).toBeTruthy();
    const order = await prisma.order.findUniqueOrThrow({ where: { id: data.order.id } });
    expect(order.paymentStatus).toBe("PAID");
    expect(order.status).toBe("CONFIRMED");
    expect(order.fulfillmentStatus).toBe("PENDING");
    const confirmedCount = await prisma.booking.count({ where: { orderId: order.id, status: "CONFIRMED" } });
    expect(confirmedCount).toBe(1);
    const history = await prisma.bookingStatusHistory.findMany({ where: { bookingId: confirmed.id, toStatus: "CONFIRMED" } });
    expect(history).toHaveLength(1);
    const reminders = await prisma.bookingReminder.findMany({ where: { bookingId: confirmed.id, status: "PENDING" } });
    expect(reminders.length).toBeGreaterThan(0);

    // Pago rechazado: no confirma y conserva reserva pendiente hasta expirar.
    const rejectedFixture = await createFixture();
    const rejectedData = await holdAndCheckout(rejectedFixture, "2027-01-13", 11);
    const rejectedPayment = await createPaymentForOrder(rejectedFixture.scope, rejectedData.order, { idempotencyKey: `pay-${randomUUID()}` });
    const failed = await simulateSandboxPayment(rejectedFixture.scope, rejectedData.order, rejectedPayment.payment.id, "failed");
    expect(failed.result).toBe("APPLIED");
    await processOutboxEvents(50);
    const stillPending = await prisma.booking.findUniqueOrThrow({ where: { id: rejectedData.checkout.booking.id } });
    expect(stillPending.status).toBe("PENDING_PAYMENT");
    const failedPayment = await prisma.payment.findUniqueOrThrow({ where: { id: rejectedPayment.payment.id } });
    expect(failedPayment.status).toBe("FAILED");

    // Pago tardío después de expirar el bloqueo y con el recurso libre -> PENDING_RESOLUTION + incidencia.
    await prisma.booking.update({ where: { id: rejectedData.checkout.booking.id }, data: { holdExpiresAt: new Date(Date.now() - 5000) } });
    await prisma.bookingHold.updateMany({ where: { orderId: rejectedData.order.id, status: "CONSUMED" }, data: { status: "CONSUMED" } });
    await processBookingMaintenance();
    const expiredBooking = await prisma.booking.findUniqueOrThrow({ where: { id: rejectedData.checkout.booking.id } });
    expect(expiredBooking.status).toBe("EXPIRED");
    // Un pago llega tarde sobre un pedido aún pagable; para poder simularlo reabrimos el pedido a PENDING_PAYMENT
    // manteniendo la reserva EXPIRED (escenario de webhook tardío).
    await prisma.order.update({ where: { id: rejectedData.order.id }, data: { status: "PENDING_PAYMENT", paymentStatus: "PENDING" } });
    const lateOrder = await prisma.order.findUniqueOrThrow({ where: { id: rejectedData.order.id } });
    const latePayment = await createPaymentForOrder(rejectedFixture.scope, lateOrder, { idempotencyKey: `pay-late-${randomUUID()}` });
    const lateSim = await simulateSandboxPayment(rejectedFixture.scope, lateOrder, latePayment.payment.id, "approved");
    expect(lateSim.result).toBe("APPLIED");
    await processOutboxEvents(50);
    await processOutboxEvents(50);
    const lateResult = await prisma.booking.findUniqueOrThrow({ where: { id: rejectedData.checkout.booking.id } });
    expect(lateResult.status).toBe("PENDING_RESOLUTION");
    expect(lateResult.incidentReason).toBeTruthy();
    const reconciliations = await prisma.paymentReconciliation.findMany({ where: { paymentId: latePayment.payment.id, status: "INCIDENT" } });
    expect(reconciliations.some((r) => r.issueType === "LATE_PAYMENT_BOOKING_EXPIRED_HOLD")).toBe(true);
    // No debe existir una segunda reserva confirmada para el mismo horario.
    const confirmedSameSlot = await prisma.booking.count({ where: { tenantId: rejectedFixture.scope.tenantId, siteId: rejectedFixture.scope.siteId, resourceId: rejectedFixture.resourceId, status: "CONFIRMED", startsAt: rejectedData.checkout.booking.startsAt } });
    expect(confirmedSameSlot).toBe(0);
    // Resolución administrativa: cancelar deja reembolso pendiente de revisión.
    const resolved = await resolvePendingBooking(rejectedFixture.scope, "admin-test", rejectedData.checkout.booking.id, { action: "CANCEL", reason: "Pago tardío" });
    expect(resolved.booking.status).toBe("CANCELLED");
    expect(resolved.booking.refundRequired).toBe(true);
  });

  it("pago tardío con recurso ya ocupado registra incidencia y no confirma ni reasigna", async () => {
    const fixture = await createFixture();
    const data = await holdAndCheckout(fixture, "2027-01-14", 9);
    const paymentRes = await createPaymentForOrder(fixture.scope, data.order, { idempotencyKey: `pay-${randomUUID()}` });
    // Expirar reserva A.
    await prisma.booking.update({ where: { id: data.checkout.booking.id }, data: { holdExpiresAt: new Date(Date.now() - 5000) } });
    await processBookingMaintenance();
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: data.checkout.booking.id } })).status).toBe("EXPIRED");
    // Otro comprador ocupa el mismo horario con un bloqueo activo.
    const otherHold = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt: slotIso("2027-01-14", 9) });
    // Evento de pago aprobado tardío para A.
    const webhook = await signedSandboxWebhook(fixture, data.order, paymentRes.payment.externalReference!, `evt-late-${randomUUID()}`);
    const { processPaymentWebhook } = await import("../src/modules/payments/payments.service.js");
    const result = await processPaymentWebhook("sandbox_local", fixture.configId, webhook.rawBody, webhook.headers);
    expect(result.result).toBe("APPLIED");
    await processOutboxEvents(50);
    await processOutboxEvents(50);
    const late = await prisma.booking.findUniqueOrThrow({ where: { id: data.checkout.booking.id } });
    expect(late.status).toBe("PENDING_RESOLUTION");
    expect(late.incidentReason).toMatch(/ocupado/);
    const reconciliation = await prisma.paymentReconciliation.findFirst({ where: { paymentId: paymentRes.payment.id, issueType: "LATE_PAYMENT_BOOKING_CONFLICT", status: "INCIDENT" } });
    expect(reconciliation).toBeTruthy();
    const confirmedForSlot = await prisma.booking.count({ where: { resourceId: fixture.resourceId, status: { in: ["CONFIRMED", "RESCHEDULED"] }, startsAt: data.checkout.booking.startsAt } });
    expect(confirmedForSlot).toBe(0);
    expect((await prisma.bookingHold.findUniqueOrThrow({ where: { id: otherHold.hold.id } })).status).toBe("ACTIVE");
    await releaseBookingHold(fixture.scope, otherHold.holdToken);
  });

  it("reprograma de forma consistente, libera el horario anterior y conserva información financiera", async () => {
    const fixture = await createFixture();
    const created = await createConfirmed(fixture, "2027-01-15", 9);
    const oldStartsAt = created.booking.startsAt;
    const newStartsAt = slotIso("2027-01-15", 11);
    const result = await rescheduleBooking(fixture.scope, { id: "admin-test", type: "ADMIN" }, created.booking.id, { startsAt: newStartsAt, reason: "Cambio de prueba" });
    expect(result.booking.status).toBe("RESCHEDULED");
    expect(result.booking.rescheduleCount).toBe(1);
    expect(result.booking.previousStartsAt).toBe(oldStartsAt.toISOString());
    expect(result.booking.totalCents).toBe(created.booking.totalCents);
    expect(result.booking.order?.paymentStatus).toBe("PAID");
    const order = await prisma.order.findUniqueOrThrow({ where: { id: created.order.id }, include: { items: true } });
    expect(order.totalCents).toBe(created.order.totalCents);
    expect(order.paymentStatus).toBe("PAID");
    const metadata = order.items[0]!.metadata as { rescheduleHistory?: unknown[] };
    expect(Array.isArray(metadata.rescheduleHistory)).toBe(true);
    expect(metadata.rescheduleHistory!.length).toBe(1);
    const reminders = await prisma.bookingReminder.findMany({ where: { bookingId: created.booking.id, status: "PENDING", type: "REMINDER" } });
    expect(reminders.length).toBeGreaterThan(0);
    expect(reminders.every((r) => r.dueAt.getTime() < new Date(newStartsAt).getTime())).toBe(true);
    // El horario anterior queda liberado a nivel de exclusión y disponibilidad.
    const oldHold = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt: oldStartsAt.toISOString() });
    expect(oldHold.hold.id).toBeTruthy();
    await releaseBookingHold(fixture.scope, oldHold.holdToken);
  });

  it("resuelve reprogramaciones concurrentes al mismo horario sin duplicar", async () => {
    const fixture = await createFixture();
    const a = await createConfirmed(fixture, "2027-01-18", 9);
    const b = await createConfirmed(fixture, "2027-01-18", 10);
    const target = slotIso("2027-01-18", 14);
    const results = await Promise.allSettled([
      rescheduleBooking(fixture.scope, { id: "admin-a", type: "ADMIN" }, a.booking.id, { startsAt: target }),
      rescheduleBooking(fixture.scope, { id: "admin-b", type: "ADMIN" }, b.booking.id, { startsAt: target }),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    const atTarget = await prisma.booking.count({ where: { resourceId: fixture.resourceId, startsAt: new Date(target), status: { in: ["CONFIRMED", "RESCHEDULED"] } } });
    expect(atTarget).toBe(1);
  });

  it("cancela, registra reembolso pendiente y libera el horario; completar actualiza cumplimiento", async () => {
    const fixture = await createFixture();
    const created = await createConfirmed(fixture, "2027-01-19", 9);
    const cancelled = await cancelBooking(fixture.scope, { id: "admin-test", type: "ADMIN" }, created.booking.id, { reason: "Cancelación de prueba" });
    expect(cancelled.booking.status).toBe("CANCELLED");
    expect(cancelled.booking.refundRequired).toBe(true);
    expect(cancelled.booking.refundNote).toMatch(/reembolso/i);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: created.order.id } });
    expect(order.paymentStatus).toBe("PAID");
    expect(await prisma.orderEvent.count({ where: { orderId: created.order.id, type: "BOOKING_CANCELLED_REFUND_REVIEW" } })).toBe(1);
    expect(await prisma.bookingReminder.count({ where: { bookingId: created.booking.id, status: { in: ["PENDING", "QUEUED"] } } })).toBe(0);
    const released = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt: created.booking.startsAt.toISOString() });
    await releaseBookingHold(fixture.scope, released.holdToken);

    // Completar: mover a pasado, completar y verificar cumplimiento/follow-up.
    const second = await createConfirmed(fixture, "2027-01-20", 9);
    const pastStart = new Date(Date.now() - 30 * 60_000);
    const pastEnd = new Date(Date.now() - 0);
    await prisma.booking.update({ where: { id: second.booking.id }, data: { startsAt: pastStart, endsAt: pastEnd, occupancyStartAt: pastStart, occupancyEndAt: pastEnd, status: "CONFIRMED" } });
    const completed = await completeBooking(fixture.scope, "admin-test", second.booking.id);
    expect(completed.booking.status).toBe("COMPLETED");
    expect(completed.booking.order?.status).toBe("COMPLETED");
    expect(completed.booking.order?.fulfillmentStatus).toBe("DELIVERED");
    const followUp = await prisma.bookingReminder.findFirst({ where: { bookingId: second.booking.id, type: "FOLLOW_UP" } });
    expect(followUp).toBeTruthy();
    // No-show en una reserva pasada.
    const third = await createConfirmed(fixture, "2027-01-21", 9);
    await prisma.booking.update({ where: { id: third.booking.id }, data: { startsAt: pastStart, endsAt: pastEnd, occupancyStartAt: pastStart, occupancyEndAt: pastEnd, status: "CONFIRMED" } });
    const noShow = await markBookingNoShow(fixture.scope, "admin-test", third.booking.id);
    expect(noShow.booking.status).toBe("NO_SHOW");
  });

  it("crea reservas administrativas aplicando pago pendiente y concurrencia", async () => {
    const fixture = await createFixture();
    const startsAt = slotIso("2027-01-22", 9);
    const created = await adminCreateBooking(fixture.scope, "admin-test", {
      serviceId: fixture.serviceId, startsAt, firstName: "Cliente", lastName: "Admin", email: "cliente.admin@demo.invalid", phone: "", country: "", idType: "", idNumber: "",
      answers: [{ questionId: fixture.questionId, value: "Objetivo admin" }], adminNotes: "Creada por administración",
    });
    expect(created.booking.origin).toBe("ADMIN");
    expect(created.booking.status).toBe("PENDING_PAYMENT");
    expect(created.order?.status).toBe("PENDING_PAYMENT");
    expect(created.order?.paymentStatus).toBe("PENDING");
    expect(created.booking.allowedActions.isPaid).toBe(false);
    expect(created.booking.allowedActions.canEditAmount).toBe(false);
    // Misma regla de concurrencia: un hold público simultáneo no obtiene el mismo horario.
    await expect(createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt })).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE" });
  });

  it("restringe acceso a reunión, ICS y reservas a compradores autorizados y respeta tenant", async () => {
    const fixture = await createFixture();
    const created = await createConfirmed(fixture, "2027-01-25", 9, 0, "privado@demo.invalid");
    const meetingUrl = "https://meet.example.invalid/sala-autorizada-123";
    const withLink = await setBookingMeetingLink(fixture.scope, "admin-test", created.booking.id, { url: meetingUrl, provider: "MANUAL" });
    expect(withLink.booking.meeting.url).toBe(meetingUrl);
    // Confirmación con token correcto expone el enlace privado.
    const authorized = await getBookingConfirmation(fixture.scope, created.booking.bookingNumber, { orderToken: created.checkout.accessToken });
    expect(authorized.booking.meetingUrl).toBe(meetingUrl);
    // Sin token o con otro token no se puede acceder.
    await expect(getBookingConfirmation(fixture.scope, created.booking.bookingNumber, { orderToken: "token-invalido" })).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" });
    await expect(getBookingConfirmation(fixture.scope, created.booking.bookingNumber, {})).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" });
    await expect(downloadBookingIcs(fixture.scope, created.booking.bookingNumber, {})).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" });
    const ics = await downloadBookingIcs(fixture.scope, created.booking.bookingNumber, { orderToken: created.checkout.accessToken });
    const unfoldedIcs = ics.ics.replace(/\r\n /g, "");
    expect(unfoldedIcs).toContain("BEGIN:VCALENDAR");
    expect(unfoldedIcs).toContain(`UID:booking-${created.booking.id}@unyx-commerce`);
    expect(unfoldedIcs).toContain(meetingUrl);
    expect(unfoldedIcs).toContain("X-WR-TIMEZONE:America/Guayaquil");
    // Otro comprador no puede consultar la reserva por cuenta.
    const otherCustomer = { id: "other-customer", email: "otro@demo.invalid", tenantId: fixture.scope.tenantId, siteId: fixture.scope.siteId, firstName: "Otro", lastName: "Comprador" };
    await expect(getCustomerBooking(fixture.scope, otherCustomer, created.booking.id)).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" });
    // El calendario público no expone resourceId ni datos privados.
    const availability = await getPublicAvailability(fixture.scope, fixture.slug, { from: "2027-01-25", to: "2027-01-26" });
    expect(JSON.stringify(availability)).not.toContain("resourceId");
    expect(JSON.stringify(availability)).not.toContain("privado@demo.invalid");
    // Aislamiento entre tenants: otro tenant no ve ni opera este servicio/reserva.
    const other = await createFixture();
    await expect(loadService(other.scope, fixture.serviceId)).rejects.toMatchObject({ code: "SERVICE_NOT_FOUND" });
    await expect(getAdminBooking(other.scope, created.booking.id)).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" });
    await expect(getPublicService(other.scope, fixture.slug)).rejects.toMatchObject({ code: "SERVICE_NOT_FOUND" });
  });

  it("procesa recordatorios una sola vez y el fallo de notificación no cancela la reserva", async () => {
    const fixture = await createFixture();
    await prisma.notificationTemplate.create({ data: { tenantId: fixture.scope.tenantId, siteId: fixture.scope.siteId, key: "BOOKING_REMINDER", name: "Recordatorio test", event: "BOOKING_REMINDER", status: "PUBLISHED", draftData: {} as never, publishedData: {} as never, draftVersion: 1, publishedVersion: 1, publishedAt: new Date() } });
    const created = await createConfirmed(fixture, "2027-01-26", 9);
    const due = new Date(Date.now() - 1000);
    await prisma.bookingReminder.updateMany({ where: { bookingId: created.booking.id, type: "REMINDER" }, data: { dueAt: due } });
    const queued1 = await processBookingReminders(50);
    const queued2 = await processBookingReminders(50);
    expect(queued1).toBeGreaterThanOrEqual(1);
    expect(queued2).toBe(0);
    const reminder = await prisma.bookingReminder.findFirstOrThrow({ where: { bookingId: created.booking.id, type: "REMINDER" } });
    expect(reminder.status).toBe("QUEUED");
    expect(reminder.notificationJobId).toBeTruthy();
    const current = await prisma.booking.findUniqueOrThrow({ where: { id: created.booking.id } });
    expect(current.status).toBe("CONFIRMED");
    // Reejecutar mantenimiento/outbox no duplica ni degrada la reserva (simula reinicio del worker).
    await processOutboxEvents(50);
    await processBookingMaintenance();
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: created.booking.id } })).status).toBe("CONFIRMED");
  });

  it("el motor puro y la disponibilidad pública coinciden en límites de día y zonas horarias", async () => {
    const fixture = await createFixture({ durationMinutes: 30, rules: [{ dayOfWeek: 1, startMinute: 22 * 60, endMinute: 24 * 60 }] });
    const service = await loadService(fixture.scope, fixture.serviceId);
    const slots = generateDaySlots({
      date: "2027-01-11", timeZone: "America/Guayaquil", durationMinutes: service.durationMinutes, bufferBeforeMinutes: 0, bufferAfterMinutes: 0,
      slotIntervalMinutes: 30, rules: [{ dayOfWeek: 1, startMinute: 22 * 60, endMinute: 24 * 60 }], exceptions: [], occupied: [],
      now: new Date("2026-12-30T00:00:00.000Z"), minNoticeMinutes: 0, maxHorizonDays: 400,
    });
    expect(slots.map((s) => s.localTime)).toEqual(["22:00", "22:30", "23:00", "23:30"]);
    expect(slots.at(-1)?.endsAt).toBe("2027-01-12T05:00:00.000Z");
    const availability = await getPublicAvailability(fixture.scope, fixture.slug, { from: "2027-01-11", to: "2027-01-11", timezone: "Europe/Madrid" });
    const day = availability.days[0]!;
    expect(day.displayTimezone).toBe("Europe/Madrid");
    expect(day.slots.length).toBe(4);
    expect(day.slots[0]?.displayTime).toBe("04:00");
    expect(day.slots[0]?.displayDate).toBe("2027-01-12");
    expect(day.slots[0]?.startsAt).toBe("2027-01-12T03:00:00.000Z");
  });
});

describe("Fase 8.1 - exclusión unificada entre Booking y BookingHold", () => {
  it("impide un hold sobre una reserva confirmada y bloquea inserciones directas cruzadas en PostgreSQL", async () => {
    const fixture = await createFixture();
    const date = "2027-02-01";
    const startsAt = slotIso(date, 9);
    const created = await createConfirmed(fixture, date, 9);
    expect(created.booking.status).toBe("CONFIRMED");
    // Ruta de servicio: la disponibilidad detecta la reserva confirmada.
    await expect(createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt })).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE" });
    // Ruta directa a BD: el trigger de BookingHold intenta ocupar el mismo rango y la restricción unificada lo rechaza.
    const startDate = new Date(startsAt);
    const endDate = new Date(startDate.getTime() + 60 * 60_000);
    await expect(prisma.bookingHold.create({
      data: {
        tenantId: fixture.scope.tenantId, siteId: fixture.scope.siteId, serviceId: fixture.serviceId, resourceId: fixture.resourceId,
        tokenHash: `direct-hold-${randomUUID()}`, status: "ACTIVE", startsAt: startDate, endsAt: endDate,
        occupancyStartAt: startDate, occupancyEndAt: endDate, durationMinutes: 60, modality: "VIRTUAL", timezone: "America/Guayaquil",
        priceCents: 5000, currency: "USD", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    })).rejects.toThrow();
    const occupancy = await prisma.bookingOccupancy.findMany({ where: { resourceId: fixture.resourceId } });
    expect(occupancy).toHaveLength(1);
    expect(occupancy[0]?.bookingId).toBe(created.booking.id);
    expect(occupancy[0]?.holdId).toBeNull();
  });

  it("impide que una reserva directa o un hold manual ocupen un rango ya bloqueado por otra entidad", async () => {
    const fixture = await createFixture();
    const date = "2027-02-02";
    const startsAt = slotIso(date, 10);
    const hold = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt });
    const startDate = new Date(startsAt);
    const endDate = new Date(startDate.getTime() + 60 * 60_000);
    await expect(prisma.booking.create({
      data: {
        tenantId: fixture.scope.tenantId, siteId: fixture.scope.siteId, bookingNumber: `DIRECT-${randomUUID().slice(0, 8)}`,
        serviceId: fixture.serviceId, productId: fixture.productId, resourceId: fixture.resourceId, origin: "ADMIN", status: "CONFIRMED",
        startsAt: startDate, endsAt: endDate, occupancyStartAt: startDate, occupancyEndAt: endDate, timezone: "America/Guayaquil", durationMinutes: 60, modality: "VIRTUAL",
        buyer: { firstName: "Directo", lastName: "Test", email: "directo@demo.invalid" } as never, buyerEmail: "directo@demo.invalid", buyerName: "Directo Test",
        productNameSnapshot: "Asesoría test", priceCents: 5000, currency: "USD", taxCents: 0, totalCents: 5000, confirmedAt: new Date(),
      },
    })).rejects.toThrow();
    // Liberar el hold elimina la ocupación unificada y permite reservar.
    await releaseBookingHold(fixture.scope, hold.holdToken);
    expect(await prisma.bookingOccupancy.count({ where: { holdId: hold.hold.id } })).toBe(0);
    const secondHold = await createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt });
    expect(secondHold.hold.id).not.toBe(hold.hold.id);
    await releaseBookingHold(fixture.scope, secondHold.holdToken);
  });

  it("concurrencia real entre reprogramación y nueva reserva sobre el mismo horario", async () => {
    const fixture = await createFixture();
    const date = "2027-02-03";
    const created = await createConfirmed(fixture, date, 9);
    const target = slotIso(date, 11);
    const results = await Promise.allSettled([
      rescheduleBooking(fixture.scope, { id: "admin-race", type: "ADMIN" }, created.booking.id, { startsAt: target }),
      createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt: target }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]!.reason?.code ?? rejected[0]!.reason?.message)).toMatch(/SLOT_UNAVAILABLE|RESCHEDULE_CONFLICT/);
    const targetRange = { start: new Date(target), end: new Date(new Date(target).getTime() + 60 * 60_000) };
    const occupancies = await prisma.bookingOccupancy.findMany({ where: { resourceId: fixture.resourceId } });
    const atTarget = occupancies.filter((row) => row.occupancyStartAt.getTime() < targetRange.end.getTime() && row.occupancyEndAt.getTime() > targetRange.start.getTime());
    expect(atTarget).toHaveLength(1);
    if (results[0].status === "fulfilled") {
      const row = await prisma.booking.findUniqueOrThrow({ where: { id: created.booking.id } });
      expect(row.startsAt.toISOString()).toBe(target);
      expect(row.status).toBe("RESCHEDULED");
    } else {
      const hold = (results[1] as PromiseFulfilledResult<Awaited<ReturnType<typeof createBookingHold>>>).value;
      await releaseBookingHold(fixture.scope, hold.holdToken);
    }
  });

  it("concurrencia real entre reserva administrativa y bloqueo público", async () => {
    const fixture = await createFixture();
    const date = "2027-02-04";
    const startsAt = slotIso(date, 14);
    const results = await Promise.allSettled([
      adminCreateBooking(fixture.scope, "admin-race", {
        serviceId: fixture.serviceId, startsAt, firstName: "Admin", lastName: "Race", email: "admin.race@demo.invalid", phone: "", country: "", idType: "", idNumber: "",
        answers: [{ questionId: fixture.questionId, value: "Carrera admin" }],
      }),
      createBookingHold(fixture.scope, { serviceId: fixture.serviceId, startsAt }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]!.reason?.code ?? rejected[0]!.reason?.message)).toMatch(/SLOT_UNAVAILABLE|BOOKING_CONFLICT/);
    const occupancies = await prisma.bookingOccupancy.findMany({ where: { resourceId: fixture.resourceId } });
    expect(occupancies).toHaveLength(1);
    if (results[1].status === "fulfilled") await releaseBookingHold(fixture.scope, (results[1] as PromiseFulfilledResult<Awaited<ReturnType<typeof createBookingHold>>>).value.holdToken);
  });

  it("concurrencia real entre expiración de hold y confirmación de pago sin duplicar ni solapar", async () => {
    const fixture = await createFixture();
    const date = "2027-02-05";
    const data = await holdAndCheckout(fixture, date, 9);
    const payment = await createPaymentForOrder(fixture.scope, data.order, { idempotencyKey: `pay-race-${randomUUID()}` });
    await prisma.booking.update({ where: { id: data.checkout.booking.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await Promise.allSettled([
      processBookingMaintenance(),
      (async () => {
        await simulateSandboxPayment(fixture.scope, data.order, payment.payment.id, "approved");
        await processOutboxEvents(50);
      })(),
    ]);
    await processOutboxEvents(50);
    const finalBooking = await prisma.booking.findUniqueOrThrow({ where: { id: data.checkout.booking.id } });
    expect(["CONFIRMED", "PENDING_RESOLUTION"]).toContain(finalBooking.status);
    const activeOccupancy = await prisma.bookingOccupancy.findMany({ where: { resourceId: fixture.resourceId, bookingId: finalBooking.id } });
    if (finalBooking.status === "CONFIRMED") expect(activeOccupancy).toHaveLength(1);
    else expect(activeOccupancy).toHaveLength(0);
    const confirmedCount = await prisma.booking.count({ where: { tenantId: fixture.scope.tenantId, siteId: fixture.scope.siteId, resourceId: fixture.resourceId, status: "CONFIRMED" } });
    expect(confirmedCount).toBeLessThanOrEqual(1);
    const histories = await prisma.bookingStatusHistory.findMany({ where: { bookingId: finalBooking.id, toStatus: { in: ["CONFIRMED", "PENDING_RESOLUTION"] } } });
    expect(histories.length).toBe(1);
  });
});
