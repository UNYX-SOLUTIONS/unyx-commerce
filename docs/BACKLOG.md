# Backlog de UNYX Commerce

Actualizado: 2026-01-02 (Fase 10D.1 — estabilización checkout y storefront Pao).
Referencia funcional: `docs/UNYX_Commerce_Documento_Maestro_v0.27.md`, `docs/FASE10D1_ESTABILIZACION_CHECKOUT.md`, `docs/FASE10D_DATAFAST_CHECKOUT.md`, `docs/PROGRESO_LANZAMIENTO_PAO.md`, `docs/MATRIZ_INCIDENCIAS_PAO_COMMERCE.md`.

## Fase 10D.1 — Estabilización checkout y storefront Pao (2026-01-02)

- [x] INC-33: `TAX_CONFIG_INVALID` en STAGING por doble suma del IVA incluido en `computeCartState` (precio 999 con IVA 15% incluido: impuesto 130, total correcto 999; el 13% observado era 130/999). Fuente única `commerce.tax.ts`; `computeCheckoutTaxBreakdown` valida contra ella; pruebas 999+130 incluido/exclusivo (1129 con 13%), tasa 0, 12%, exento, cantidades, descuento y redondeo. Sin cambio de configuración fiscal ni migración.
- [x] INC-34: imágenes de carrito/checkout relativas `/api/uploads/...`; BFF resuelve URLs en respuestas comerciales con `BFF_PUBLIC_MEDIA_BASE_URL`/origen Commerce (solo público `/api/uploads`/`/uploads`, sin proxy/SSRF/CORP); Nginx `/api/` 404 JSON evita fallback HTML; pruebas integración con imagen relativa y `/api/uploads` 404.
- [x] INC-35: allowlist segura de códigos funcionales Commerce en BFF (TAX_CONFIG_INVALID, CART_*, CHECKOUT_SESSION_*, PAYMENT_*, IDEMPOTENCY_*, etc.); desconocidos se degradan a UPSTREAM_* y logs internos con `upstreamCode` sanitizado; mensajes comprensibles en frontend.
- [x] INC-36: impuestos reales y etiqueta “(incluidos)”, sin “PDF digital · PDF digital”, placeholder de imagen consistente en carrito/checkout/pago/resultado, metadata HTML Pao sin “Propuesta comercial | UNYX Solutions”, preload hero para `/` y `/demo`.
- [x] INC-37: CMS Shop dinámico; eliminada solicitud `/pages/shop` que generaba 404; sin autocreación de contenido.
- [x] INC-38: auditada duplicidad inicial de cart; `ensureCart()` y `refreshCart` coalescen solicitudes concurrentes; BFF conserva sesión/carrito; sin borrar carritos.
- [x] Pruebas: Commerce `commerceCheckout.test` 9/9, `checkoutSession.test` 3/3, `datafastProvider.test` 6/6; backend typecheck/lint/build; frontend typecheck/lint/test 39/39/build. Pao typecheck/build, tests raíz 85/85, BFF 49/49 (integración Nginx+BFF 11/11), deploy 10/10. Migración nueva: ninguna.

## Fase 10D — Datafast, checkout y cierre del flujo comercial (2026-01-02)

- [x] Auditoría de Datafast en Luxviajes (solo lectura, sin modificar/copiar credenciales) y contrato documentado; arquitectura de pagos/checkout Commerce/Pao revisada.
- [x] Migración aditiva: `CheckoutSession`/`CheckoutSessionHistory`, `Payment.checkoutSessionId`, `Payment.orderId`/`PaymentEvent.orderId` opcionales; históricos preservados.
- [x] Datafast dentro del motor de pagos: adaptador multitenant, credenciales cifradas/enmascaradas/auditadas, rechazo PAN/CVV, bloqueo producción, timeout/reintento GET, verificación server-to-server y mapeo de estados sin inventar webhook; mocks `datafastProvider.test.ts`.
- [x] Checkout sin pedido previo: snapshot de productos/versiones digitales/imagen/impuestos configurables/comprador/facturación/términos; pago/attempt previos; pedido único solo tras `PAID` validado; consistencia en dos fases, idempotencia, outbox deduplicado y recuperación admin; pruebas `checkoutSession.test.ts`.
- [x] Admin Pagos/Transacciones/Conciliación con Datafast y pagos sin pedido (“Checkout sin pedido”), detalle saneado, endpoint de recuperación de sesiones aprobadas; bloqueo producción.
- [x] Pao BFF/frontend: sesiones de checkout Datafast con token en sesión BFF, widget oficial, estados procesando/aprobado/rechazado/pendiente/expirado, reintento, número de pedido solo confirmado, activación de cuenta, descargas; imágenes/impuestos/etiquetas/textos corregidos; tests Pao 84/84 y BFF 48/48 (integración Nginx+BFF 10/10).
- [x] Documentación: `FASE10D_DATAFAST_CHECKOUT.md`, `AUDITORIA_DATAFAST_LUXVIAJES.md`, `CONTRATO_PROVEEDOR_DATAFAST.md`, matriz INC-26..32 (reconciliada desde propuestas INC-41..47), maestro v0.26, checklist, BACKLOG, PROGRESO y DEPLOY. Luxviajes intacto; sin VPS/despliegue/cobros reales.
- [ ] Pendiente: credenciales Sandbox propias de Pao/Datafast, Sandbox real, pruebas DB/PostgreSQL de concurrencia y recuperación, E2E Playwright en VPS, resolución de reservas con hold vencido/pago tardío, incidencias CMS/MIME no críticas.

## Fase 10C — Correcciones derivadas de la validación real en staging (2026-01-02)

