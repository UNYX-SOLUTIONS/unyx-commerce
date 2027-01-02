# PROGRESO LANZAMIENTO PAO BARZALLO

**Última actualización:** 2026-01-02 (sesión consolidada 10A/10B/10C)  
**Restricciones vigentes:** sin conexión al VPS, sin cambios DNS/Traefik/sitio existente, sin credenciales reales, sin pagos/correos reales, sin despliegues.

## Estado por bloque

### 10D.1 — Estabilización checkout y storefront en STAGING (2026-01-02)
- [x] **INC-33 (P0):** causa raíz `TAX_CONFIG_INVALID`: `computeCartState` sumaba impuesto incluido dos veces; 999 con IVA 15% incluido -> IVA 130, total correcto 999 (el 13% observado era 130/999). Fuente única `commerce.tax.ts`; pruebas 999+130 incluido/exclusivo (1129 con 13% exclusivo), tasas, exento, cantidades, descuento y redondeo; validación tributaria conservada.
- [x] **INC-34:** BFF resuelve imágenes públicas en todas las respuestas comerciales (carrito/checkout/pedido/items) usando `BFF_PUBLIC_MEDIA_BASE_URL`/origen Commerce; Nginx `/api/` responde 404 JSON (sin fallback HTML) en DEV/PROD; sin proxy/SSRF ni cambios CORP/CORS.
- [x] **INC-35:** allowlist de errores funcionales Commerce en BFF (tax, carrito, sesión expirada, pagos, proveedor, idempotencia); desconocidos degradados sin filtrar detalles; frontend con mensajes comprensibles.
- [x] **INC-36:** impuestos incluidos etiquetados, sin duplicar “PDF digital”, placeholders consistentes, metadata HTML de Pao y preload hero en `/` y `/demo`.
- [x] **INC-37:** Shop dinámico sin llamada `/pages/shop`; sin contenido automático.
- [x] **INC-38:** deduplicación en vuelo de `ensureCart`/`refreshCart`; persistencia auditada sin borrado de carritos.
- [x] Validaciones locales: Commerce `commerceCheckout` 9/9, `checkoutSession` 3/3, `datafastProvider` 6/6, typecheck/lint/build backend/frontend, frontend tests 39/39; Pao typecheck/build frontend/BFF, tests raíz 85/85, BFF 49/49 (integración Nginx+BFF 11/11), deploy 10/10. **Pendiente VPS/STAGING:** confirmar total 999/1129 real, imágenes, logs sin `/pages/shop`/doble cart, `nginx -t` y pruebas con PostgreSQL/Sandbox real.

### 10D — Datafast y cierre del flujo comercial (2026-01-02)
- [x] Auditoría Luxviajes (solo lectura) y contrato Datafast documentados; sin credenciales Luxviajes ni cambios en ese repo.
- [x] Commerce: migración aditiva CheckoutSession/History y Payment/Event sin pedido; adaptador Datafast multitenant con credenciales cifradas/enmascaradas, bloqueo producción, verificación server-to-server y mapeo de estados; pruebas 6/6 + tax/view 3/3.
- [x] Flujo checkout: snapshot/impuestos configurables, Payment/Attempt antes del pedido, pedido único tras pago aprobado, confirmación en dos fases, idempotencia, outbox deduplicado, recuperación admin; pagos pendientes/rechazados no generan pedido.
- [x] Admin Pagos: Datafast listado/configurable con guía de campos, UI de pagos sin pedido “Checkout sin pedido”, conciliación y recuperación de sesiones aprobadas.
- [x] Pao: checkout con facturación/teléfono/términos, widget oficial Datafast, páginas `/checkout/pago` y `/checkout/resultado`, estados/reintento/activación/descargas, token checkout solo en BFF; imágenes/impuestos/etiquetas/textos corregidos.
- [x] Validaciones locales: Pao typecheck/build OK, tests raíz 84/84 y BFF 48/48 (integración Nginx+BFF 10/10), deploy tests 10/10, compose DEV/PROD OK; Commerce backend/frontend typecheck/lint/build OK y pruebas targeted 30/30. **Pendiente:** migración/pruebas DB con PostgreSQL, Sandbox real Datafast propio, Playwright/VPS, reservas con hold vencido y contenido CMS/fiscal productivo.

