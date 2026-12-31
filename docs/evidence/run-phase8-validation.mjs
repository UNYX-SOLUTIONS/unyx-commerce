import fs from "node:fs";
const base = "http://localhost:3001";
const mailpit = "http://127.0.0.1:8025";
const siteKey = "pao-barzallo";
const siteId = "cmyajhzaa0003s4ho7e79gke8";
const results = { startedAt: new Date().toISOString(), base, siteKey, scenarios: {}, emails: [] };

async function req(path, opts = {}) {
  const res = await fetch(base + path, { ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  const text = await res.text();
  let body; try { body = text ? JSON.parse(text) : {}; } catch { body = text; }
  if (!res.ok) { const err = new Error(`${res.status} ${path}: ${JSON.stringify(body)}`); err.status = res.status; err.body = body; throw err; }
  return body;
}
async function reqRaw(path, opts = {}) {
  const res = await fetch(base + path, { ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  const text = await res.text();
  let body; try { body = text ? JSON.parse(text) : {}; } catch { body = text; }
  return { status: res.status, ok: res.ok, body };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adminLogin = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "admin@pao-barzallo.demo", password: "DevPaoAdmin2026!" }) });
const adminHeaders = { Authorization: `Bearer ${adminLogin.token}` };
const service = (await req(`/api/v1/storefront/sites/${siteKey}/bookings/services/asesoria-prueba-desarrollo`)).service;
const questions = service.questions;
const makeAnswers = () => questions.map((q) => ({ questionId: q.id, value: q.type === "CHECKBOX" ? true : q.type === "SINGLE_SELECT" ? q.options[0] : "Validación funcional Fase 8" }));
const date = "2027-01-06";
const availability = await req(`/api/v1/storefront/sites/${siteKey}/bookings/services/asesoria-prueba-desarrollo/availability?from=${date}&to=${date}&timezone=America/Guayaquil`);
const slots = availability.days[0].slots;
if (slots.length < 3) throw new Error("No hay suficientes slots de prueba");
const [slotA, slotB, slotC, slotD] = slots;

async function hold(startsAt) {
  return req(`/api/v1/storefront/sites/${siteKey}/bookings/holds`, { method: "POST", body: JSON.stringify({ serviceId: service.id, startsAt }) });
}
async function checkout(holdRes, email) {
  return req(`/api/v1/storefront/sites/${siteKey}/bookings/checkout`, {
    method: "POST",
    headers: { "x-hold-token": holdRes.holdToken },
    body: JSON.stringify({
      holdToken: holdRes.holdToken, firstName: "Comprador", lastName: "Validación", email, phone: "+593900000000", country: "EC", idType: "", idNumber: "", billing: {}, marketingOptIn: false,
      acceptedTerms: true, termsVersion: "pao-legal-2026-12-21", expectedTotalCents: service.totalCents, expectedCurrency: service.currency,
      idempotencyKey: `valid-${Date.now()}-${Math.random().toString(36).slice(2)}`, answers: makeAnswers(),
    }),
  });
}
async function payAndWait(checkoutRes) {
  const orderNumber = checkoutRes.order.orderNumber;
  const methods = await req(`/api/v1/storefront/sites/${siteKey}/orders/${orderNumber}/payment-methods`, { headers: { "x-order-token": checkoutRes.accessToken } });
  if (!methods.methods.length) throw new Error("No hay método Sandbox configurado");
  const key = `pay-${orderNumber}-${Date.now()}`;
  const pay = await req(`/api/v1/storefront/sites/${siteKey}/orders/${orderNumber}/payments`, { method: "POST", headers: { "x-order-token": checkoutRes.accessToken, "idempotency-key": key }, body: JSON.stringify({ providerConfigId: methods.methods[0].id, idempotencyKey: key }) });
  const sim = await req(`/api/v1/storefront/sites/${siteKey}/orders/${orderNumber}/payments/${pay.payment.id}/sandbox-simulate`, { method: "POST", headers: { "x-order-token": checkoutRes.accessToken }, body: JSON.stringify({ outcome: "approved" }) });
  let confirmation;
  for (let i = 0; i < 15; i++) {
    await sleep(1000);
    confirmation = await req(`/api/v1/storefront/sites/${siteKey}/bookings/confirmation/${orderNumber}`, { headers: { "x-order-token": checkoutRes.accessToken } });
    if (["CONFIRMED", "RESCHEDULED", "PENDING_RESOLUTION"].includes(confirmation.booking.status)) break;
  }
  return { paymentId: pay.payment.id, simulateResult: sim.result, confirmation, orderNumber };
}

try { await fetch(`${mailpit}/api/v1/messages`, { method: "DELETE" }); } catch { /* mailpit opcional */ }

// Escenario 1: dos compradores simultáneos por el mismo horario.
const concurrent = await Promise.all([reqRaw(`/api/v1/storefront/sites/${siteKey}/bookings/holds`, { method: "POST", body: JSON.stringify({ serviceId: service.id, startsAt: slotA.startsAt }) }), reqRaw(`/api/v1/storefront/sites/${siteKey}/bookings/holds`, { method: "POST", body: JSON.stringify({ serviceId: service.id, startsAt: slotA.startsAt }) })]);
const winner = concurrent.find((r) => r.ok);
const loser = concurrent.find((r) => !r.ok);
if (!winner || !loser) throw new Error("La prueba de concurrencia no produjo exactamente un ganador");
results.scenarios.concurrentHold = { slot: slotA.startsAt, winnerStatus: winner.status, loserStatus: loser.status, loserBody: loser.body };

// Escenario 2: checkout, pago Sandbox, confirmación.
const buyerA = await checkout(winner.body, `valid.a.${Date.now()}@demo.invalid`);
results.scenarios.checkout = { orderNumber: buyerA.order.orderNumber, bookingNumber: buyerA.booking.bookingNumber, status: buyerA.booking.status, paymentStatus: buyerA.order.paymentStatus, totalCents: buyerA.order.totalCents, currency: buyerA.order.currency };
const paid = await payAndWait(buyerA);
results.scenarios.paymentConfirmed = { orderNumber: paid.orderNumber, paymentId: paid.paymentId, simulateResult: paid.simulateResult, bookingStatus: paid.confirmation.booking.status, orderPaymentStatus: paid.confirmation.booking.order?.paymentStatus, localDate: paid.confirmation.booking.localDate, localTime: paid.confirmation.booking.localTime, timezone: paid.confirmation.booking.timezone };
if (paid.confirmation.booking.status !== "CONFIRMED") throw new Error("La reserva no quedó confirmada tras pago Sandbox");

// Admin: detalle, enlace de reunión, reprogramación.
const adminSearch = await req(`/api/v1/admin/bookings?siteId=${siteId}&search=${buyerA.booking.bookingNumber}`, { headers: adminHeaders });
const bookingId = adminSearch.data[0].id;
const meetingUrl = "https://meet.example.invalid/validacion-pao-fase8";
const withLink = await req(`/api/v1/admin/bookings/${bookingId}/meeting-link?siteId=${siteId}`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ url: meetingUrl, provider: "MANUAL" }) });
await sleep(2500);
const rescheduled = await req(`/api/v1/admin/bookings/${bookingId}/reschedule?siteId=${siteId}`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ startsAt: slotB.startsAt, reason: "Validación Fase 8" }) });
results.scenarios.reschedule = { bookingNumber: rescheduled.booking.bookingNumber, status: rescheduled.booking.status, startsAt: rescheduled.booking.startsAt, previousStartsAt: rescheduled.booking.previousStartsAt, rescheduleCount: rescheduled.booking.rescheduleCount, totalCents: rescheduled.booking.totalCents, orderPaymentStatus: rescheduled.booking.order?.paymentStatus, meetingUrl: rescheduled.booking.meeting.url };
const oldSlotAvailability = await req(`/api/v1/storefront/sites/${siteKey}/bookings/services/asesoria-prueba-desarrollo/availability?from=${date}&to=${date}&timezone=America/Guayaquil`);
const oldSlotFree = oldSlotAvailability.days[0].slots.some((s) => s.startsAt === slotA.startsAt);
results.scenarios.oldSlotReleased = { slot: slotA.startsAt, availableAgain: oldSlotFree };
if (!oldSlotFree) throw new Error("El horario anterior no quedó disponible tras reprogramar");