- [x] **INC-25 (integrado en 10C):** compra como invitado bloqueada por Nginx `limit_except GET` en `location /api/storefront/` (DEV y PROD); corregido a allowlist `GET HEAD POST PATCH DELETE OPTIONS` (PUT/TRACE/etc. siguen bloqueados), `X-Forwarded-Proto` preservado de Traefik con map + fallback, timeouts proxy/streaming 300s con `proxy_buffering off`, BFF crea carrito anónimo en POST directo, UX de confirmación/badge/doble envío/mensajes comprensibles/reintento CSRF/refresh tras login y sin referencias técnicas en fichas; pruebas de integración Nginx-config + proxy + BFF real (`nginxBff.integration.test.ts` 9, `cartFeedback.test.ts` 3); falta validación en VPS con Nginx real. INC-25 añadido a la matriz.
- [x] **INC-16:** CORP `same-origin` global de Helmet bloqueaba `/api/uploads` desde dominio Pao; `publicUploadsRouter` valida segmentos/scope, sirve únicamente visibilidad pública y añade `Cross-Origin-Resource-Policy: cross-origin` solo a multimedia pública exitosa (incluye 304); privados/errores/admin conservan `same-origin`; descarga digital con CORP explícito `same-origin`; pruebas `publicMediaCorp.test.ts` (6) con representaciones local/UNYX, traversal y aislamiento tenant/site. Sin CORS comodín ni desactivar Helmet/CORP.
- [x] **INC-20:** DEV no indexable independiente del CMS: Commerce fuerza `indexable=false`+`X-Robots-Tag` en no producción; BFF Pao fuerza `noindex`, canonical DEV y `X-Robots-Tag`, PRODUCTION respeta SEO publicado y normaliza canonical a `https://www.paobarzallo.com`; Nginx staging añade header/robots restrictivo/sin sitemap/meta robots; frontend aplica robots/canonical/favicon; pruebas Commerce/BFF/Nginx. `INC-21` documentado en `docs/CONTRATO_IDENTIDAD_CMS.md` (Pao) con consumo de logo/favicon/menús/footer/sociales/SEO sin rediseño.
- [x] **INC-19/INC-22:** Pao `deploy-common.sh` con reintentos HTTPS acotados (`HTTPS_VERIFY_TIMEOUT_SECONDS=180`, intervalo/probe configurables), clasificación TLS transitoria vs fallo permanente, sin curl inseguro, manejo explícito de primer despliegue y rollback; reconciliación atómica de registros `RECORD_TYPE=reconciliation`/`record_type=reconciliation` sin inventar fecha/versión previa ni rebuild/reinicio; verificación de proyecto/imágenes/health/ready/HTTPS/registros antes de no-op; pruebas shell `scripts/tests/deploy-common.test.sh` (10) incluyendo emisión tardía, timeout, DNS, rollback y reconciliación.
- [x] **INC-23:** Pao `AppErrorBoundary`, skeleton de carga, estados de error/vacío diferenciados, contador singular/plural, placeholder accesible de imagen ausente/fallida, sin fallback de imagen estática por defecto en Commerce y `ShopSection` con estado de carga; pruebas `shopPresentation.test.tsx`.
- [x] **INC-24:** página CMS `shop` opcional (solo 404/`UPSTREAM_NOT_FOUND`); 401/403/5xx/conexión no se ocultan; no hay productos estáticos fallback ni auto-publicación; contrato/procedimiento documentado y pruebas `usePaoPage.test.ts`.
- [x] **INC-18 se mantiene cerrada** (VPS 16/16/16, CONSISTENT; suite local 41/41). Documentación/matriz INC-01..24, BACKLOG y maestro v0.25 actualizados; rutas VPS documentadas como `/docker/unyx-storefronts/pao-barzallo/{dev,prod}`.

## Fase 10B rectificada — Pao independiente y limpieza selectiva de Commerce (2026-01-02)

- [x] Decisión definitiva: Headless Commerce con repositorios/despliegues independientes. Se cancela la centralización de Storefronts dentro de `unyx_commerce`; Pao Barzallo vive en `D:\Trabajos\_UNYX\luxviajes\pao-barzallo` (repo `UNYX-SOLUTIONS/pao-barzallo`, rama `main`).
- [x] Pao normalizado: contenido de `paola_luxviajes_demo/` movido a la raíz (frontend, `server/` BFF propio, `scripts/`, Dockerfiles, compose DEV/PROD, Nginx, lockfiles, env examples, `docs/`); `assets/` conservado sin cambios; sin `node_modules`/`dist`/`.deploy-pao`/`.env` reales versionados (artefactos antiguos respaldados y descartados).
- [x] Mejoras recuperadas de la centralización en Pao: `scripts/deploy-common.sh` con `check_capacity`, lock global de build, `.deployed-version` y `last.env` con `STOREFRONT`; `.gitignore` de `.deployed-version`; compose con contextos locales `./server` y `.`; BFF mantiene código Fase 10A (`@unyx/storefront-bff`) sin SDK ni paquete separado.
- [x] Commerce limpiado selectivamente: retirados `storefronts/pao-barzallo`, `packages/storefront-bff`, `deploy-storefront.sh`, `storefront.manifest.json`, docs/contrato de centralización y la línea `.deploy-pao/` de `.gitignore`; lockfile raíz restaurado sin el paquete retirado. Se conserva la Fase 10A consolidada y todo paquete/configuración preexistente.
- [x] INC-18 conservado y completado: imagen efectiva de Compose del backend resuelta por servicio (`docker compose config backend` + parser por sección), no por la primera imagen global (`postgres`); aplicado en `deploy.sh` y `_migrations.sh`; 3 pruebas de regresión nuevas y suite completa de scripts de despliegue ejecutada.
- [x] Validaciones Pao independiente: instalación congelada frontend y BFF, type-check, tests (frontend/raíz 57/57 incluyendo BFF; BFF 34/34), build frontend/BFF, compose DEV/PROD `config --quiet`, `bash -n`, contextos locales, escaneo de bundle sin secretos y sin referencias cruzadas a otros repositorios. `demos_unyx` intacto (`de3b9d5`).
- [x] Documentación actualizada: guías DEV/PROD independientes (`/docker/unyx-storefronts/pao-barzallo/dev`, `/docker/unyx-storefronts/pao-barzallo/prod`), reporte de rectificación, maestro v0.24, progreso/plan/matriz INC-01..18. Validación Docker/VPS real no ejecutada localmente.

## Fase 10A consolidada — MVP comercial Pao (implementado local, sin desplegar) (2026-01-02)

- [x] BFF extendido: sesiones server-side con cookie HttpOnly/Secure/SameSite=Lax, CSRF+Origin en mutaciones, rotación de sesión en login/logout, tokens de carrito/pedido/booking/descarga solo en sesión BFF; rutas explícitas para auth comprador, cuenta/perfil/password, carrito, checkout, pedidos, pagos Sandbox, descargas streaming, reservas/servicios/availability/holds/confirmación/mine/reschedule/cancel/ICS; sin proxy genérico.
- [x] Frontend Pao modo Commerce usando BFF: `api.ts`, `portalApi.ts`, `bookingApi.ts`, `PaoEcosystemProvider`, confirmaciones y cuenta; sin tokens sensibles en localStorage/sessionStorage ni query; flujos legacy bloqueados; descarga admin/comprador con streaming seguro.
- [x] INC-03 corregido: DTO admin de producto incluye `categories` derivado sin contaminar snapshot publicado; catálogo público mantiene `categoryIds` publicados.
- [x] INC-10 corregido: comparación canónica profunda (claves ordenadas, `categoryIds` normalizados) borrador vs `publishedData`.
- [x] INC-09 corregido: captura admin de precios en USD con conversión exacta a centavos (`utils/money.ts`, ProductEditor) y validación de inválidos.
- [x] INC-12 completado: `prepareBuyerGrantDownload` streaming a temporal con SHA-256, transacción Serializable, log y controller con headers privados/RFC5987; tests.
- [x] INC-17 validado: `BFF_TRUST_PROXY` solo IP/CIDR explícitos (rechaza hop-count/comodines), staging subnet privada 172.30.0.0/24, Nginx conserva XFF saneado por Traefik, tests de rate limiting por IP real y spoof izquierdo.
- [x] Infra DEV/PROD independiente: `docker-compose.production.yml`, `nginx.production.conf`, `.env.production.example`, `deploy-staging.sh`/`deploy-production.sh` + `scripts/deploy-common.sh` (check/status/help, flock, validaciones, build versionado, health/ready/HTTPS, rollback, logs sin secretos, guard producción); compose DEV/PROD `config --quiet` OK con env ficticio.
- [x] Documentación: `PLAN_LANZAMIENTO_PAO_BARZALLO.md`, `MATRIZ_INCIDENCIAS_PAO_COMMERCE.md`, `VALIDACION_MVP_PAO.md`, `PROGRESO_LANZAMIENTO_PAO.md`, `DEPLOY_STAGING_PAO.md`, `DEPLOY_PRODUCTION_PAO.md`, `CHECKLIST_GO_LIVE_PAO.md`, maestro v0.23, README/BACKLOG.
- [ ] Pendiente real/bloqueado: validación integral en staging con credenciales reales, PostgreSQL, UNYX Storage/R2, correo SMTP/Mailpit, Docker/Nginx/Traefik reales, navegador/Playwright, pagos Sandbox E2E y transferencia aprobada de contenido a PROD; no se conectó al VPS ni se modificó infraestructura/datos reales.

