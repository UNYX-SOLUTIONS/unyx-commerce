# PLAN DE IMPLEMENTACIÓN FASE 10 — Integración Pao Barzallo + UNYX Commerce

**Fecha:** 2026-01-02  
**Estado:** planificación para aprobación; **no iniciar 10A.2 sin autorización explícita**.  
**Referencias:** `FASE10A_1_AUDITORIA_PAO_BARZALLO.md`, `CONTRATO_API_STOREFRONT.md`, `MATRIZ_INTEGRACION_STRAPI_COMMERCE.md`, `ARQUITECTURA_INTEGRACION_STOREFRONT.md`.

## 0. Condiciones previas y decisiones abiertas
- Confirmar que el proyecto auditado (`demos_unyx/Paola Barzallo Luxviajes/paola_luxviajes_demo`) es el objetivo correcto y si existe un repositorio Strapi aparte en `demos_unyx/Paola Barzallo/paola`.
- Aprobar BFF Node server-side en Pao y el secreto `UNYX_STOREFRONT_KEY` fuera de `VITE_*`.
- Definir si la raíz `/` sirve la web Pao o la propuesta comercial actual (`/demo`).
- Confirmar módulos habilitados del sitio: CMS, CATALOG, PAYMENTS, BUYER_MANAGEMENT, BOOKINGS y credencial activa.
- Confirmar dominio de staging `https://dev.pbarzallo.unyxsolutions.com` y que la web existente `https://pbarzallo.unyxsolutions.com` no se toca.
- No avanzar si el repositorio Strapi real es necesario para 10A.3 y no está disponible.

## 10A.2 — Conexión segura y consumo de catálogo
**Objetivos**
- Incorporar BFF Pao mínimo (Node/Express o Fastify) con credencial Storefront server-side y endpoints de CMS/catálogo (site, pages, menus, catalog, product, categories, featured, related).
- Sustituir llamadas directas del navegador por `/api/pao/*` same-origin; eliminar dependencia de `VITE_UNYX_API_URL` directo y de `x-storefront-key` en cliente.
- Mantener diseño, rutas, componentes y fallbacks controlados; configurar Nginx/Traefik local de Pao y compose (sin tocar Traefik global ni la web productiva).

**Tareas**
1. Crear BFF en Pao (p.ej. `server/` o `bff/`): configuración env validada, cliente HTTP tipado hacia Commerce con `x-storefront-key`, timeouts, `X-Request-Id`, redacción de logs, healthcheck.
2. Implementar endpoints BFF CMS/catálogo con validación de parámetros, caché en memoria/TTL + ETag y mapeo de errores (`401 STOREFRONT_*`, `403 MODULE_DISABLED`, `404`).
3. Adaptadores Pao: reemplazar `fetch` en `PaoCmsProvider`, `PaoCatalogProvider`, `paoHero/usePaoHero` y `usePaoPage` por cliente BFF; tipar DTOs (`Site`, `Page`, `Product`, `Category`, `Offer`, `Asset`, `Menu`).
4. Añadir feature flag `BFF_CMS_ENABLED`/`BFF_CATALOG_ENABLED` y modo fallback explícito (offline/staging).
5. Actualizar `docker-compose.yml`/`Dockerfile`/`nginx.conf` de Pao para servicio BFF y proxy `/api/pao`; variables de entorno sin secretos en repo; documentar provisión de `UNYX_STOREFRONT_KEY` en VPS (no ejecutado en esta fase).
6. Pruebas: unitarias de cliente/adaptadores (mock fetch), contract tests con fixtures reales de Commerce, verificación de que el bundle no contiene la credencial, pruebas en staging con credencial activa (home, /demo, /shop, /shop/:slug, /asesorias).

**Archivos afectados (previstos):** Pao `server/*` (nuevo), `src/commerce/*`, `src/cms/*`, `src/main.tsx`/`App.tsx` si se define raíz, `vite.config.ts`, `nginx.conf`, `Dockerfile`, `docker-compose.yml`, `.env*.example`, tests Pao. Commerce: preferiblemente **ningún cambio** salvo bugfix aprobado de categoría/editor (no en esta fase).

