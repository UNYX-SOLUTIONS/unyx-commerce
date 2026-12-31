# Validación funcional de reservas — Pao Barzallo (Fase 8)

**Fecha:** 2026-12-30  
**Entorno:** host Windows con backend `http://localhost:3001`, frontend admin `http://localhost:5173`, Pao `http://localhost:5174`, PostgreSQL real local (puerto 5434, clúster embebido UTF-8), Mailpit local (`127.0.0.1:1025` / UI `http://127.0.0.1:8025`).  
**Nota de entorno:** Docker Desktop no está instalado/disponible en esta máquina, por lo que la validación se ejecutó contra un PostgreSQL 16 real local y Mailpit real, no contra contenedores. La configuración `docker compose config` no pudo ejecutarse por ausencia del binario `docker`; queda declarada como limitación de entorno.

## 1. Datos de prueba

- Producto/servicio ficticio **Asesoría de prueba (desarrollo)** (`asesoria-prueba-desarrollo`), $50, 30 min, impuesto de prueba 0%, profesional ficticio, `isTestData=true`, oculto de la landing de Pao (`attributes.devTest=true`).
- Política ficticia de prueba (cancelación/reprogramación permitidas, anticipación 0, máximo 2 cambios), marcada `isTestPolicy=true`.
- Horario de prueba L–V 09:00–12:00 y 14:00–17:00, `America/Guayaquil`, marcado `isTestData=true`.
- Servicios reales de Pao configurados sin inventar precios/duración/horarios/políticas reales: Impulsa 60 min / Marca 45 min con datos de desarrollo; visas con duración/precio pendientes. Los productos conservan su configuración comercial existente.
- Configuración Sandbox local `sandbox_local` (webhook firmado) y plantillas de reservas creadas por seed.

## 2. Escenarios ejecutados y evidencia

Evidencia completa en `docs/evidence/phase8-validation.json` (script reproducible `docs/evidence/run-phase8-validation.mjs`).

| Escenario | Resultado real |
|---|---|
| Dos compradores simultáneos por el mismo horario (2027-01-06 09:00 America/Guayaquil) | `201` para uno; `409 SLOT_UNAVAILABLE` para el otro. Restricción PostgreSQL + transacción serializable |
| Bloqueo temporal | Hold creado con vencimiento configurable (15 min de desarrollo) |
| Checkout | Pedido `ORD-2026-000005` y reserva `RES-2026-000005` en `PENDING_PAYMENT` / `PENDING`, total $50 USD, snapshot en línea |
| Pago Sandbox | `sandbox-simulate` `APPLIED`; reserva `CONFIRMED`, pedido `PAID`; verificado por worker/outbox |
| Correo de confirmación | Capturado en Mailpit: “Recibimos tu reserva…”, “Pago confirmado…”, “Reserva confirmada…” |
| Enlace de reunión | Enlace HTTPS manual autorizado; correo “Enlace de reunión disponible…” capturado |
| Calendario administrativo / detalle | Reserva consultada por API admin con cliente, recurso, pedido, pagos, respuestas, historial y recordatorios |
| Reprogramación | `RES-2026-000005` pasó a `RESCHEDULED`, nueva hora 10:00, `previousStartsAt` conservado, total $50 y `paymentStatus=PAID` intactos; horario anterior 09:00 disponible nuevamente; correo “Reserva reprogramada…” capturado |
| Cancelación de reserva pagada | `RES-2026-000006` quedó `CANCELLED`, `refundRequired=true`, nota de revisión de reembolso, pago original `PAID`; horario liberado; correo “Reserva cancelada…” capturado |
| ICS autorizado / no autorizado | Autorizado `200` con UID estable, `X-WR-TIMEZONE:America/Guayaquil` y enlace de reunión; sin token `404` |
| Expiración y pago tardío con recurso ocupado | Reserva `RES-2026-000007` expiró (`EXPIRED`); otro comprador tomó el horario con hold activo; pago tardío dejó la reserva en `PENDING_RESOLUTION` con incidencia `LATE_PAYMENT_BOOKING_CONFLICT` en `PaymentReconciliation` (`INCIDENT`) y sin segunda reserva confirmada |
| Aislamiento y privacidad | Pruebas de integración: otro tenant no ve servicio/reserva; calendario público sin `resourceId` ni datos del comprador; otro comprador no puede consultar la reserva; enlace de reunión no expuesto sin token |
| Persistencia | `RES-2026-000009` conservó `CONFIRMED` / `PAID` tras reiniciar backend y worker locales; registrado en `scenarios.persistenceAfterRestart` del JSON de evidencia. Pendiente repetir con contenedores Docker cuando estén disponibles |
| Worker / recordatorios | Pruebas de integración: recordatorio encolado una vez, reintento/reinicio idempotente, fallo de correo no cancela reserva, reprogramación/cancelación cancelan pendientes |