## Fase 10A.2 — implementado localmente, sin commit/push (pendiente aprobación) (2026-01-02)

- [x] BFF reusable Node.js + Fastify + TypeScript en `Paola Barzallo Luxviajes/paola_luxviajes_demo/server` con estructura config/plugins-like/clients/routes/schemas/services/security/utils, package y lockfile propios, Dockerfile multistage, tests con upstream HTTP simulado.
- [x] Cliente Commerce tipado: `x-storefront-key` inyectada solo server-side desde config, siteKey fijo, allowlist explícita de rutas, timeout/cancelación, reintentos solo GET transitorios, validación Zod de respuestas, errores HTTP relevantes preservados, correlación `X-Request-Id`, reescritura de URLs públicas `/api/uploads` y redacción de credenciales.
- [x] Endpoints BFF `/health`, `/ready` (validación real `getSite` con credencial), `/api/storefront/site`, `/pages/:slug`, `/menus/:location`, `/catalog` (filtros/paginación Commerce), `/catalog/categories`, `/catalog/featured`, `/catalog/products/:slug`, `/catalog/products/:slug/related`; sin proxy genérico, métodos mutables rechazados (405), query/params manipulados rechazados.
- [x] Seguridad BFF: validación config al inicio, rate limiting configurable 429+Retry-After, CORS restrictivo/Origin, headers seguridad, body limit, cache TTL+ETag/304 (errores 401/403/500 no se cachean), logs Pino redactados, trusted proxy explícito por IP/CIDR (`BFF_TRUST_PROXY` rechaza hop-count/comodines; staging `172.30.0.0/24`, Nginx conserva XFF saneado por Traefik para no agrupar compradores bajo IP interna), base para sesiones HttpOnly/Secure/SameSite/CSRF en `security/session.ts`.
- [x] Frontend Pao adaptado: `runtime.ts` (`commerce`/`demo`, `pao`/`commercial`), `bffClient.ts`, `PaoCatalogProvider` con estados loading/empty/error/auth/connection/unavailable y **sin fallback estático en Commerce**, detalle por endpoint con relacionados/precios `priceCents`/`compareAtCents`/`offer` del servidor, `formatPriceCents(999)=$9.99 USD`, ShopPage/Home/AdvisoryDetail sin fallbacks silenciosos, CMS vía BFF manteniendo contenido institucional hasta 10A.3.
- [x] Rutas staging: por defecto `/` web Pao y `/demo` redirige a `/`; landing comercial original conservada con `VITE_PAO_ROOT_MODE=commercial`; preview CMS y rutas existentes funcionando.
- [x] Flujos no migrados (carrito, checkout, portal, descargas, reservas) bloqueados explícitamente en modo integrado (`FEATURE_NOT_MIGRATED`) sin llamadas directas a Commerce ni credenciales; compatibilidad legacy solo con `VITE_LEGACY_DIRECT_COMMERCE=true`.
- [x] Infra staging independiente del sitio existente: `docker-compose.staging.yml` (`pao-barzallo-dev-frontend` + `pao-barzallo-dev-bff`), `Dockerfile.frontend`, `server/Dockerfile`, `nginx.staging.conf` (proxy same-origin `/api/storefront/`), red privada sin puertos BFF publicados, Traefik solo frontend, healthchecks, límites, usuario no root/read-only/no-new-privileges; `Dockerfile/nginx.conf/docker-compose.yml/deploy.sh` originales intactos.
- [x] Configuración sin secretos: `.env.staging.example`, `.env.example`, `server/.env.example`, `server/.env.staging.example`, variables frontend públicas (`VITE_BFF_BASE_URL=/api/storefront`) y server-side (`UNYX_STOREFRONT_KEY`, `BFF_SESSION_SECRET` en blanco); `.gitignore` cubre .env reales/node_modules/dist.
- [x] Validaciones locales: BFF typecheck/build/tests **26/26**; Pao typecheck/build OK; tests Pao **49/49** (incluye 26 BFF + 23 frontend: routing, BFF client, precios/modos, hero); bundle sin `x-storefront-key`/`UNYX_STOREFRONT_KEY`; `docker compose -f docker-compose.staging.yml config --quiet` OK con env ficticio.
- [ ] Pendiente real: docker build/up (daemon Docker no disponible), pruebas contra Commerce staging con credencial real y dominio `dev.pbarzallo.unyxsolutions.com`, validación visual/Playwright/responsive (sin navegador), revisión de rate limit tras proxy real. No se conectó al VPS ni se modificó infraestructura productiva.
- [x] Documentación: `FASE10A_2_STOREFRONT_BFF.md`, `VALIDACION_FASE10A_2.md`, `DEPLOY_STAGING_PAO.md`, `UNYX_STOREFRONT_BFF_REUTILIZACION.md`, README, BACKLOG, maestro v0.22 y nota en `DEPLOY.md` de Pao. Sin commit/push hasta aprobación.

## Fase 10A.1 — auditoría y planificación (2026-01-02, sin implementación)