### 10C — Correcciones de validación real en staging (2026-01-02)
- [x] **INC-25 (integrado):** HTTP 403 de carrito invitado causado por Nginx `limit_except GET` (DEV/PROD); allowlist exacta de métodos BFF, `X-Forwarded-Proto` preservado de Traefik, timeouts de proxy/streaming 300s, carrito anónimo creado en POST directo del BFF, UX de confirmación/badge/errores/duplicados y pruebas de integración Nginx-config+proxy+BFF real; `pnpm test` Pao **83/83**, BFF **47/47**. Pendiente `nginx -t` y validación real en VPS.
- [x] **INC-16:** CORP solo cross-origin para multimedia pública (`publicUploadsRouter`) manteniendo `same-origin` en privados/errores/admin y descarga digital; validación de segmentos/scope; pruebas `publicMediaCorp.test.ts` 6/6.
- [x] **INC-20/21:** DEV noindex independiente del CMS en Commerce/BFF/Nginx/frontend; PROD conserva SEO publicado y canonical `https://www.paobarzallo.com`; robots.txt restrictivo DEV, sin sitemap DEV; contrato identidad/menús en `Pao/docs/CONTRATO_IDENTIDAD_CMS.md` y consumo de favicon/logo/menús/SEO sin rediseño.
- [x] **INC-19/22:** Pao `deploy-common.sh` con reintentos HTTPS (180s configurable), clasificación TLS transitoria/permanente, sin curl inseguro, primer despliegue explícito, rollback con tag previo; reconciliación atómica de registros sin rebuild/reinicio ni fechas/versiones inventadas; verificación de proyecto/imágenes/health/ready/HTTPS/registros antes de no-op; pruebas `deploy-common.test.sh` 10/10.
- [x] **INC-23/24:** Shop con error boundary, skeleton, errores/vacío diferenciados, gramática singular/plural, placeholder de imagen, sin fallback estático; página CMS `shop` opcional (404) y errores 401/403/5xx/conexión visibles; pruebas frontend/hook; sin rediseño.
- [x] Validaciones locales: Commerce backend lint/type-check OK, pruebas nuevas (CORP/SEO), frontend type-check/build/tests; Pao type-check/build frontend/BFF, tests raíz **71/71** (incluye BFF **38/38**), deploy tests **10/10**, compose DEV/PROD `config --quiet`. Suite backend Commerce completa y validaciones VPS/Playwright quedan documentadas abajo.
- [ ] Validación real en VPS: imagen R2 CORP desde navegador, headers/meta DEV/PROD, reconciliación con despliegue real y Shop sin página CMS; no se conecta al VPS en esta sesión.

### 10B rectificada — Pao Barzallo independiente (2026-01-02)
- [x] Decisión definitiva: Headless Commerce; se cancela centralización en `unyx_commerce`. Pao en `D:\Trabajos\_UNYX\luxviajes\pao-barzallo` (repo `https://github.com/UNYX-SOLUTIONS/pao-barzallo.git`, rama `main`), frontend en raíz + BFF propio en `server/`; `assets/` conservado sin cambios; `demos_unyx` intacto (`de3b9d5`).
- [x] Contenido de `paola_luxviajes_demo/` movido a la raíz; descartados `dist` y estado `.deploy-pao` antiguo; sin secretos ni `.env` reales; `node_modules` ignorado; archivos legacy del demo estático retirado del repo nuevo (demo original intacto).
- [x] Mejoras de centralización recuperadas en Pao: `check_capacity` (RAM/disco configurable), lock global de build, `.deployed-version`, `last.env` con `STOREFRONT`, `.gitignore` de `.deployed-version`; compose con contextos `./server` y `.`; BFF conserva código Fase 10A (`@unyx/storefront-bff`), sin SDK/paquete separado.
- [x] Commerce limpiado selectivamente: retirados `storefronts/pao-barzallo`, `packages/storefront-bff`, `deploy-storefront.sh`, manifiesto/contrato y docs de centralización; `.gitignore` y `pnpm-lock.yaml` restaurados; Fase 10A consolidada y componentes preexistentes conservados.
- [x] INC-18 conservado: imagen efectiva backend por servicio (`docker compose config backend` + parser); `deploy.sh`, `_migrations.sh` y pruebas de regresión; suite completa de scripts ejecutada (**41 passed, 0 failed**).
- [x] Validación Pao independiente: `pnpm install --frozen-lockfile` frontend y BFF; type-check/build frontend y BFF; tests frontend/raíz **57/57** (incluye BFF **34/34**); compose DEV/PROD `config --quiet`; `bash -n`; contextos Docker locales; bundle sin `x-storefront-key`/`UNYX_STOREFRONT_KEY`/`BFF_SESSION_SECRET`/`unyx_sf_`; sin referencias de rutas a `unyx_commerce`/`demos_unyx`/central.
- [x] Infraestructura definitiva documentada: DEV `/docker/unyx-storefronts/pao-barzallo/dev`, `dev.pbarzallo.unyxsolutions.com`, API DEV; PROD `/docker/unyx-storefronts/pao-barzallo/prod`, `www.paobarzallo.com`, API PROD; subredes 172.30.0.0/24 y 172.31.0.0/24 libres; VPS 7.8 GiB RAM/~4.9 libre, 2 vCPU, 0 swap, 57 GB disco.
- [ ] Despliegue/validación real en VPS (Docker/PostgreSQL/Storage/SMTP/Playwright), pendiente y fuera de este entorno; no se conectó al VPS ni se tocó DNS/Traefik/pagos/demo.

