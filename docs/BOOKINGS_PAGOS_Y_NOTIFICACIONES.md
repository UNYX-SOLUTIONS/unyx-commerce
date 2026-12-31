# Reservas — Pagos, notificaciones, reuniones e ICS

## 1. Reutilización del motor financiero

Las reservas no tienen un motor financiero paralelo:

- `checkoutBooking` y la creación administrativa crean un `Order` + `OrderItem` (`BOOKABLE_SERVICE`) con snapshot histórico y luego una `Booking` asociada.
- El pago se crea con el motor existente (`createPaymentForOrder`) y el adaptador Sandbox (`sandbox_local`). El webhook firmado (`PAYMENT_CONFIRMED`) es el único que dispara la confirmación.
- El navegador nunca confirma una reserva. No existe endpoint administrativo para marcar pagos como exitosos.

## 2. Verificación al confirmar (`confirmBookingFromPaidOrder`)

Antes de pasar una reserva a `CONFIRMED` se verifica:

1. Pedido correcto del tenant/sitio y existencia de reserva asociada.
2. Pago encontrado, `payment.status = PAID` y `order.paymentStatus = PAID`.
3. Importe capturado igual al total del pedido y moneda coincidente.
4. Entorno permitido (`SANDBOX` con flag habilitado; correspondencia con configuración del proveedor).
5. Sin incidencia financiera bloqueante (`PaymentReconciliation` en `INCIDENT`).
6. Relación con el bloqueo temporal: si la reserva sigue `PENDING_PAYMENT` y `holdExpiresAt > now`, y no requiere aprobación manual, se confirma.
7. Disponibilidad definitiva: la reserva ya ocupa el rango desde su creación; la restricción PostgreSQL garantiza que no exista otra reserva compatible en el mismo recurso/rango.

Se registra `BookingStatusHistory`, `BookingEvent`, recordatorios, actualización del pedido y outbox `BOOKING_CONFIRMED`. La operación es idempotente: un pago/evento duplicado no genera una segunda reserva ni doble historial de confirmación.

Si el servicio tiene `requiresManualApproval=true` o `autoConfirmOnPayment=false`, tras el pago la reserva pasa a `PENDING_RESOLUTION` para aprobación administrativa (no se confirma automáticamente).

## 3. Pagos tardíos y conflictos

Si el pago llega cuando la reserva está `EXPIRED`, `CANCELLED`, `PENDING_PAYMENT` vencida o requiere aprobación:

- La reserva pasa a `PENDING_RESOLUTION` (nunca se confirma silenciosamente).
- Se verifica si el recurso está ocupado por otra reserva o hold activo:
  - `LATE_PAYMENT_BOOKING_CONFLICT` si está ocupado.
  - `LATE_PAYMENT_BOOKING_EXPIRED_HOLD` si el recurso está libre pero el bloqueo había expirado.
- Se crea `PaymentReconciliation` en estado `INCIDENT` (sin duplicar en reintentos) y evento de pedido.
- No se reasigna fecha ni se crea una segunda reserva confirmada para el mismo horario.
- La administración resuelve con `POST /admin/bookings/:id/resolve`:
  - `CONFIRM`: solo si el horario sigue libre; la restricción de exclusión vuelve a validar al actualizar el estado. Marca la conciliación como `RESOLVED`.
  - `CANCEL`: cancela la reserva; si estaba pagada queda `refundRequired=true`.

## 4. Cancelación y reembolsos

- Reserva sin pago (`PENDING_PAYMENT`): cancelar cambia pedido a `CANCELLED`, libera horario y conserva historial.
- Reserva pagada: `Booking.status = CANCELLED`, `refundRequired=true`, `refundNote` explica que requiere revisión administrativa; el `Order` conserva `paymentStatus=PAID` y se registra evento `BOOKING_CANCELLED_REFUND_REVIEW`.
- Reserva expirada: no hay acción financiera automática.
- Cancelación administrativa y cancelación del comprador quedan diferenciadas por `changedByType` y `cancelledById`.
- **No hay reembolsos automáticos** hasta contar con un procedimiento financiero real autorizado.

## 5. Notificaciones, plantillas y recordatorios

Eventos y plantillas predeterminadas (seed idempotente):