- [x] Auditoría read-only de UNYX Commerce y del proyecto Pao Barzallo disponible (`demos_unyx/Paola Barzallo Luxviajes/paola_luxviajes_demo`; la ruta solicitada `demos_unyx/Paola Barzallo/paola` no existe en este workspace). Documentos generados: `FASE10A_1_AUDITORIA_PAO_BARZALLO.md`, `CONTRATO_API_STOREFRONT.md`, `MATRIZ_INTEGRACION_STRAPI_COMMERCE.md`, `ARQUITECTURA_INTEGRACION_STOREFRONT.md`, `PLAN_IMPLEMENTACION_FASE10.md`.
- [ ] Bloqueante de integración: Pao no envía `x-storefront-key`; con credencial Storefront activa las llamadas directas del navegador fallan 401. Requiere aprobación de BFF server-side (recomendado) o proxy temporal; Strapi real no disponible (no hay dependencias/archivos Strapi en el repo auditado).
- [ ] Aprobaciones pendientes: confirmar repo/ruta Pao y Strapi, arquitectura BFF, gestión secreto `UNYX_STOREFRONT_KEY`, dominio raíz de Pao (`/` vs `/demo`), modelo de sesión/CSRF y alcance 10A.2.
- [ ] Incidencia Commerce (detectada en pruebas reales de staging): la categoría seleccionada persiste al reabrir el producto pero no aparece en el listado de productos; verificar persistencia de `categoryIds` en versión publicada (`publishedData`) y publicación/visibilidad de `ProductCategory`. No corregida en 10A.1. **Auditoría 10A.2:** el backend `productSnapshot()` devuelve `categoryIds` pero no `categories`, y `ProductsPage.tsx` consume `p.categories?.map(...)` → la columna admin siempre queda "—"; el editor usa `categoryIds` (por eso persiste). La respuesta pública del catálogo sí usa `categoryIds` del snapshot publicado filtrados contra categorías PUBLISHED/visibles; si la categoría no está publicada o falta en `publishedData`, no aparece en catálogo público/filtros. Corrección independiente recomendada en Commerce (DTO admin o UI), sin workaround en BFF.
- [ ] Incidencia Commerce: el editor puede mostrar «cambios sin publicar» después de publicar un producto; revisar detección de diferencias borrador vs `publishedData` (campos derivados, timestamps/hash). No corregida en 10A.1.
- [ ] Incidencia Commerce (UX/backlog): campos monetarios administrativos usan centavos; evaluar UI en dólares con 2 decimales y conversión segura a enteros en backend/DB sin flotantes. No corregida en 10A.1.
- [ ] Funcionalidades Commerce ausentes verificadas para etapas futuras: cupones (sin modelo/rutas), notificaciones Storefront (solo outbox/correo), newsletter/suscripción pública, endpoint de precios/globales/tema independiente, streaming de descarga del comprador (admin ya streaming), SEO aplicado en Pao (datos existen en Commerce).
- [ ] Plan posterior (no iniciado, requiere aprobación explícita): 10A.2 conexión segura/catálogo, 10A.3 CMS/contenido dinámico, 10A.4 carrito/checkout/pagos sandbox, 10A.5 cuenta/descargas, 10A.6 asesorías/reservas, 10A.7 validación staging, 10B producción.

## Fase 9B.4 — implementado en repositorio/local (2026-01-02)

- [x] Causa raíz confirmada: botón «Descargar (admin)» era un `<a href=...&token=<JWT>>` que navegaba sin `Authorization`; `requireAuth` solo acepta Bearer y respondía 401, además de exponer JWT en URL/logs/Referer.
- [x] Descarga administrativa segura: cliente axios autenticado con `Authorization: Bearer`, `responseType: blob`, `AbortSignal`, progreso real y timeout separado (`VITE_DOWNLOAD_TIMEOUT_MS`); backend valida auth/audiencia/sessionVersion/rol/módulo/tenant/site/producto/asset; streaming local/UNYX/S3 a temporal `0700/0600` con SHA-256 verificado y cleanup; `Content-Type` real por bytes; `Content-Disposition` RFC 5987; `Content-Length`; `Cache-Control: private, no-store`; `Pragma: no-cache`; `nosniff`; `Referrer-Policy: no-referrer`; `X-Download-Kind: admin`; errores antes de headers (nunca JSON/HTML como PDF); botón frontend con progreso, cancelación, sin clics duplicados y descarga vía Blob/Object URL liberada.
- [x] Tokens y logs: `requireAuth` rechaza JWT en query (`401 TOKEN_IN_QUERY_NOT_ALLOWED`), Bearer estricto, `aud=admin` obligatoria; `publicDownloadIcs` rechaza JWT en `query.token` (mantiene tokens opacos/headers); `AdminAccessAcceptPage` retira token de URL con `history.replaceState`; `redactSensitiveText`/`sanitizeRequestUrl` en logger Pino, errorHandler, 404 y mensajes; Pino redacta headers de tokens/API keys; Nginx `unyx_safe` (`apps/frontend/nginx-logging.conf` + Dockerfile) oculta query sensible y omite Referer/Authorization; `Referrer-Policy: no-referrer`; `infrastructure/nginx` actualizado como referencia.
- [x] Aislamiento multitenant: asset consultado por `id+productId+tenantId+siteId`, scope vía `resolveSiteScope`, Storage del sitio propietario, pruebas de tenant/sitio/producto ajenos y admin sin permiso (403/404); privados sin ruta pública/Storefront.
- [x] Comprador: motor existente revisado sin duplicar (grant tras pago confirmado, token opaco hasheado/expirable/revocable, límites null/0/N, días null/0/N, versión adquirida, checksum, transacción Serializable con reintento P2034, log); descarga admin no consume límites; headers privados mejorados y MIME real.
- [x] Pruebas: backend typecheck/lint/build OK; no-DB **160/164** (4 fallas por PostgreSQL local ausente); nuevas 9B.4 **37/37**; frontend **36/36** + typecheck/lint/build OK; streaming sintético 19 KB/7.5 MB/25 MB/100 MB verificado SHA-256; `bash -n` y `validate-env.sh` con `VITE_DOWNLOAD_TIMEOUT_MS` OK. Sin migraciones Prisma nuevas.
- [ ] Pendiente real/bloqueado: descargas HTTP E2E a través de Nginx/Traefik, UNYX Storage/R2 real (19 KB/7.5 MB/25 MB/100 MB), API Key sin permiso real, PostgreSQL/E2E compra sandbox y concurrencia real, validación visual en navegador y staging/VPS. No se conectó al VPS ni se tocó UNYX Storage/DNS/Traefik/credenciales/datos reales.
- [x] Documentación: `FASE9B_4_SEGURIDAD_DESCARGAS_DIGITALES.md`, `VALIDACION_FASE9B_4.md`, `UNYX_Commerce_Documento_Maestro_v0.21.md`, README, BACKLOG, `COMMERCE_ENTREGA_DIGITAL.md`, `PROTECCION_ARCHIVOS_DIGITALES.md`, `STORAGE_MULTITENANT.md`, `INTEGRACION_UNYX_STORAGE.md` y guías de despliegue.

## Fase 9B.3 — implementado en repositorio/local (2027-01-01)