**Dependencias:** aprobación de arquitectura; credencial Storefront disponible en el VPS sin exponerla; módulos CMS/CATALOG activos; dominio staging.

**Riesgos:** CORS/credencial mal configurados; fallbacks que ocultan errores; romper diseño por cambios de carga; caché obsoleta; secreto filtrado en bundle/config. Mitigación: same-origin BFF, pruebas de contrato, revisión de bundle, logs redactados, flags.

**Pruebas y criterios de aceptación**
- Con credencial activa, `GET /api/pao/cms/site`, `/pages/inicio`, `/catalog`, `/catalog/products/travel-guide-new-york`, `/catalog/categories` responden 200 con datos reales de staging; sin credencial en el navegador.
- Bundle JS no contiene `unyx_sf_`/`UNYX_STOREFRONT_KEY`; Network del navegador no muestra `x-storefront-key`.
- `/demo`, `/shop`, `/shop/travel-guide-new-york`, `/asesorias` mantienen diseño/animaciones y muestran datos Commerce; no hay 401/CORS en consola.
- `npm/pnpm test`, typecheck y build de Pao pasan; Commerce sin regresiones.
- Rollback: flag `BFF_*_ENABLED=false` + cliente anterior/fallback estático; revertir despliegue Pao sin tocar Commerce.

## 10A.3 — CMS y contenido dinámico
**Objetivos:** convertir Commerce en fuente administrable de home/bloques, sobre mí, menús/globales, legales y SEO; retirar progresivamente hardcodeos solo tras validación.

**Tareas:** completar adaptadores BFF para `pages/:slug` y menús/globales; implementar render de bloques faltantes (`wordsBar`, `about`, `advisory`, `shop`, `newsletter`, `pageIntro`, `legalDocument`) con validación de schema; mapa de assets optimizados; SEO dinámico (`title/description/OG/canonical/indexable`, sitemap/robots) por página/producto/categoría; preview CMS (`/demo?cmsPreview=1`) usando bloques reales con origen permitido; legales desde CMS (o global settings) con versión de términos; ocultar datos demo/fallback si CMS responde error real (modo explícito).

**Archivos:** Pao `src/cms/*`, componentes de secciones/demo, `src/demo/legalData.ts` (migración progresiva), BFF CMS endpoints/adapters, tests; Commerce solo si falta schema de bloque/SEO (evaluar y aprobar cambio).

**Dependencias:** 10A.2; contenido/brief de Pao aprobado; Strapi real (si existe) para paridad/ migración; CMS publicado en staging.

**Riesgos:** diferencias visuales/animaciones; contenido Strapi no modelable; SEO SPA; imágenes rotas. Mitigación: snapshot visual, feature flags por bloque, preview, fallback, pruebas de render.

**Pruebas/aceptación:** home y páginas CMS coinciden visualmente con diseño aprobado; admin puede editar/publicar y se refleja (con invalidación/TTL); SEO básico presente en HTML/DOM; enlaces/menús correctos; tests de render/mapeo; rollback por flag/versión de contenido.

## 10A.4 — Carrito, checkout y pagos Sandbox
**Objetivos:** mover carrito/checkout/pagos a BFF con sesión segura (cookies HttpOnly, CSRF), sin exponer tokens; validar flujo Sandbox extremo a extremo.

**Tareas:** endpoints BFF carrito (crear/obtener/items/validate/merge), persistencia de `x-cart-token` en sesión, merge invitado→login, cookies/CSRF/rate-limit; checkout BFF (validar `expectedTotalCents`/currency, idempotencia, guardar order accessToken server-side); endpoints BFF payments (`payment-methods`, `create`, `sandbox-simulate`, polling de order/fulfillment); adaptar `CheckoutPage`, `ConfirmationPage`, `CartDrawer`, `api.ts` a BFF; eliminar order/cart tokens de `localStorage`/`sessionStorage`; estados de error claros (pago fallido/expirado, stock, precio cambiado).

**Archivos:** Pao `src/commerce/api.ts`, `src/ecosystem/{PaoEcosystemProvider,store,CartDrawer,CheckoutPage,ConfirmationPage}.tsx`, BFF cart/checkout/payments endpoints, nginx/compose; tests.

