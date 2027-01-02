# FASE 10D — Datafast, checkout y cierre del flujo comercial de Pao Barzallo

**Fecha:** 2026-01-02  
**Repositorios trabajados:** `unyx_commerce` (motor centralizado) y `pao-barzallo` (`D:\Trabajos\_UNYX\luxviajes\pao-barzallo`, repo independiente desplegado en DEV/PROD).  
**Nota de ruta:** la solicitud menciona Pao en `demos_unyx\Paola Barzallo Luxviajes\paola_luxviajes_demo`; se preservó intacto (demo histórico) y se trabajó en el repositorio independiente activo de Pao Barzallo, que es el que contiene 10A–10C/INC-25 y se despliega en `/docker/unyx-storefronts/pao-barzallo/{dev,prod}`. No se modificó Luxviajes.

## 1. Subfases ejecutadas
- **10D.1 Auditoría:** Datafast en Luxviajes (solo lectura) y arquitectura de pagos/checkout/Commerce/Pao. Resultado en `AUDITORIA_DATAFAST_LUXVIAJES.md` y `CONTRATO_PROVEEDOR_DATAFAST.md`.
- **10D.2 Motor Commerce:** esquema aditivo `CheckoutSession`/`CheckoutSessionHistory`; `Payment.orderId` y `PaymentEvent.orderId` opcionales; `Payment.checkoutSessionId`; miembro del motor de pagos `DatafastPaymentProvider` multitenant con credenciales cifradas, enmascarado, rotación/auditoría y bloqueo producción.
- **10D.3 Checkout sin pedido previo:** nueva sesión con snapshot de ítems, versiones digitales, imagen, impuestos configurados, comprador/facturación/términos, idempotencia y token opaco HMAC. Se crea `Payment`/`PaymentAttempt` antes del pedido; el pedido se crea **solo** tras confirmación server-to-server (`PAID`) con validación de importe/moneda/ambiente/referencia/site.
- **10D.4 Consistencia:** confirmación en dos fases (pago durable PAID aunque falle pedido), transacciones serializables, unique `CheckoutSession.orderId`, `Order.idempotencyKey=checkout:<sessionId>`, eventos deduplicados, outbox `PAYMENT_CONFIRMED`/`ORDER_RECEIVED` deduplicado por `dedupeKey`, recuperación admin `reconcileApprovedCheckoutSessions`, reintentos sin dobles cobros, pagos pendientes/rechazados/expirados sin pedido, historial auditable de sesión/pago/attempts.
- **10D.5 Pao BFF/frontend:** BFF conserva same-origin; nuevos endpoints `/checkout/sessions`, `/checkout/sessions/current[/verify|/retry|/sandbox-simulate]`; token de checkout guardado solo en sesión BFF; sanitización de respuestas; snapshot/importes/impuestos mostrados; CheckoutPage con datos personales/facturación/términos; PaymentPage con widget oficial Datafast; CheckoutResultPage con estados procesando/aprobado/rechazado/pendiente/expirado/en revisión, número de pedido solo confirmado, reintento, oferta de activación de cuenta y descargas; botón «Continuar al pago».
- **10D.6 Administración:** Pagos → Métodos de pago lista Datafast y Sandbox local; credenciales JSON con guía de campos y prohibición PAN/CVV; `checkConnection` local; logs/validaciones; Pagos/Transacciones y Detalle muestran “Checkout sin pedido” para pagos previos al pedido; conciliación incluye pagos sin pedido e incidencias; endpoint admin de recuperación de sesiones aprobadas sin pedido.
- **10D.7 Incidencias acumuladas (alcance de lanzamiento):** carrito con imagen siempre vía `PaoImage` (placeholder accesible si falta/falla), impuestos reales desde summary en carrito/checkout/pago/resultado, sin duplicar “Producto digital” en carrito, textos técnicos a UNYX Commerce eliminados de fichas/comercial, checkout con datos de facturación requeridos por Datafast, `Mi cuenta`/activación/descarga existentes enlazados desde resultado, enlaces de recuperación/descarga conservados. Quedan pendientes ítems no críticos listados en §5.
- **10D.8 Documentación:** este documento, auditoría, contrato, matriz INC-25→INC-32, BACKLOG, PROGRESO, maestro v0.26, checklist y guías DEV/PROD.

## 2. Migración aditiva
`apps/backend/prisma/migrations/20270102210000_phase10d_datafast_checkout/migration.sql`:
- Crea enum `CheckoutSessionStatus` y tablas `CheckoutSession`, `CheckoutSessionHistory` con índices/unique (`publicTokenHash`, `orderId`, `[siteId,idempotencyKey]`).
- Añade `Payment.checkoutSessionId` nullable + FK `ON DELETE SET NULL`; hace nullable `Payment.orderId` y `PaymentEvent.orderId` (históricos conservan valores).
- No elimina/renombra tablas, columnas ni datos; no modifica pedidos/pagos históricos. Compatible con los scripts de migración existentes (`infra/scripts/migrate.sh` aplica migraciones pendientes).