- [x] Causa raíz reproducida y documentada: `load_env_file` en `migrate.sh` sobrescribía `UNYX_COMMERCE_IMAGE_TAG` exportado por `deploy.sh` con el tag antiguo de `.env.staging`; `docker compose run` migraba con la imagen anterior (15 migraciones), reportaba `APPLIED=no` y `deploy.sh` actualizaba servicios con la imagen nueva (16) registrando éxito falso.
- [x] `_migrations.sh`: inventarios de solo lectura por nombre+checksum SHA-256 de repositorio, imagen objetivo (`docker run --entrypoint node` explícito) y `_prisma_migrations` (`psql` dentro del contenedor PostgreSQL); evaluación de tres fuentes con estados `CONSISTENT/PENDING_MIGRATIONS/IMAGE_MISMATCH/MIGRATION_FAILED/SCHEMA_INCONSISTENT/UNVERIFIED`; validación de imagen objetivo vs imagen efectiva de Compose; comparación exacta de nombres, checksums, fallidas, revertidas, duplicadas y orden.
- [x] `migrate.sh`: captura y restaura el tag objetivo antes/después de `load_env_file`; todas las operaciones (`prisma migrate status`, `prisma migrate deploy`, verificación posterior, restauración) usan explícitamente la imagen objetivo; aborta si la imagen no existe o Compose resuelve otra; exige A=B antes de migrar, cruza inventario con `migrate status`, verifica A=B=C tras migrar y solo escribe `APPLIED=yes`/`STATE=CONSISTENT` tras verificación completa; mantiene compatibilidad standalone y `MIGRATION_IMAGE_TAG`/`UNYX_COMMERCE_IMAGE_TAG`.
- [x] `deploy.sh`: pasa explícitamente `MIGRATION_IMAGE_TAG` y `UNYX_COMMERCE_IMAGE_TAG`; exige `STATE=CONSISTENT`; el no-op exige esquema consistente y, si el commit ya está desplegado con migraciones pendientes/inconsistencia recuperable, ejecuta respaldo verificado + reconciliación segura (sin SQL manual ni flags extraordinarios); reanudación tardía también exige consistencia; registra `migration_state`, `migrations_expected`, `migrations_applied_count` en `.deployed-version`.
- [x] Diagnóstico solo lectura en `deploy.sh --check` y `--status`: commit objetivo/desplegado, imagen objetivo/efectiva/en ejecución, migraciones repo/imagen/PostgreSQL, pendientes por nombre, inconsistencias y estado de consistencia; si la imagen objetivo no existe lo reporta sin compilarla.
- [x] Pruebas de regresión: 12 nuevas (total **38/38** aprobadas): 15→16 con tag nuevo, tag explícito no sobrescrito por `.env`, mismatch repo/imagen, mismatch Compose, commit desplegado con pendiente reconciliado, despliegue sin migraciones nuevas, historial fallido, post-verificación parcial, PostgreSQL inaccesible, historial divergente por checksum, diagnóstico `--status`/`--check`, imagen objetivo ausente; además idempotencia real tras reconciliación y conservación de respaldo/secretos/datos.
- [ ] Validación Docker/PostgreSQL/VPS real pendiente: daemon Docker y PostgreSQL no disponibles en local; no se conectó al VPS. El administrador debe ejecutar `git pull && bash deploy.sh` para recuperar staging y verificar `PENDING_MIGRATIONS → APPLIED=yes (16/16) → CONSISTENT`, luego `--status` y segunda ejecución no-op.
- [x] Documentación: `FASE9B_3_CONSISTENCIA_MIGRACIONES.md`, `VALIDACION_FASE9B_3.md`, README, guías de despliegue, BACKLOG y maestro v0.20.

## Fase 9B.2 — implementado en repositorio/local (2027-01-01)

- [x] FIX-01: Content-Type por firma binaria real (WebP/JPEG/PNG/GIF/PDF), representación optimizada por defecto con fallback a original, `Content-Length`/`ETag`/304/`Cache-Control`/`nosniff`; URLs `.jpg` existentes compatibles; pruebas unitarias.
- [x] FIX-02: metadatos de optimización en `MediaAssetDto` y UI (original/optimizado peso+dims+MIME, % transferencia, espacio físico, proveedor, estado, original conservado, fallback/motivo); compatibilidad local sin metadatos; pruebas unitarias.
- [x] FIX-03: utilidad única `slug.ts` + `SlugField` reutilizable (generación en tiempo real, acentos/símbolos, edición manual, regenerar, conflicto de ámbito, sin sobrescribir existentes) aplicada a clientes, sitios, productos, categorías y páginas; validación backend definitiva.
- [x] FIX-04: `CategoryMultiSelect` con búsqueda, selección múltiple, chips, carga, vacío explicativo, creación rápida con slug/publicación, refresco sin perder formulario y persistencia en borrador/publicado; aislamiento backend por tenant/site.
- [x] FIX-05: `StorageDeletionJob` + flujo intención → remoto → local con estados `PENDING/REMOTE_DELETED/COMPLETED/FAILED`, auditoría, conservación de referencia local si Storage rechaza, errores reales 401/403/404/429/5xx/timeout, reintentos idempotentes y reemplazo seguro; migración `20270101230000_phase9b2_storage_consistency_upload_limits`.
- [x] FIX-06: política digital efectiva (producto → asset → default), UI real sin “futuro”, límites/expiración backend ya vigentes, descarga admin no consume límite, bloqueo de versiones con grants/producto publicado, upload idempotente; pruebas unitarias de política/validación; E2E pendiente de PostgreSQL.
- [x] FIX-07: causa raíz documentada (timeout global axios 15 s + timeout backend→Storage 15 s; Nginx/Traefik no eran la causa), timeouts separados/configurables, `diskStorage` temporal, límites por sitio multimedia 15 MB / PDF 100 MB / otros 15 MB, validación de límite exacto y contrato Storage; pruebas unitarias y pendiente matriz real de PDFs.
- [x] FIX-08: `UploadProgress` reutilizable con progreso real (`onUploadProgress`), bytes/%, estados preparando/subiendo/procesando/verificando/completado/cancelado/error, cancelar y reintentar en Multimedia, reemplazo y Archivo digital.
- [x] FIX-09: timeout de subida separado (configurable `VITE_UPLOAD_TIMEOUT_MS`), AbortController, limpieza de temporales, reintento con verificación de estado incierto y backend idempotente por checksum; compensación recuperable si falla persistencia tras subida remota.
- [x] FIX-10: mensajes específicos con límite/causa/correlación (`X-Request-Id`/`X-Correlation-Id`, `[Ref: ...]`), mapeo 401/403/413/429/5xx/timeout/integridad/persistencia, saneamiento de mensajes remotos y logs sin secretos.
- [x] FIX-11: reconciliación dry-run filtrable por visibilidad/tipo (referencias sin objeto, legacy local, objeto remoto ausente, huérfanos candidatos sin borrado automático, eliminaciones pendientes/fallidas, cargas incompletas, checksums, versiones inconsistentes), historial, acción explícita auditada `retry_deletion` solo superadmin y UI en Almacenamiento; limitación documentada: UNYX Storage no expone listado remoto completo.
- [x] Validaciones: backend typecheck/lint/build/prisma validate/generate OK; backend unitarias **123/123** no-DB (incluye 28 casos nuevos Fase 9B.2); suite completa 123/153 con 30 fallas por PostgreSQL local ausente; frontend typecheck/lint/build OK; frontend **30/30**; `envTemplates` 4/4.
- [ ] Pendiente/bloqueado: ejecución Docker real, migración sobre PostgreSQL, matriz real PDFs 19 KB–100 MB, E2E flujo comercial digital, validación con UNYX Storage/R2 real, Playwright y validación visual en staging/VPS. No se conectó al VPS ni se modificó producción.
- [x] Documentación: `FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md`, `VALIDACION_FASE9B_2.md`, `STORAGE_MULTITENANT.md`, `COMMERCE_ENTREGA_DIGITAL.md`, `PROTECCION_ARCHIVOS_DIGITALES.md`, `INTEGRACION_UNYX_STORAGE.md`, guías de despliegue, README, BACKLOG y maestro v0.19.