**Dependencias:** 10A.2; PAYMENTS y CATALOG activos; proveedor Sandbox configurado en Commerce; no pagos reales.

**Riesgos:** doble cobro/idempotencia; sesión perdida; diferencias de total; CORS/cookies; regresión en reservas. Mitigación: idempotency keys, pruebas E2E Sandbox, validación server-side, logs redactados.

**Pruebas/aceptación:** E2E Sandbox: crear carrito → checkout → pago aprobado/fallido/expirado → pedido confirmado → grant generado; carrito invitado se fusiona al login; sin tokens de sesión en storage/URL; 401/429/409 manejados; checkout no confirma sin pago; Commerce no registra compras reales.

**Rollback:** flag de BFF checkout/payments; desactivar botón/compra y volver a carrito estático/lectura; no borrar pedidos de prueba.

## 10A.5 — Cuenta del comprador y descargas digitales
**Objetivos:** portal de comprador con sesión BFF/cookie y descargas seguras por streaming, sin JWT/tokens en URLs/localStorage.

**Tareas:** endpoints BFF auth (register/login/recover/resend-verify/verify/reset con rate-limit), session cookie HttpOnly/CSRF, logout, manejo `sessionVersion`/401; cuenta/perfil/pedidos; grant token y descarga streaming BFF (header `x-download-token` server-side; `Content-Disposition` RFC 5987; progreso; límites/días/versión/checksum en Commerce); `AccountDownloadsTokenPage` limpiar token de URL; verificar admin download sigue separado; adaptar `portalApi.ts`/`PaoAccountPages`/`AuthModal`/`AccountOrdersPage`.

**Archivos:** Pao `src/commerce/portalApi.ts`, `src/ecosystem/{AuthModal,PaoAccountPages,AccountOrdersPage}`; BFF auth/account/downloads; tests.

**Dependencias:** 10A.2/10A.4; BUYER_MANAGEMENT activo; correo de verificación/recuperación funcionando en staging (sin enviar a correos reales no autorizados).

**Riesgos:** sesiones/CSRF; correos reales no deseados; descargas grandes; expiración/límites; token en URL. Mitigación: entorno de pruebas con correos controlados, streaming, cookies HttpOnly, limpieza URL/logs.

**Pruebas/aceptación:** registro/login/verificación/recuperación con correo controlado; sesión persiste con cookie HttpOnly; logout/401 limpia sesión; pedido pagado aparece; grant 3/30 descarga; 4.ª rechazada; vencido rechazado; otro comprador aislado; admin no consume límite; descarga preserva nombre/archivo; sin JWT/token en storage/URL.

**Rollback:** flag de portal/descargas; conservar tokens existentes hasta migrar; Commerce sin cambios de contrato.

## 10A.6 — Servicios, asesorías y reservas
**Objetivos:** integrar asesorías/servicios y reservas reales vía BFF, conservando calendario/UX y reglas de negocio.

**Tareas:** BFF endpoints bookings (`services`, `detail`, `availability`, `holds`, `checkout`, `confirmation`, `mine`, `reschedule/cancel`, `calendar.ics`), tokens hold/booking en sesión server-side, timezone `America/Guayaquil`, validación de availability/preguntas/políticas, pagos de reserva Sandbox; adaptar `Advisory*`, `Booking*`, `AccountAdvisoriesPage`, `ReservationManageModal`, `bookingApi.ts`; ICS vía BFF sin JWT.

**Archivos:** Pao `src/commerce/bookingApi.ts`, `src/ecosystem/{Advisory*,VisaAdvisory*,Booking*,AccountAdvisoriesPage,ReservationManageModal}`; BFF bookings; tests.

**Dependencias:** 10A.4 (pagos), 10A.5 (sesión/cuenta); BOOKINGS y PAYMENTS activos; servicios/reservas publicados en Commerce; disponibilidad real configurada.

**Riesgos:** zonas horarias/slots mal calculados, holds expirados, doble reserva, reprogramación/cancelación, pagos pendientes. Mitigación: usar endpoints Commerce como fuente de verdad, pruebas de concurrencia/holds, timezone tests, sandbox.

