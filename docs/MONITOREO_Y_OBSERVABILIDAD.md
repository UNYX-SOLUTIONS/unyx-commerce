# Monitoreo y Observabilidad — UNYX Commerce (Fase 9A)

> **Nota Fase 9A.2 (2026-12-31):** el healthcheck del worker (`apps/backend/dist/worker/healthcheck.js`) lee `WORKER_HEALTH_MAX_AGE_SECONDS` y la tabla `worker_heartbeats`; el worker comparte `CORS_ORIGIN` y variables comunes por `x-app-env`. El panel `/sistema/diagnostico` permanece exclusivo `SUPER_ADMIN`. Detalle de incidentes/correcciones en `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`.

## 1. Logs estructurados e identificadores de solicitud

- Logger Pino (`apps/backend/src/utils/logger.ts`) con `service`, `environment`, nivel configurable (`LOG_LEVEL`).
- `pino-http` agrega `x-request-id` a cada respuesta (reutiliza `x-request-id` entrante válido o genera UUID) y registra método, URL, estado, duración e IP de forma estructurada.
- **Redacción:** se excluyen/redactan `Authorization`, `Cookie`, `Set-Cookie`, tokens, passwords, secretos, credenciales y firma Sandbox en logs; serializadores de request/response no imprimen headers completos. Se corrigió la exposición accidental de JWT en logs detectada durante la auditoría.
- No se registran cuerpos sensibles completos.

## 2. Healthchecks

| Endpoint | Uso | Respuesta |
|---|---|---|
| `GET /api/health` | Liveness (Docker healthcheck ligero) | `status`, `service`, `environment`, `version`, `uptimeSeconds`, `timestamp` |
| `GET /api/health/ready` | Readiness (Docker backend healthcheck) | `200` si DB `SELECT 1` y proveedor de almacenamiento OK; `503 degraded` si falla alguno, con latencias y estado sin secretos |

El compose usa `/api/health/ready` para el healthcheck del backend; frontend depende de backend healthy.

## 3. Worker y colas

- Nueva tabla `WorkerHeartbeat` (migración `20261230220000_phase9a_worker_heartbeat`) actualizada por el worker en cada ciclo (`instance`, `lastSeenAt`, `startedAt`, metadata no sensible con contadores del último ciclo).
- Estados en panel: `UP`, `STALE` (latido mayor a `max(30s, 4×WORKER_POLL_MS)`), `DOWN` (sin latido).
- Colas monitoreadas: `OutboxEvent`, `NotificationJob`, `BookingReminder`, `DigitalFulfillment`, `PaymentReconciliation`, reservas `PENDING_RESOLUTION`, leases vencidos (`PROCESSING` > 5 min).

## 4. Panel de diagnóstico superadmin

- **Ruta UI:** `/sistema/diagnostico` (sidebar: Diagnóstico del sistema, visible solo `SUPER_ADMIN`; ruta protegida con `RoleRoute`).
- **API:** `GET /api/v1/admin/system/overview` y `POST /api/v1/admin/system/worker/retry-global`, ambos con `requireAuth` + `requireSuperAdmin` (403 para `CLIENT_ADMIN`).
- **Contenido:** entorno (sin secretos), dominios configurados (booleanos/dominios públicos), integraciones Sandbox/Storage, latencia DB, estado de storage, heartbeat worker, totales de tenants/sitios, contadores de colas, listas de fallos redactados, incidencias de pago, errores de entrega digital, reservas pendientes de resolución y **alertas** (`CRITICAL`/`WARNING`/`INFO`).
- **Reintentos:** solo trabajos `FAILED` (nunca `UNCERTAIN` de correo, para evitar duplicados); registra `NotificationEvent` `WORKER_RETRY_REQUESTED` con actor y alcance.
- **Privacidad:** correos enmascarados (`p***@dominio`), notas/errores redactados, sin credenciales ni variables de entorno completas. Los endpoints previos `/worker-diagnostics` y `/worker/retry` de sitio también quedaron restringidos a `SUPER_ADMIN`; la pestaña de diagnóstico en Notificaciones solo se muestra a superadmin.

## 5. Alertas implementadas

| Código | Severidad | Condición |
|---|---|---|
| `DATABASE_DOWN` | CRÍTICA | `SELECT 1` falla |
| `STORAGE_DOWN` | CRÍTICA | `healthCheck` del storage falla |
| `WORKER_DOWN` / `WORKER_STALE` | CRÍTICA / ADVERTENCIA | Sin heartbeat / latido vencido |
| `OUTBOX_FAILED` | ADVERTENCIA | Outbox en FAILED |
| `OUTBOX_STALE_LEASE` | ADVERTENCIA | Outbox en PROCESSING con lease vencido |
| `NOTIFICATIONS_FAILED` | ADVERTENCIA | Jobs FAILED o UNCERTAIN |
| `NOTIFICATION_STALE_LEASE` | ADVERTENCIA | Jobs en PROCESSING con lease vencido |
| `REMINDERS_OVERDUE` | ADVERTENCIA | Recordatorios PENDING vencidos |
| `PAYMENT_INCIDENTS` | CRÍTICA | Conciliaciones `INCIDENT` |
| `DIGITAL_FULFILLMENT_ERRORS` | ADVERTENCIA | Fulfillment digital `ERROR` |
| `BOOKINGS_PENDING_RESOLUTION` | ADVERTENCIA | Reservas `PENDING_RESOLUTION` |

No hay integración de alertas externas (email/Slack/PagerDuty) ni métricas Prometheus en esta fase; quedan como evolución futura.

## 6. Verificación ejecutada

- `tests/health.test.ts`: `/api/health` con `x-request-id`; `/api/health/ready` con DB/storage `up`.
- `tests/observability.test.ts`: 401 sin auth, 403 para `CLIENT_ADMIN`, 200 para `SUPER_ADMIN`; overview sin secretos; alertas de colas; redacción de tokens/passwords; correo enmascarado; retry global con auditoría.
- Captura: `docs/evidence/phase9a/superadmin-diagnostico.png`.
- Logs locales verificados sin cabecera `Authorization` (solo método/URL/estado/duración/request-id).

## 7. Pendientes

- Validar panel y healthchecks dentro de contenedores Docker reales (bloqueado sin Docker en esta máquina).
- Integración futura con stack de métricas/alertas del VPS (Prometheus/Grafana/Loki o equivalente) si UNYX Solutions lo aprueba.
- Alertas de infraestructura del host (disco/CPU/RAM/contenedores) corresponden al monitoreo del VPS, fuera del backend de aplicación.