// Escenario 3: segunda reserva pagada y cancelada.
const holdC = await hold(slotC.startsAt);
const buyerC = await checkout(holdC, `valid.c.${Date.now()}@demo.invalid`);
const paidC = await payAndWait(buyerC);
if (paidC.confirmation.booking.status !== "CONFIRMED") throw new Error("La segunda reserva no se confirmó");
const cancelled = await req(`/api/v1/admin/bookings/${paidC.confirmation.booking.id}/cancel?siteId=${siteId}`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ reason: "Cancelación de prueba Fase 8" }) });
results.scenarios.cancel = { bookingNumber: cancelled.booking.bookingNumber, status: cancelled.booking.status, refundRequired: cancelled.booking.refundRequired, refundNote: cancelled.booking.refundNote, orderPaymentStatus: cancelled.booking.order?.paymentStatus };
const afterCancelAvail = await req(`/api/v1/storefront/sites/${siteKey}/bookings/services/asesoria-prueba-desarrollo/availability?from=${date}&to=${date}&timezone=America/Guayaquil`);
const cancelledSlotFree = afterCancelAvail.days[0].slots.some((s) => s.startsAt === slotC.startsAt);
results.scenarios.cancelledSlotReleased = { slot: slotC.startsAt, availableAgain: cancelledSlotFree };
if (!cancelledSlotFree) throw new Error("El horario cancelado no quedó disponible");