**Pruebas/aceptación:** listar servicios y detalle por slug; disponibilidad por rango/timezone; hold→checkout→pago Sandbox→confirmación; mis reservas; reprogramar/cancelar; ICS descarga sin sesión JWT; aislamiento entre sitios/compradores; pruebas de expiración de hold.

**Rollback:** feature flag de reservas BFF y fallback a servicios estáticos/ lectura actual; no modificar reservas existentes en Commerce.

## 10A.7 — Validación integral en staging
**Objetivos:** validar toda la integración en `dev.pbarzallo.unyxsolutions.com` con datasets de prueba aislados y regresiones.

**Tareas:** E2E navegador (Playwright) de home/CMS/catálogo/detalle/carrito/checkout Sandbox/cuenta/descargas/reservas; pruebas de contrato BFF↔Commerce; pruebas de seguridad (sin credencial en bundle, cookies HttpOnly/Secure/SameSite, CSRF, rate limit, headers, logs redactados, sin tokens en URLs); pruebas de rendimiento básico/caché; verificación multitenant (otro sitio/tenant); SEO/metadatos; accesibilidad básica y regresión visual del diseño aprobado; verificar que la web productiva `pbarzallo.unyxsolutions.com` no fue afectada.

**Archivos:** tests E2E/contract en Pao, configuración staging, documentación de validación; no cambios de producción.

**Dependencias:** 10A.2–10A.6; entorno staging con datos ficticios; correo controlado; sin credenciales reales en repo.

**Criterios de aceptación:** flujos E2E aprobados; sin errores 401/CORS/consola; bundle sin secretos; logs sin tokens/API keys; métricas de caché/tiempos aceptables; regresión visual/diseño; documentación de evidencias y limitaciones; aprobación del responsable.

**Rollback:** flags BFF por módulo y reversión de versión Pao; Commerce sin cambios irreversibles; no afecta web productiva.

## 10B — Preparación para producción
**Objetivos:** preparar despliegue productivo de Pao con Commerce como fuente central, sin realizar cortes no autorizados.

**Tareas:** definir dominio productivo y enrutamiento (`pbarzallo.unyxsolutions.com` vs dev), TLS/Traefik/DNS (solo con aprobación del administrador), secretos/rotación de credenciales Storefront por entorno, disponibilidad/HA del BFF (proceso/contenedor, reinicio, logs), backups/restore de sesiones/caché y de Commerce, observabilidad (healthchecks, alertas 5xx/401/429, métricas), política de caché/CDN, revisión de seguridad (CSP, headers, rate limit, CSRF), pagos de producción (proveedor real, conciliación, webhook), correos reales/plantillas, plan de migración final de contenido Strapi→Commerce con verificación de paridad, plan de retiro gradual de Strapi (archivar sin borrar), manual de operación/incidentes y validación productiva controlada con aprobación explícita.

**Archivos:** infraestructura Pao/VPS (compose, Traefik labels, Nginx), configuración de secretos, runbooks, documentación de producción; no cambios reales sin aprobación.

**Dependencias:** 10A.7 aprobada; accesos/credenciales autorizados; ventana de despliegue; Strapi real disponible si aún se usa.

**Riesgos:** corte de dominio, pagos/correos reales, regresiones de contenido, exposición de secretos, dependencia de un solo BFF. Mitigación: staging exhaustivo, flags, despliegue progresivo, backups, rollback DNS/versión, aprobaciones.

**Criterios de aceptación:** checklist de producción firmado; healthchecks/alerts; backup/restore probado; seguridad revisada; contenido paritario o aprobado; rollback documentado y probado; Strapi archivado solo tras periodo de convivencia.

## Resumen de estado de incidencias Commerce para el plan
Registradas en BACKLOG (no corregidas en 10A.1):
1. Categoría no visible en listado de productos publicado pese a persistir en editor (revisar `publishedData`/`categoryIds`/estado de categoría publicada).
2. Editor muestra cambios sin publicar tras publicar (comparación draft vs `publishedData`).
3. UI monetaria en centavos: convertir a captura en dólares con aritmética segura (enteros en backend/DB); planificar en 10A.2/10A.3 según prioridad.