## 3. Variables/configuración (sin secretos)
- **Commerce:** `PAYMENTS_SANDBOX_ENABLED=true` en DEV (ya existente); `ENCRYPTION_KEY`/`JWT_SECRET` existentes para cifrar credenciales y firmar token de checkout; `STOREFRONT_PUBLIC_URL`/API URLs existentes. No hay credenciales Datafast en `.env`.
- **Configuración Datafast en admin Commerce** (cifrada en DB): `entityId`, `bearerToken`, `merchantId`, `terminalId`, `shopperResultUrl` (https), opcional `baseUrl` (https; default test `https://eu-test.oppwa.com`/prod `https://eu-prod.oppwa.com`), opcional `timeoutMs`. Producción bloqueada.
- **Pao:** sin variables secretas nuevas; usa BFF existente. `STAGING_IMAGE_TAG`/paths habituales. El `shopperResultUrl` de Datafast debe ser `https://dev.pbarzallo.unyxsolutions.com/checkout/resultado` en DEV y `https://www.paobarzallo.com/checkout/resultado` en PROD.
- **Pendiente de Datafast/Pao:** credenciales Sandbox propias de Pao, confirmación de códigos/3DS/marcas, y autorización/credenciales de producción.

## 4. Pruebas ejecutadas y resultados
- **Commerce:** backend type-check/lint/build OK; pruebas nuevas `datafastProvider.test.ts` **6/6**, `checkoutSession.test.ts` **3/3**, más regresión CORP/SEO **21/21** (total targeted **30/30**). Frontend type-check/lint/build OK (tests existentes 39/39). `pnpm-lock` sin cambios. Suite backend completa no ejecutada con PostgreSQL local (sin DB: fallos esperados de integración); pruebas de flujo con DB/Prisma requieren entorno con PostgreSQL. Se validó `prisma validate` y `prisma generate`; migración SQL revisada manualmente (no aplicada a bases remotas).
- **Pao:** type-check frontend/BFF OK; tests raíz **84/84** (12 archivos); BFF **48/48** incluyendo integración Nginx+BFF **10/10** con nuevo flujo de checkout session (token server-side, pending/rejected/retry/approved, pedido solo al aprobar, sin tokens al navegador); deploy tests **10/10**; Compose DEV/PROD `config --quiet` OK; build frontend/BFF OK; bundle scan sin secretos (`BUNDLE_MATCHES=0`).
- **Diferenciación:** pruebas con **mocks simulados** del contrato Datafast (fetch stub) y del flujo Commerce/BFF; no son Sandbox real de Datafast (sin credenciales propias). No se declaró certificación real.

## 5. Incidencias y pendientes
Resueltas en esta fase: checkout invitado con pago antes de pedido, adaptador Datafast multitenant, credenciales cifradas/enmascaradas/bloqueo producción, admin Pagos/Conciliación sin pedido, error de pedido generado antes de pago, webhook inexistente documentado (no inventado), imágenes de carrito/checkout con placeholder, impuestos desde configuración, etiqueta duplicada en carrito, textos técnicos en fichas, datos de facturación/teléfono en checkout, estados de pago/reintento/activación/descarga en Pao.  
Pendientes/no bloqueantes o fuera de alcance local: validación real Sandbox Datafast (credenciales), 3DS/SCA real, webhook/refund Datafast si se confirma contrato, recuperación de reserva con hold vencido y pago tardío (revisión manual segura; no hay doble asignación automática), pruebas E2E navegador/Playwright contra VPS, incidencias CMS de contenido/editor (campos de producto editables desde Commerce no implementados en esta fase si no estaban en el modelo; ocultar secciones vacías según plantillas existentes), advertencia Nginx duplicate MIME (no reproducida localmente; validar `nginx -t` en VPS), configuración fiscal productiva aprobada y transferencia de contenido/SEO a PROD. No se modificó Luxviajes ni se desplegó.

## 6. Commits y comandos
Commits y push se registran en la entrega final tras validaciones.  
**Commerce DEV** (`/docker/unyx-commerce`):
```bash
cd /docker/unyx-commerce
git pull --ff-only
bash deploy.sh --check
bash deploy.sh
bash deploy.sh --status
```
**Pao DEV** (`/docker/unyx-storefronts/pao-barzallo/dev`):
```bash
cd /docker/unyx-storefronts/pao-barzallo/dev
git pull --ff-only
bash deploy-staging.sh --check
bash deploy-staging.sh
bash deploy-staging.sh --status
```
**Pao PROD futuro** (`/docker/unyx-storefronts/pao-barzallo/prod`, solo autorizado): `bash deploy-production.sh --check`, `bash deploy-production.sh --confirm-production`, `bash deploy-production.sh --status`. Configurar Datafast en Commerce DEV (Sandbox, credenciales propias) antes de probar el flujo; mantener PROD bloqueada. No ejecutar despliegues/migraciones remotas sin autorización.