| Evento / plantilla | Cuándo se encola |
|---|---|
| `BOOKING_RECEIVED` | Al crear reserva (outbox idempotente) |
| `PAYMENT_CONFIRMED` | Pago verificado en pedido de reserva |
| `BOOKING_CONFIRMED` | Reserva confirmada tras pago o resolución admin |
| `BOOKING_RESCHEDULED` | Reprogramación exitosa (dedupe por número de cambio) |
| `BOOKING_CANCELLED` | Cancelación |
| `BOOKING_REMINDER` | Recordatorio previo según `reminderOffsetsMinutes` |
| `BOOKING_MEETING_LINK` | Enlace manual autorizado registrado |
| `BOOKING_FOLLOW_UP` | Seguimiento posterior a la asesoría |

Variables autorizadas añadidas: `BOOKING_NUMBER`, `BOOKING_DATE`, `BOOKING_TIME`, `BOOKING_TIMEZONE`, `BOOKING_DURATION`, `BOOKING_MODALITY`, `BOOKING_SERVICE`, `BOOKING_STATUS`, `BOOKING_URL`, `MEETING_URL`, `BOOKING_INSTRUCTIONS`. Todas se validan/escapan con el sistema de plantillas existente.

Recordatorios:

- `BookingReminder` registra cada aviso con `dedupeKey` único, estado y job asociado.
- Horarios iniciales de prueba: **1440 y 60 minutos antes** (configurables; no son política definitiva) y seguimiento posterior de prueba (1440 min tras finalizar).
- El worker encola cada recordatorio una sola vez (`processBookingReminders`), actualiza el estado cuando el job se envía y **cancela/reprograma** recordatorios pendientes al reprogramar o cancelar.
- Un fallo de correo/notificación no cancela ni elimina la reserva; los jobs reintentan con el mecanismo existente.
- Al reiniciar el worker, el mantenimiento/outbox es idempotente (sin duplicar reservas ni recordatorios).

## 6. Reuniones virtuales

- Arquitectura `bookings.meeting.ts` con registro de proveedores: `MANUAL` implementado; `GOOGLE_MEET`, `MICROSOFT_TEAMS`, `ZOOM` declarados como no implementados (`requiresOfficialCredentials=true`) y rechazados si se intentan usar.
- Solo se permite configurar manualmente un enlace HTTPS público autorizado en una reserva `CONFIRMED`/`RESCHEDULED` virtual/híbrida. No se generan enlaces ficticios ni se reutiliza un enlace privado entre clientes.
- El enlace se devuelve únicamente al comprador autorizado (token de pedido/reserva o sesión de cliente) y a administración; el calendario público nunca lo expone. Las pruebas verifican accesos no autorizados (`404`).
- Proveedores externos quedan pendientes hasta documentación oficial y credenciales.

## 7. Invitaciones `.ics`

- Generación propia (`buildBookingIcs`) para reservas confirmadas/reprogramadas/completadas/canceladas.
- Incluye UID estable `booking-<id>@unyx-commerce`, título, fecha/hora, duración vía DTEND, `X-WR-TIMEZONE`, descripción con fecha/hora local y zona, modalidad, instrucciones y enlace autorizado si existe.
- Reprogramaciones incrementan `SEQUENCE`; cancelaciones emiten `METHOD:CANCEL`/`STATUS:CANCELLED` con el mismo UID.
- **No hay sincronización bidireccional** con calendarios externos; solo exportación ICS. La arquitectura deja espacio para importar eventos ocupados en una fase posterior.
- La descarga requiere autorización; sin token/sesión responde `404`.

## 8. Sandbox y Mailpit

- `POST /api/v1/storefront/sites/:siteKey/orders/:orderNumber/payments/:paymentId/sandbox-simulate` (header `x-order-token`) es un **simulador local de webhook Sandbox**. Construye un evento firmado con el secreto cifrado del Sandbox local y lo procesa por el mismo pipeline de webhook; solo aplica a `sandbox_local` en entorno `SANDBOX`. No marca pagos manualmente ni omite la verificación de pago.
- En la validación local se capturaron con Mailpit los correos de reserva recibida, pago confirmado, reserva confirmada, enlace de reunión, reprogramación y cancelación (`docs/evidence/phase8-validation.json`).
- La Fase 7C (pasarela real) permanece pendiente hasta disponer de documentación y credenciales oficiales.
