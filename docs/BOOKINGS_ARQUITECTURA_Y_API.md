# Reservas — Arquitectura y API (Fase 8)

**Versión:** 1.0 · 2026-12-30  
**Alcance:** motor de reservas genérico para servicios con fecha y horario, reutilizable por asesores, consultores, profesionales, agencias y empresas de servicios. No es una solución exclusiva de Pao Barzallo.

## 1. Visión general

```mermaid
flowchart LR
  Buyer[Comprador / Storefront] --> Hold[BookingHold 15 min configurable]
  Hold --> Checkout[Checkout de reserva]
  Checkout --> Order[Pedido + OrderItem BOOKABLE_SERVICE]
  Order --> Booking[Reserva PENDING_PAYMENT]
  Order --> Pay[Motor de pagos existente]
  Pay -->|PAYMENT_CONFIRMED verificado| Confirm[Confirmación de reserva]
  Confirm --> Notify[Outbox + plantillas + worker]
  Admin[Administración] --> Calendar[Calendario / Servicios / Disponibilidad]
  Admin --> Create[Creación administrativa]
  Admin --> Resched[Reprogramación / Cancelación / Resolución]
  Calendar --> Engine[Motor de disponibilidad + zonas horarias]
  Hold --> Engine
  Resched --> Engine
  Engine --> PG[(PostgreSQL: exclusion constraints por recurso)]
```

Principios:

- La fuente de verdad comercial es **Productos** (`Product` tipo `BOOKABLE_SERVICE`). La configuración de reservas no duplica nombre, descripción ni precio.
- Toda fecha se almacena en **UTC** en PostgreSQL y se conserva la zona horaria IANA aplicable (`America/Guayaquil` inicial para Pao).
- La disponibilidad pública es **informativa**. Solo el backend crea un `BookingHold` y la reserva se confirma después de verificar el pago.
- La concurrencia y los solapamientos se previenen en **PostgreSQL** con `EXCLUDE USING gist` sobre rangos de ocupación efectiva, no solo con consultas previas.
- La reserva tiene **estado operativo independiente** del estado financiero del pedido.

## 2. Modelo de datos (Prisma)

| Modelo | Propósito | Puntos clave |
|---|---|---|
| `BookingService` | Configuración operativa del servicio | 1:1 con `Product`; duración, buffers, modalidad, capacidad (1 en esta fase), horario, anticipación, horizonte, rejilla, políticas, confirmación, recordatorios, preguntas, `active`, `isTestData` |
| `BookingResource` | Profesional, sala, espacio, equipo u otro recurso reservable | `type`, `timezone`, `capacity`, `active`, `isTestData`, horario opcional |
| `BookingResourceAssignment` | Relación N:M servicio–recurso | Un profesional puede atender varios servicios; varios servicios Pao comparten a Paola |
| `AvailabilitySchedule` | Horario con zona horaria IANA | `rules`, `exceptions`, `active`, `isTestData` |
| `AvailabilityRule` | Intervalo semanal local | `dayOfWeek` 0=domingo…6=sábado; `startMinute`/`endMinute` 0…1440; varios intervalos por día generan pausas |
| `AvailabilityException` | Excepción por fecha/rango | `UNAVAILABLE`, `VACATION`, `BLOCKED`, `CUSTOM_HOURS`; alcance por horario, recurso y/o servicio; minutos opcionales |
| `BookingQuestion` | Preguntas adicionales por servicio | `SHORT_TEXT`, `LONG_TEXT`, `SINGLE_SELECT`, `MULTI_SELECT`, `CHECKBOX`; obligatoria/opcional; opciones/longitud |
| `BookingHold` | Bloqueo temporal | Recurso, servicio, inicio/fin, ocupación efectiva, sesión/cliente, expiración, estado, pedido relacionado, hash de token |
| `Booking` | Reserva | Número `RES-YYYY-NNNNNN`, snapshot comercial/financiero, fechas UTC, zona horaria, duración, modalidad, origen, comprador, pedido, hold, enlace de reunión, notas, incidencias, reembolso pendiente |
| `BookingStatusHistory` | Historial de estados | Estado anterior/nuevo, nota, actor, tipo (`ADMIN`/`CUSTOMER`/`SYSTEM`), metadata |
| `BookingEvent` | Auditoría técnica | Eventos de creación, pago, reprogramación, cancelación, enlace, resolución, etc. |
| `BookingAnswer` | Respuestas del formulario | Snapshot de etiqueta/tipo + valor JSON |
| `BookingReminder` | Recordatorios y seguimiento | Tipo `REMINDER`/`FOLLOW_UP`, vencimiento, estado, dedupe key, job de notificación |

Restricciones de integridad relevantes:

- `Booking.orderId` único (una reserva por pedido en esta fase).
- `Booking.siteId + bookingNumber` único.
- `Booking.siteId + idempotencyKey` único.
- `BookingHold.tokenHash` único.
- Aislamiento por `tenantId` y `siteId` en todas las entidades y consultas.
- `Product` con `onDelete: Restrict` desde `BookingService` para no perder trazabilidad.

## 3. Estados y transiciones

Estados operativos (`BookingStatus`):

- `PENDING_PAYMENT`: reserva creada con pedido; ocupa el horario hasta `holdExpiresAt`.
- `CONFIRMED`: pago capturado/verificado y disponibilidad definitiva asignada.
- `RESCHEDULED`: reserva confirmada con nueva fecha/hora; conserva historial y snapshot financiero original.
- `COMPLETED`: servicio atendido; actualiza cumplimiento del pedido (`DELIVERED` / `COMPLETED`).
- `CANCELLED`: cancelada; libera ocupación. Si estaba pagada, marca `refundRequired=true` para revisión administrativa (no ejecuta reembolso).
- `EXPIRED`: bloqueo temporal vencido sin pago confirmado; libera ocupación.
- `NO_SHOW`: comprador no asistió; no libera pago ni ejecuta reembolso.
- `PENDING_RESOLUTION`: pago tardío, pago sobre reserva expirada/cancelada, conflicto de recurso o aprobación manual requerida. Requiere acción administrativa.

Transiciones válidas principales:

| Desde | Hacia | Condición |
|---|---|---|
| `PENDING_PAYMENT` | `CONFIRMED` | `PAYMENT_CONFIRMED` verificado, dentro de vigencia del bloqueo, sin incidencia bloqueante |
| `PENDING_PAYMENT` | `EXPIRED` | Worker detecta `holdExpiresAt <= now` |
| `PENDING_PAYMENT` | `CANCELLED` | Cancelación administrativa o del comprador según política |
| `PENDING_PAYMENT` | `PENDING_RESOLUTION` | Pago tardío o aprobación manual requerida |
| `CONFIRMED` / `RESCHEDULED` | `RESCHEDULED` | Reprogramación segura y autorizada |
| `CONFIRMED` / `RESCHEDULED` | `COMPLETED` | Servicio iniciado y marcado como atendido |
| `CONFIRMED` / `RESCHEDULED` | `NO_SHOW` | Servicio iniciado y marcado como inasistencia |
| `CONFIRMED` / `RESCHEDULED` | `CANCELLED` | Cancelación según política; `refundRequired` si hubo pago |
| `PENDING_RESOLUTION` | `CONFIRMED` | Resolución admin con horario libre y verificación de exclusión |
| `PENDING_RESOLUTION` | `CANCELLED` | Resolución admin; `refundRequired` si hubo pago |

Estados terminales: `COMPLETED`, `CANCELLED`, `EXPIRED`, `NO_SHOW` (no admiten nuevas transiciones salvo las acciones de resolución descritas).

El pago confirmado **no** marca automáticamente la reserva como completada. El cumplimiento del pedido de reserva permanece `PENDING` hasta que el servicio se marca como atendido/completado; los pedidos digitales conservan su flujo propio.

## 4. API administrativa