### 10A — MVP comercial Pao Barzallo
- [x] BFF ampliado con sesiones server-side, cookies HttpOnly/Secure/SameSite=Lax, CSRF+Origin y tokens opacos solo en sesión BFF.
- [x] Flujos BFF explícitos: auth comprador (registro/login/recover/reset/verify/logout), cuenta/perfil/password, carrito completo, checkout, pedidos, pagos Sandbox (métodos/crear/consultar/simular), descargas de comprador (token server-side + streaming), reservas/servicios/availability/holds/checkout/confirmación/mine/reschedule/cancel/ICS.
- [x] Frontend Pao adaptado en modo Commerce a BFF (`api.ts`, `portalApi.ts`, `bookingApi.ts`, `PaoEcosystemProvider`, `ConfirmationPage`, `BookingCheckoutPage`, `BookingConfirmationPage`, `PaoAccountPages`): sin tokens sensibles en localStorage/sessionStorage ni query; flujos directos legacy siguen bloqueados.
- [x] `AccountDownloadsTokenPage`/`AccountActionPage` retiran token opaco de la URL tras leerlo; `AccountGuidesPage` usa `downloadAccountGrant` (token nunca llega al navegador).
- [x] Confirmation/booking checkout funcionan en modo Commerce usando la sesión BFF aun sin tokens almacenados en cliente.
- [x] Buyer download en Commerce convertido a streaming con temporal + SHA-256 + incremento atómico post-integridad (`prepareBuyerGrantDownload`) y controller con `Content-Type` real/RFC 5987/private-no-store.
- [x] Notificaciones: plantillas Pao existentes verificadas (ORDER_RECEIVED, PAYMENT_CONFIRMED, DIGITAL_DELIVERY, BOOKINGS, ACCOUNT/PASSWORD, etc.) ya con identidad/colores Pao; outbox/worker existentes reutilizados.
- [ ] Validación real en staging de compra digital y reserva (requiere credenciales reales, Mailpit/SMTP sandbox, PostgreSQL y VPS; no ejecutada).