## Fase 9B.1 — completado en repositorio/local (2027-01-01)

- [x] `deploy.sh` en la raíz como punto único de actualización: `cd /docker/unyx-commerce && git pull && bash deploy.sh`; no ejecuta `git pull`, usa `.env.staging` por defecto y permite `--env`/`--env-file`.
- [x] Preflight: variables sin mostrar secretos, `docker compose config`, daemon Docker, disco/memoria, red Traefik, volúmenes reales, contenedores/PostgreSQL healthy, `flock`, commit objetivo y versión anterior (`.deployed-version` o último respaldo).
- [x] Respaldo automático atómico con PostgreSQL + multimedia + privados + configuración de recuperación `700/600`; verificación SHA-256, catálogo PostgreSQL, tar y coincidencia de volúmenes reales; reutilización de respaldo reciente verificado para evitar duplicados; limpieza de respaldo incompleto.
- [x] Build secuencial backend → frontend con etiqueta única `rel-<commit>-<timestamp>`; worker reutiliza imagen backend; imágenes y `docker-compose.yml` anteriores preservados; servicios no se detienen durante build; runtime sin pnpm.
- [x] `migrate.sh` corregido: distingue migraciones pendientes (código 1 de `prisma migrate status`) de errores de conexión, divergencia o migración fallida; detiene backend/worker solo si hay pendientes; `migrate deploy` + verificación posterior; sin seed/bootstrap/reset/db push.
- [x] Actualización solo de backend/worker/frontend conservando PostgreSQL, volúmenes, redes y Traefik; healthchecks con timeout configurable, 4 contenedores healthy, API health/readiness, heartbeat worker y HTTPS frontend/API antes de registrar versión.
- [x] Recuperación por etapa: preflight/respaldo/build no dañan versión previa; migraciones detienen y conservan evidencias; fallo de arranque hace rollback automático solo con Compose preservado y sin migraciones nuevas; nunca revierte migraciones ni restaura bases automáticamente.
- [x] Idempotencia: despliegue repetido sin cambios informa no-op; estado `.deploy/` permite reanudar fallos tempranos, completa registro si la versión objetivo ya quedó healthy y bloquea con recuperación si se interrumpió en migraciones/arranque.
- [x] UX y auditoría: progreso `[01/10]..[10/10]`, sin confirmaciones para staging, autorización explícita para producción (`--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY`), logs `logs/deploys/` sin secretos con duración/commit/etiquetas/respaldo/resultado, comandos `--check`, `--status`, `--help`.
- [x] Pruebas automatizadas: **26/26** escenarios aprobados con Docker/git/curl/flock simulados (migraciones pendientes, respaldo inválido dump/tar/catálogo, build fallido, unhealthy con/sin migraciones, despliegue repetido, reanudación, rollback con Compose preservado, HTTPS externo, producción, lock) y `bash -n` de todos los scripts.
- [ ] Ejecución real con daemon Docker/VPS pendiente: en esta máquina el CLI Docker existe pero el daemon no está disponible; no se conectó al VPS. Aplicar en `/docker/unyx-commerce` con `git pull && bash deploy.sh --check && bash deploy.sh` cuando el operador lo autorice.
- [x] Documentación actualizada: README, `FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`, `INSTALACION_Y_ACTUALIZACIONES.md`, `DESPLIEGUE_VPS_UNYX_COMMERCE.md`, `DESPLIEGUE_STAGING.md`, `DESPLIEGUE_DOCKER_VPS.md`, `APROVISIONAMIENTO_NUEVOS_CLIENTES.md`, `BACKUP_Y_RECUPERACION.md`, BACKLOG y documento maestro v0.18.

## Fase 9B — completado en repositorio/local (2026-12-31)

- [x] Migración `20261231233000_phase9b_multitenant_provisioning` (datos de cliente, sitio, `SiteModuleConfig`, `AdminAccessToken`, `StorefrontCredential`, auditoría ampliada, dominio único y estado `SUSPENDED`).
- [x] CRUD de clientes desde panel con alta/edición, búsqueda/filtro, fecha de creación, sitios/administradores, dashboard, suspensión/activación con confirmación y auditoría; sin eliminación física.
- [x] Gestión de sitios por cliente: nombre/slug/dominio único, orígenes, locale/moneda/zona, entorno, estado y perfiles modulares (6 perfiles) con validación de dependencias.
- [x] Aplicación real de módulos en backend (middleware admin/Storefront, tipo de producto, entrega digital, catálogo) y frontend (navegación, `ModuleRoute`, estados bloqueados).
- [x] Invitación/activación/desactivación/reset de administradores con enlace manual de un solo uso, política de contraseña, `sessionVersion`, auditoría y sin contraseñas predeterminadas ni correos simulados.
- [x] Credenciales Storefront por sitio con identificador público, clave privada mostrada una vez y hasheada, header `x-storefront-key`, orígenes permitidos, rotación y revocación; aislamiento entre tenants.
- [x] Integración de almacenamiento desde gestión del sitio (enlace a configuración existente por sitio) y auditoría `STORAGE_CONFIG_UPDATED`.
- [x] Asistente: distingue incorporación A (cliente/sitio) de configuración funcional B; estados vacíos Crear primer cliente / Crear primer sitio; mensaje genérico CMS corregido; 17 controles adaptados a módulos; selector superior actualizado.
- [x] Validación: backend 125/125, frontend 24/24, Pao 12/12, type-check/lint/build/prisma validate; flujo limpio 16 pasos en base temporal sin seed con compra digital Sandbox y reservas Sandbox 19/19; evidencias en `docs/evidence/phase9b/`.
- [ ] Ejecutar E2E Playwright (spec/config creados; `@playwright/test`/Chromium no disponibles en esta máquina; no aprobado).
- [ ] Aplicar actualización en `/docker/unyx-commerce` mediante `git pull && bash deploy.sh` (no ejecutado desde local; el flujo automatizado de Fase 9B.1 queda documentado en `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`).
- [ ] Probar UNYX Storage/Datafast/SMTP reales con credenciales/proyecto de pruebas; no se crearon proyectos ni se escribió en productivos.
- [ ] Revisión visual responsive/modo oscuro con navegador cuando Playwright esté disponible.

## Fase 9A.2 — completado en repositorio/local (2026-12-31)