Base: `/api/v1/admin/bookings` (requiere JWT + permiso CMS; `siteId`/`tenantId` según scope).

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/services` | Lista servicios con datos comerciales de Productos y diagnóstico de completitud |
| POST | `/services` | Crea configuración de servicio para un `Product` `BOOKABLE_SERVICE` |
| GET | `/services/:id` | Detalle |
| PUT | `/services/:id` | Actualiza configuración, recursos y preguntas (las preguntas con respuestas se desactivan, no se borran) |
| DELETE | `/services/:id` | Elimina solo si no tiene reservas/holds |
| GET/POST/PUT/DELETE | `/resources` `/resources/:id` | CRUD de profesionales/recursos |
| GET/POST/PUT/DELETE | `/schedules` `/schedules/:id` | CRUD de horarios con reglas por día |
| GET/POST/PUT/DELETE | `/exceptions` `/exceptions/:id` | Excepciones (no disponible, vacaciones, bloqueos, horario personalizado) |
| GET | `/availability/:serviceId?from&to&timezone` | Disponibilidad administrativa con `resourceId` |
| GET | `/calendar?from&to&...` | Reservas, holds activos, excepciones, servicios y recursos del rango |
| GET | `/` | Listado paginado con filtros (`serviceId`, `resourceId`, `status`, `modality`, `from`, `to`, `search`) e indicadores |
| POST | `/` | Creación administrativa: mismas reglas de disponibilidad y concurrencia; genera pedido pendiente si hay precio |
| GET | `/:id` | Detalle amplio (cliente, contacto, servicio, recurso, pedido, pagos, conciliaciones, respuestas, historial, recordatorios, acciones) |
| GET | `/:id/history` | Historial de estados y eventos |
| POST | `/:id/reschedule` | Reprogramación transaccional; no libera el horario original si falla |
| POST | `/:id/cancel` | Cancelación; conserva historial y marca reembolso pendiente si aplica |
| POST | `/:id/complete` | Marca servicio atendido; actualiza pedido a `COMPLETED` / `DELIVERED` |
| POST | `/:id/no-show` | Marca inasistencia |
| PUT | `/:id/notes` | Notas administrativas auditadas |
| POST | `/:id/meeting-link` | Registra enlace HTTPS manual autorizado (no se generan enlaces ficticios) |
| POST | `/:id/resolve` | Resuelve `PENDING_RESOLUTION`: `CONFIRM` si el horario está libre o `CANCEL` |

## 5. API Storefront

Base: `/api/v1/storefront/sites/:siteKey/bookings` (rate limiting; sin exponer nombres de otros compradores ni detalles privados del calendario).

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/services` | Servicios publicables con precio/duración/modalidad desde Productos y estado `bookable` |
| GET | `/services/:slug` | Detalle público con preguntas y políticas |
| GET | `/services/:slug/availability?from&to&timezone&days` | Días y horarios disponibles; `timezone` permite consultar en otra zona sin cambiar la hora real |
| POST | `/holds` | Crea bloqueo temporal con `serviceId`/`serviceSlug` + `startsAt` UTC; devuelve `holdToken` y `expiresAt` |
| GET | `/holds/current` | Consulta hold por header `x-hold-token` |
| POST | `/holds/release` | Libera hold activo |
| POST | `/checkout` | Valida hold vigente, respuestas, importe/moneda esperados; crea pedido + reserva `PENDING_PAYMENT`; idempotente por `idempotencyKey` |
| GET | `/confirmation/:identifier` | Consulta por `bookingNumber` o `orderNumber` (`ORD-...`) con token de pedido/reserva o sesión de cliente |
| GET | `/mine` | Próximas e historial del comprador autenticado |
| GET | `/mine/:id` | Detalle autorizado |
| POST | `/mine/:id/reschedule` | Reprogramación del comprador según política configurada |
| POST | `/mine/:id/cancel` | Cancelación del comprador según política configurada |
| GET | `/:bookingNumber/calendar.ics` | Invitación `.ics` autorizada; `METHOD:CANCEL` para canceladas |

Headers de autorización de invitado: `x-order-token` (token del pedido), `x-booking-token` (token de reserva), `x-hold-token` (hold). Portal autenticado: `Authorization: Bearer <jwt aud=customer>`.

## 6. Integración con comercio y pagos

- `evaluateProductOffer` se extendió con `bookingReady`/`bookingReason`; los productos `BOOKABLE_SERVICE` solo son contratables si el servicio está completo.
- El checkout de reserva reutiliza el motor comercial (`Order`, `OrderItem`, snapshot, secuencia, impuestos, idempotencia, tokens) y el motor de pagos existente. No existe un motor financiero paralelo.
- `OrderItem.metadata` guarda el snapshot de la línea: servicio, producto, recurso, fecha/hora UTC, zona horaria, duración, modalidad, precio, moneda, políticas y configuración de recordatorios. Las reprogramaciones agregan `rescheduleHistory` sin alterar importes ni estado financiero.
- En esta fase se usa un **checkout de reserva independiente** y una asesoría por operación; no se habilitan carritos mixtos de asesorías y productos digitales.
- La creación administrativa con precio genera `Order` `PENDING_PAYMENT` y `Booking` `PENDING_PAYMENT`; el administrador no puede marcar el pago como exitoso manualmente. Solo un servicio de importe cero se confirma sin pago (política explícita de importe cero).

## 7. Seguridad, privacidad y límites

- Permisos CMS (`cms:read`/`cms:publish`) reutilizados en el panel; aislamiento por tenant/site en cada consulta y mutación.
- Rate limits específicos: holds 45/min, checkout 30/min, acciones de cuenta 20/min, lectura general 120/min.
- El calendario público no incluye `resourceId`, comprador, notas ni enlaces. Los enlaces de reunión solo se devuelven a comprador autorizado (token/sesión) o administración.
- Los tokens se almacenan como hash SHA-256; nunca en texto plano.
- Limitaciones declaradas de la fase:
  - Capacidad 1 por recurso/servicio; recursos con capacidad >1 se reportan como no soportados.
  - Un solo recurso por reserva y una asesoría por pedido.
  - Sin registro/documentos migratorios ni archivos sensibles de solicitantes.
  - Sin integración real con Google Meet/Teams/Zoom (solo enlace manual autorizado).
  - Sin sincronización bidireccional de calendarios externos; solo exportación `.ics` (se deja arquitectura preparada).
  - Pasarela real (Fase 7C) pendiente hasta contar con documentación/credenciales oficiales; se valida con Sandbox y Mailpit.
  - Sin reembolsos automáticos; las reservas pagadas canceladas quedan marcadas para revisión.