## 3. Pruebas automatizadas ejecutadas

Resultados finales: **backend 93/93 pruebas aprobadas**, **frontend admin 24/24**, **frontend Pao 12/12**. `pnpm type-check`, `pnpm lint`, `pnpm build` (raíz) y `prisma validate` aprobados; Pao `type-check`, `test` y `build` aprobados. Validación E2E real de UI+API con Playwright/Chromium contra backend local: flujo público Pao (calendario → hold → datos/preguntas → resumen → pedido → Sandbox → confirmación), portal Mis asesorías/Mi perfil, calendario administrativo y captura de correo en Mailpit.

- `pnpm --filter @unyx-commerce/backend test`: 93 pruebas aprobadas. Incluye:
  - `tests/bookings.availability.test.ts`: 8 pruebas (intervalos/pausas, duraciones, buffers, solapamientos parciales, excepciones/vacaciones/bloqueos/horarios especiales, anticipación/horizonte, zonas horarias/DST, límites de día).
  - `tests/bookings.integration.test.ts`: 14 pruebas contra **PostgreSQL real** (servicios incompletos/precio pendiente, CRUD, concurrencia real, solapamiento parcial con buffers, expiración/liberación, checkout/idempotencia/importe, pago válido/duplicado/rechazado/tardío, conflicto tardío, reprogramación/liberación, reprogramación concurrente, cancelación/reembolso pendiente/completar/no-show, creación administrativa/concurrencia, privacidad/ICS/tenant, recordatorios/worker, disponibilidad pública y zonas horarias).
  - Pruebas existentes de comercio, pagos, notificaciones, CMS, auth y aislamiento.

## 3.1 Capturas generadas (frontend real + API local)

Directorio `docs/evidence/phase8/`:

- `admin-calendario-mensual.png`, `admin-calendario-semanal.png` — calendario administrativo con reservas reales, bloqueos y filtros.
- `admin-servicios.png`, `admin-servicios-editor.png` — listado y editor de servicio; muestra advertencia de servicio incompleto por configuración tributaria pendiente en el producto real.
- `admin-disponibilidad.png`, `admin-recursos.png` — horarios de prueba con pausas y administración de profesionales/recursos.
- `admin-reserva-detalle.png`, `admin-nueva-reserva.png` — detalle amplio y creación administrativa.
- `pao-calendario-publico.png`, `pao-reserva-datos.png`, `pao-reserva-resumen.png` — flujo público de Pao con horarios reales, formulario y revisión.
- `pao-checkout-reserva.png`, `pao-checkout-reserva-confirmada.png`, `pao-confirmacion-reserva.png` — checkout de reserva, pago Sandbox y confirmación verificada por servidor.
- `pao-email-confirmacion.png`, `mailpit-bandeja.png` — correo capturado en Mailpit.
- `pao-mis-asesorias.png`, `pao-mis-asesorias-detalle.png`, `pao-mi-perfil.png` — portal real de Pao.

## 4. Limitaciones declaradas

- No se ejecutó Docker local (no instalado en esta máquina); la validación se hizo sobre PostgreSQL real local y Mailpit local. Repetir `docker compose up`, `migrate:local`, `seed:local` y los escenarios en un host con Docker antes de aprobar despliegue.
- Fase 7C (pasarela real) pendiente por documentación/credenciales oficiales; se usó Sandbox local.
- No se enviaron correos externos: todo quedó en Mailpit.
- Los servicios comerciales reales de Pao con configuración tributaria pendiente permanecen incompletos y no generan reservas efectivas; la validación funcional usó datos ficticios claramente marcados.
- Capacidad 1 por recurso, una asesoría por pedido; sin carritos mixtos de asesorías + digitales.
- Sin integración con Google Meet/Teams/Zoom, sin sincronización bidireccional de calendarios externos, sin reembolsos automáticos, sin expedientes migratorios.
- Las capturas visuales de UI deben generarse con el entorno levantado; en esta validación se verificó API real, tests de integración, Mailpit y compilación/type-check de frontends.