- [x] Worker recibe `CORS_ORIGIN` y variables comunes vía ancla `x-app-env`; test audita todas las claves de `env.ts`.
- [x] Lectura segura de `.env` sin `source`/`eval` (`_env.sh`) y validador `validate-env.sh` sin imprimir secretos.
- [x] Runtime sin pnpm/Corepack interactivo: backend/worker/migraciones/CLIs/healthchecks con Node directo; `seed.sh` manual bloqueado en producción.
- [x] Bootstrap SUPER_ADMIN y reset administrativo con TTY, entrada oculta con confirmación, política 12–72 bytes, verificación bcrypt, auditoría e idempotencia; `--check`.
- [x] `users.sessionVersion` + `sv` en JWT; reset invalida sesiones previas; `admin_audit_logs`.
- [x] Instalador reanudable sin seed; actualización Git con respaldo, `CONFIRM_UPDATE=APPLY`, tag para rollback, migración controlada y healthchecks; documentación y secuencia manual VPS.
- [x] Pruebas local: backend 120/120, frontend 24/24, Pao 12/12, type-check, lint, build y `prisma validate` aprobados.

## Pendiente / bloqueado

- [ ] Validación Docker/VPS real (daemon Docker no disponible en local y sin acceso autorizado al VPS): `compose config`, build, up, migraciones, healthchecks, persistencia, restauración, Traefik/staging y ejecución real de `deploy.sh`.
- [ ] Actualizar `/docker/unyx-commerce` conciliando el `docker-compose.yml` editado manualmente; verificar worker sin crash-loop y login SUPER_ADMIN.
- [ ] E2E A–F en staging con dominios reales y evidencias; UNYX Storage/R2 y Datafast reales; SMTP real.
- [ ] Producción: no habilitar sin autorización y validación completa.

## Completado histórico

- UC-01/UC-02: base técnica, monorepo, Docker validado en ejecución real,
  PostgreSQL/Prisma, migraciones, seed, persistencia tras reinicio y primera
  entrega (login, dashboards, clientes, selector).
- UC-03 (parcial): tenancy `Tenant`/`Site`, roles `SUPER_ADMIN`/`CLIENT_ADMIN`,
  aislamiento backend probado con dos clientes de prueba; pendientes
  Membership/Domain y roles granulares.
- UC-04 (base): biblioteca multimedia por cliente/sitio, subida validada, alt
  text, dimensiones, reemplazo, referencias y protección de borrado;
  pendientes recorte/S3/derivados.
- UC-05 (Hero): registro de bloques, editor de tres paneles con vista previa del
  renderer real de Pao, borrador, publicación, historial y restauración;
  `decorativeStar` agregado; resto de bloques pendiente.
- Identidad visual y Menús implementados y validados en API real.
- UC-06 (parcial, Hero): Hero del frontend de Pao (`/demo`) conectado al
  Storefront en entorno local/pruebas, sin rediseño; importados valores y WebP
  originales; caché local + ETag/304 + respaldo ante fallos; publicación visible
  sin recompilar y restauración probadas. Resto de secciones sin conectar.
- Storefront: ETag condicional con 304, `Cache-Control` de revalidación,
  exclusión de secciones ocultas y orden por posición.
- Entorno: corregido paso de `SEED_*` al contenedor de seed en Docker Compose.
- Fase 4: landing completa de Pao en CMS (6 bloques), header/footer/SEO globales versionados, tema con borrador/publicación/historial, páginas legales con Markdown aprobado, páginas editoriales pageIntro, importación idempotente de imágenes y respaldo dev. Ver `docs/VALIDACION_CMS_COMPLETO_PAO.md`.
- Editor CMS — vista previa fiel: viewport virtual por dispositivo (1440×900,
  768×1024, 390×844; configurable por renderer), escala proporcional fit,
  controles de zoom/ajuste/ampliado, paneles contraíbles, selección por clic
  mediante `postMessage`, bloqueo de navegación, actualización en vivo sin
  recargar el iframe y renderer genérico por registro. Validado contra la página
  pública en escritorio/tablet/móvil; detalle en `docs/PREVIEW_EDITOR_CMS.md`.
- Editor CMS: publicación directa transaccional con modal reutilizado,
  guardado automático de cambios locales, reutilización de revisiones sin
  duplicar, publicación idempotente, detección de conflictos de versión,
  estados del editor, bloqueo durante operaciones y manejo de errores de
  validación/publicación. Guardar borrador se mantiene independiente. Validado
  en Docker/API/UI y documentado en `docs/PUBLICACION_DIRECTA_CMS.md`.

## Próximas prioridades CMS (H2)

| ID | Tarea | Prioridad |
|---|---|---|
| CMS-01 | Bloques registrados restantes y adaptadores reales en Pao: Header/navegación, Sobre mí, Cinta de marca, Asesorías destacadas, Pasos, Shop destacado, Galería, Newsletter/contacto, FAQ, Footer | P0/P1 |
| CMS-02 | Vista previa de una revisión histórica sin restaurarla y comparación de versiones | P1 |
| CMS-03 | Borrador/publicación para menús (hoy se publican al guardar) | P1 |
| CMS-04 | Almacenamiento S3/MinIO y URLs firmadas/optimización de imágenes | P1 |
| CMS-05 | Recorte de imágenes en el panel y generación de miniaturas derivadas | P1 |
| CMS-06 | Plantillas de página aprobadas y duplicado controlado de secciones | P1 |
| CMS-07 | Vista previa pública con enlace temporal no indexable (token firmado) | P1 |
| CMS-08 | SEO editable por página (metadatos, Open Graph) | P1 |
| CMS-09 | Roles Editor CMS / Operador comercial / Gestor reservas y permisos por recurso | P1 |
| CMS-10 | Auditoría detallada de cambios (AuditLog) y outbox `page.published` | P1 |
| CMS-11 | RLS de PostgreSQL como defensa adicional y pruebas de contexto | P1 |
| CMS-12 | Multidioma y programación editorial | P2 |
| CMS-13 | SDK público tipado (`packages/storefront-sdk`) reutilizable para las restantes secciones de Pao y futuros sitios | P1 |
| CMS-14 | Pruebas E2E automatizadas en CI (Playwright) y comparación visual desktop/mobile de todas las secciones | P1 |
| CMS-15 | Publicación en staging con dominio/subdominio de pruebas y checklist de promoción a producción | P1 |

## Hitos posteriores (fuera de esta fase)

- **UC-07/08**: catálogo dinámico, categorías, productos digitales/reservables
  (precios en centavos, estados, recomendaciones) y filtros del Shop.
- **UC-09 a UC-11**: carrito, checkout, pedidos, pago sandbox, descargas
  privadas y correo.
- **UC-12/13**: calendario, disponibilidad, bloqueos y reservas.
- **UC-14/15**: pedidos/clientes/reservas/reportes, auditoría, backups y
  restauración probada.
- **Gestión**: notificaciones, reportes, integraciones, usuarios y permisos
  definitivos, configuración general de plataforma.