### 10B — Incidencias, seguridad y regresiones
- [x] INC-03: DTO admin de producto incluye `categories` derivado (sin contaminar snapshot publicado); UI admin muestra categoría.
- [x] INC-10: comparación canónica (deep sort de claves, `categoryIds` normalizados) borrador vs `publishedData`; indicador no falsamente positivo.
- [x] INC-09: captura administrativa de precios en dólares con conversión exacta string→centavos; validaciones y pruebas 9.99/0.01/100.50/0/invalid.
- [x] INC-12: streaming de descarga de comprador.
- [x] INC-14: en modo Commerce no se escriben/leen tokens de comprador/carrito/pedido en localStorage/sessionStorage; auth/cart/order/download/booking tokens en sesión BFF.
- [x] INC-17: `BFF_TRUST_PROXY` solo IP/CIDR explícitos; rechazo hop-count/comodines; Nginx conserva XFF saneado por Traefik; pruebas de rate limiting por IP real y spoof izquierdo.
- [x] Sesiones/CSRF/Origin, redacción de logs, allowlist explícita, rechazo métodos no permitidos, aislamiento tenant/site, endpoints admin no accesibles, errores no cacheados.
- [x] Pruebas BFF: `server/tests/bff.test.ts` (26) + `server/tests/commercial.test.ts` (8) = **34/34** con upstream HTTP simulado; Pao total **57/57**.
- [x] Pruebas Commerce: backend no-DB **165/169** (4 fallas por PostgreSQL local ausente); nuevas `publishState.test.ts` (3) + `portalDownload.test.ts` (13, incluye streaming comprador); frontend **39/39** (incluye `money.test.ts` 3); typecheck/lint/build backend y frontend OK.
- [ ] Ejecutar suite completa con PostgreSQL/Docker reales (bloqueado localmente: sin daemon Docker ni PostgreSQL en 5434); E2E navegador/Playwright pendiente.
- [x] Documentación de incidencias INC-01..17 en `MATRIZ_INCIDENCIAS_PAO_COMMERCE.md`.

### 10C — Infraestructura DEV y PROD
- [x] DEV: `docker-compose.staging.yml` (proyecto `pao-barzallo-dev`, imágenes `unyx-pao-barzallo-dev-*`, red privada subnet `172.30.0.0/24`, Traefik `websecure`/`letsencrypt`, dominio `dev.pbarzallo.unyxsolutions.com`), `Dockerfile.frontend`, `nginx.staging.conf`, `.env.staging.example`.
- [x] PROD preparado (no desplegado): `docker-compose.production.yml` (proyecto `pao-barzallo-prod`, imágenes `unyx-pao-barzallo-prod-*`, red privada `172.31.0.0/24`, `www.paobarzallo.com` + apex `paobarzallo.com` redirect, `nginx.production.conf`, `.env.production.example`, API/panel prod independientes). 
- [x] Scripts únicos por entorno: `deploy-staging.sh` / `deploy-production.sh` + `scripts/deploy-common.sh` (`--check`, `--status`, `--help`, `--confirm-production`/`ALLOW_PRODUCTION_DEPLOY=APPLY`, lock `flock`, validación env sin imprimir secretos, compose config, red/DNS, build reproducible con tag versionado, healthchecks, `/ready`, HTTPS, rollback, logs sin secretos, idempotencia no-op). `deploy.sh` original del demo intacto.
- [x] Validaciones: `docker compose -f docker-compose.staging.yml config --quiet` y `docker-compose.production.yml config --quiet` OK con env ficticio; scripts `bash -n`/`--help`/guard producción OK.
- [ ] Validación real de build/up/rollback/health/HTTPS en VPS (no ejecutada por restricciones).

## Archivos modificados/creados en esta sesión (además de 10A.2)
**Pao:** `server/src/clients/commerce.client.ts`, `server/src/app.ts`, `server/src/routes/commercial.routes.ts` (nuevo), `server/src/security/{session.ts,cookies.ts,sessionContext.ts}`, `server/tests/commercial.test.ts`; `src/commerce/{bffSession.ts,api.ts,portalApi.ts,bookingApi.ts}`; `src/ecosystem/{PaoEcosystemProvider,ConfirmationPage,BookingCheckoutPage,BookingConfirmationPage,PaoAccountPages}.tsx`; `docker-compose.production.yml`, `nginx.production.conf`, `.env.production.example`, `scripts/deploy-common.sh`, `deploy-staging.sh`, `deploy-production.sh`, `.gitignore`.
**Commerce:** `apps/backend/src/modules/commerce/commerce.service.ts`, `commerce/fulfillment.service.ts`, `commerce/portal.controller.ts`; `apps/frontend/src/utils/money.ts` + test, `ProductEditorPage.tsx`; tests `publishState.test.ts`, `portalDownload.test.ts`; docs.

## Punto de continuación exacto
1. Ejecutar suites finales (Pao root/BFF/Commerce typecheck+tests+build, compose configs) y actualizar docs/commits.
2. Validación real en staging con `deploy-staging.sh` (primero `.env.staging` + credencial real en VPS) y checklist `CHECKLIST_GO_LIVE_PAO.md`.
3. No iniciar producción ni pagos/correos reales sin autorización explícita.