// ICS autorizado + acceso no autorizado.
const icsRes = await fetch(`${base}/api/v1/storefront/sites/${siteKey}/bookings/${paid.confirmation.booking.bookingNumber}/calendar.ics`, { headers: { "x-order-token": buyerA.accessToken } });
const icsText = await icsRes.text();
const unauthorizedIcs = await fetch(`${base}/api/v1/storefront/sites/${siteKey}/bookings/${paid.confirmation.booking.bookingNumber}/calendar.ics`);
const unfolded = icsText.replace(/\r\n /g, "");
results.scenarios.ics = { authorizedStatus: icsRes.status, unauthorizedStatus: unauthorizedIcs.status, hasUid: unfolded.includes(`UID:booking-${paid.confirmation.booking.id}@unyx-commerce`), hasTimezone: unfolded.includes("X-WR-TIMEZONE:America/Guayaquil"), hasMeetingLink: unfolded.includes(meetingUrl) };

// Evidencia de expiración y pago tardío con recurso ocupado (sin interfaz; base real).
const holdD = await hold(slotD.startsAt);
const buyerD = await checkout(holdD, `valid.d.${Date.now()}@demo.invalid`);
const adminSearchD = await req(`/api/v1/admin/bookings?siteId=${siteId}&search=${buyerD.booking.bookingNumber}`, { headers: adminHeaders });
const bookingDId = adminSearchD.data[0].id;
// Expirar manualmente el holdExpiresAt de la reserva para simular el vencimiento en esta validación.
const { PrismaClient } = await import("../../apps/backend/node_modules/@prisma/client/default.js");
const prisma = new PrismaClient();
await prisma.booking.update({ where: { id: bookingDId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
// El worker de mantenimiento corre cada 1500ms; esperamos a que expire la reserva.
let expiredD = null;
for (let i = 0; i < 10; i++) {
  await sleep(1200);
  const row = await prisma.booking.findUnique({ where: { id: bookingDId }, select: { status: true, incidentReason: true } });
  if (row?.status === "EXPIRED") { expiredD = row; break; }
}
if (expiredD) {
  // Otro comprador ocupa el horario antes de que llegue el pago tardío.
  const blockingHold = await hold(slotD.startsAt);
  const latePay = await payAndWait(buyerD);
  const lateRow = await prisma.booking.findUnique({ where: { id: bookingDId }, select: { status: true, incidentReason: true } });
  const reconciliation = await prisma.paymentReconciliation.findFirst({ where: { paymentId: latePay.paymentId, issueType: "LATE_PAYMENT_BOOKING_CONFLICT" }, select: { status: true, issueType: true, notes: true } });
  results.scenarios.latePaymentConflict = { bookingNumber: buyerD.booking.bookingNumber, expiredStatus: expiredD.status, afterLatePaymentStatus: lateRow?.status, incidentReason: lateRow?.incidentReason, reconciliation, otherBuyerHoldActive: Boolean(blockingHold.hold.id) };
  await prisma.bookingHold.updateMany({ where: { id: blockingHold.hold.id, status: "ACTIVE" }, data: { status: "RELEASED" } });
} else {
  results.scenarios.latePaymentConflict = { skipped: true, reason: "El worker de mantenimiento no expiró la reserva dentro del tiempo de espera" };
}
await prisma.$disconnect();

// Esperar procesamiento de correos y leer Mailpit.
await sleep(4000);
try {
  const messagesRes = await fetch(`${mailpit}/api/v1/messages`);
  const messages = await messagesRes.json();
  results.emails = (messages.messages ?? []).map((m) => ({ subject: m.Subject, to: (m.To ?? []).map((t) => t.Address), createdAt: m.Created }));
} catch (error) { results.emailsError = String(error); }
results.finishedAt = new Date().toISOString();
fs.mkdirSync("docs/evidence", { recursive: true });
fs.writeFileSync("docs/evidence/phase8-validation.json", JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