- **Restricciones vigentes**: sin pasarelas de pago reales, sin checkout, sin
  reservas y sin conectar la web pública de producción.

## Fase 5 — Catálogo comercial
- Implementado: catálogo multicliente (DIGITAL/PHYSICAL/SERVICE/BOOKABLE_SERVICE), categorías con árbol y protección de borrado, precios en centavos, disponibilidad separada del estado editorial, archivos digitales privados versionados, API admin y Storefront con ETag/304, seed idempotente Pao (3 guías, 2 servicios reservables, 4 visas sin precio inventado, 2 próximamente), integración Shop/ProductPage/Recomendaciones/landing y prueba de actualización de precio.
- Pendiente: selección visual de productos en inspectores CMS, restauración visual de globales/tema, carrito, checkout, pagos, pedidos, entrega de archivos, reservas y envíos.

## Fase 5.1 — Consolidación Comercio
- Implementado: ProductSelector reutilizable e integración en inspectores CMS (advisory/shop) y relacionados, productId estable con migración compatible, auditoría publishedData y publicación transaccional, contrato evaluateProductOffer, archivos privados fuera del estático con validación magic/checksum/protección de versiones, estados de frescura en PaoCatalogProvider, restauración de globales en UI, pruebas backend/frontend.
- Pendiente: restauración visual de tema en UI, selector de categorías si se requiere, checkout/carrito/pedidos/pagos, reservas y pruebas E2E completas del selector.

## Fase 6 — Motor comercial
- Implementado: Customer, Cart/CartItem invitado y cliente, checkout transaccional e idempotente, Order/OrderItem snapshot histórico, OrderStatusHistory/OrderEvent, secuencia atómica, cálculo fiscal configurable con bloqueo por configuración incompleta, APIs públicas y admin, pantallas admin Clientes/Pedidos/Detalle, integración carrito/checkout/confirmación en Pao, pruebas unitarias y funcionales.
- Pendiente: pasarelas de pago/webhooks, entrega digital, verificación/recuperación por correo y UI cuentas cliente, reservas, cupones, envíos, facturación, carga de PDFs definitivos y tarifa fiscal confirmada para guías Pao.

## Fase 7A — Motor de pagos
- Implementado: modelos de pagos/config/historial/conciliación/webhooks/outbox, adaptador Sandbox local, cifrado AES-GCM de credenciales y máscara, estados y transiciones, creación idempotente de pagos, webhooks firmados con deduplicación y protección de regresiones, conciliación por consulta, integración transaccional con pedidos/outbox PAYMENT_CONFIRMED, indicadores separados por entorno/moneda, UI Pagos (Transacciones/Métodos/Conciliación/Detalle), pruebas.
- Pendiente: adaptadores reales Datafast/Bendo/Nuvei, credenciales reales/producción, reembolsos, consumo outbox/entrega digital Fase 7B, notificaciones, roles financieros granulares.

## Fase 7B — Entrega digital y notificaciones
- Implementado: DownloadGrant/Token/Log/Fulfillment/Event, worker outbox persistente con lease/backoff, revalidación de pago/versión/checksum, descarga segura con límites atómicos y enlaces regenerables, versionado histórico, plantillas de correo versionadas con preview/publicación/restauración, SMTP Sandbox Mailpit, reglas/automatizaciones, historial de envíos, verificación/reset de cuentas, portal Pao de pedidos/descargas, administración de entrega en detalle de pedido.
- Pendiente: proveedores SMTP reales/SPF-DKIM-DMARC, consumo/entrega de guías Pao definitivas, perfil Pao real y UI cambio de contraseña enlazada, reservas, reembolsos/contracargos reales, seguimiento de aperturas, más pruebas unitarias de worker/fulfillment.

## Fase 8 — Servicios, Disponibilidad, Calendario y Reservas
- Implementado: motor de reservas genérico (servicios, recursos, horarios, reglas, excepciones, holds, preguntas/respuestas, historial/eventos/recordatorios), disponibilidad con zonas horarias IANA/UTC y DST, exclusión de solapamientos en PostgreSQL, checkout de reserva integrado a pedidos/pagos/outbox/worker, confirmación por pago verificado, pagos tardíos/conflictos con `PENDING_RESOLUTION` y conciliación, reprogramación/cancelación, enlace manual de reunión, ICS, panel admin Servicios/Disponibilidad/Calendario, portal Mis asesorías y Mi perfil real de Pao, notificaciones de reservas y recordatorios, seed de configuración Pao y servicio ficticio de validación.
- Pendiente: Fase 7C (pasarela real y credenciales oficiales), proveedores externos de reunión, sincronización bidireccional de calendarios, reembolsos reales/autorizados, capacidad >1, carritos mixtos de asesorías + digitales, expedientes migratorios/archivos sensibles, validación en contenedores Docker en host con Docker disponible (en este entorno se validó con PostgreSQL real local y Mailpit), capturas visuales automatizadas adicionales.

## Fase 8.1 — Consolidación y preparación
- Implementado: ocupación unificada Booking/Hold, CMS consolidado y preview por página, asistente de configuración, diagnóstico de worker, hardening JWT/scopes, flujo digital Pao real, compose dev/prod/Traefik, scripts de respaldo/restauración, E2E A–F.
- Pendiente: validación Docker/VPS real (sin Docker en este host), Fase 7C pasarela real, SMTP productivo, proveedores de reunión, calendarios bidireccionales, reembolsos reales, capacidad >1, carritos mixtos.

## Fase 9A — Infraestructura y staging
- Implementado: separación de entornos, Traefik/dominios, storage abstraído local/S3/UNYX futuro, observabilidad y panel superadmin, heartbeat worker, hardening de logs/health, preparación Datafast, compose dev/base y scripts de respaldo reforzados.
- Pendiente/bloqueado: validación Docker/VPS real (sin Docker en host actual), despliegue staging autorizado, DNS/TLS, pg_dump/restore en Docker, Fase 7C/Datafast, SMTP real, credenciales S3.

## Fase 9A.1 — UNYX Storage y validación de infraestructura
- Implementado: adaptador UNYX Storage según contrato real, configuración cifrada por sitio, StorageObject multitenant, panel Almacenamiento, migración dry-run/run/rollback.
- Bloqueado/pendiente: validación Docker real (sin Docker/WSL2 en host actual), pruebas contra UNYX Storage/R2 reales (sin URL/API Key/proyecto de pruebas autorizado), staging/VPS/DNS.

## Fase preparación despliegue VPS (2026-12-31)
- Preparado: dominios definitivos dev/prod, compose con red Traefik externa y prefijos por instancia, scripts preflight/install/update/secrets, bootstrap seguro superadmin, seed sin usuarios por defecto fuera de desarrollo, plantillas Pao dev/prod, docs de despliegue/instalación/validación real.
- Pendiente/bloqueado: autorización de despliegue/DNS/Traefik, inspección SSH (sin acceso configurado), host Docker autorizado, proyecto/API Key de pruebas UNYX Storage; no producción.

