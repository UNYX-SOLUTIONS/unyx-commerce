# FASE 10A.2 — UNYX Storefront BFF y conexión real del catálogo

**Fecha:** 2026-01-02  
**Repositorios:** UNYX Commerce (`unyx_commerce`, commit base `c3c519a`) y Pao Barzallo (`D:\Trabajos\_UNYX\demos_unyx\Paola Barzallo Luxviajes\paola_luxviajes_demo`, commit base `6e1a767`).  
**Estado:** implementado y validado localmente con pruebas unitarias/integración simulada; **sin commit ni push** (pendiente de aprobación). **Sin conexión al VPS, sin despliegue, sin DNS/Traefik, sin credenciales reales y sin cambios en el sitio productivo**.

## 1. Objetivo y resultado

Se incorporó un **BFF (Backend for Frontend) reusable** en Node.js + Fastify + TypeScript dentro del repositorio Pao, y se conectó el catálogo público (site info, páginas CMS/menús para la home existente, catálogo, categorías, destacados, detalle de producto, relacionados) a UNYX Commerce a través de una credencial Storefront **exclusivamente server-side**.

```text
Navegador → Nginx Pao (same-origin /api/storefront/) → UNYX Storefront BFF (Fastify :3001)
          → UNYX Commerce Storefront API (:443) → PostgreSQL / UNYX Storage
```

- El navegador **nunca** recibe ni envía `UNYX_STOREFRONT_KEY`.
- El BFF no accede a PostgreSQL ni a UNYX Storage; todo pasa por la API Storefront.
- No se migró a Next.js ni se reconstruyó el diseño; se conservaron estilos, componentes, animaciones, hero, header/footer, tarjetas, fichas y rutas.
- Modo integrado (`VITE_CATALOG_SOURCE=commerce`, predeterminado) sin fallbacks estáticos de catálogo; modo demo explícito (`VITE_CATALOG_SOURCE=demo`) conserva datos estáticos y la landing comercial UNYX original con `VITE_PAO_ROOT_MODE=commercial`.
- En staging, `/` sirve la web Pao y `/demo` redirige a `/` (conservando query/hash); las rutas `/shop`, `/shop/:slug`, `/asesorias`, `/checkout`, `/mi-cuenta`, legales y preview CMS siguen operativas.

## 2. BFF implementado (`server/`)

Estructura:

```text
server/
  src/
    app.ts                 # Fastify, hooks seguridad/CORS/rate-limit, error handler, 404
    index.ts               # arranque, validación de config y shutdown
    config/env.ts          # validación Zod de variables server-side
    clients/commerce.client.ts # cliente HTTP tipado con allowlist y reintentos seguros
    schemas/commerce.ts    # validación de respuestas upstream y parámetros
    services/storefront.service.ts # validación + reescritura de URLs públicas de media
    services/cache.ts      # caché TTL acotada para GET públicos + ETag
    routes/health.routes.ts
    routes/storefront.routes.ts
    security/rateLimit.ts  # rate limiting en memoria configurable
    security/session.ts    # base para cookies HttpOnly/Secure/SameSite=Lax, CSRF y Origin
    utils/{redact,errors,correlation}.ts
  tests/bff.test.ts + tests/helpers/mockCommerce.ts
  package.json, tsconfig.json, Dockerfile, .env.example, .env.staging.example
```

### 2.1 Endpoints BFF

| Método | Ruta BFF | Upstream Commerce real | Respuesta |
|---|---|---|---|
| GET | `/health` | — | `{status:"ok",service:"unyx-storefront-bff"}` (sin datos sensibles) |
| GET | `/ready` | `GET /api/v1/storefront/sites/:siteKey` | `200 {status:"ready",checks:{configuration:"ok",commerce:"ok"}}`; si credencial inválida/timeout/sin conexión → `503 {status:"not_ready",code:"NOT_READY",reason:"commerce_credentials"|"commerce_unavailable"|"commerce_site_not_found"}` |
| GET | `/api/storefront/site` | `GET .../:siteKey` | Información pública del sitio (theme/logo/menus/globals/assets con URLs públicas resueltas) |
| GET | `/api/storefront/pages/:slug` | `GET .../:siteKey/pages/:slug` | Página CMS publicada con bloques/assets |
| GET | `/api/storefront/menus/:location` | `GET .../:siteKey/menus/:location` (`HEADER`/`FOOTER`) | Menú |
| GET | `/api/storefront/catalog` | `GET .../:siteKey/catalog` | Catálogo con `category`, `search`, `featured`, `sort`, `page`, `pageSize` (1..100) reenviados |
| GET | `/api/storefront/catalog/categories` | `GET .../:siteKey/catalog/categories` | Categorías publicadas |
| GET | `/api/storefront/catalog/featured` | `GET .../:siteKey/catalog/featured` | Productos destacados |
| GET | `/api/storefront/catalog/products/:slug` | `GET .../:siteKey/catalog/products/:slug` | Detalle producto + relacionados + assets |
| GET | `/api/storefront/catalog/products/:slug/related` | `GET .../:siteKey/catalog/products/:slug/related` | Productos relacionados |

No existe proxy genérico: el cliente solo tiene métodos con rutas fijas al `siteKey` de configuración; el BFF no acepta `siteKey`, `tenantId`, URL ni ruta upstream desde el navegador. Cualquier query no permitida se rechaza con 400; rutas inexistentes 404; métodos mutables 405.

### 2.2 Cliente UNYX Commerce (`clients/commerce.client.ts`)

- Inyecta `x-storefront-key` server-side y `x-request-id` de correlación.
- `siteKey` exclusivamente desde `UNYX_COMMERCE_SITE_KEY`; nunca desde query/path del cliente.
- `UNYX_COMMERCE_API_URL` fija; rutas explícitas con prefijo verificado (`/api/v1/storefront/sites/<siteKey>/...`), rechazo de `..`, backslash y saltos de línea (anti-SSRF/path traversal).
- Timeout por `BFF_REQUEST_TIMEOUT_MS` combinado con `AbortSignal` del cliente; cancelación de solicitud al cerrar conexión.
- Reintentos limitados (`BFF_UPSTREAM_MAX_RETRIES`, default 1) únicamente para lecturas GET ante error de red/timeout/502/503/504; nunca para 4xx/500; respeta cancelación.
- Validación de respuestas con Zod; una respuesta inválida → `502 UPSTREAM_INVALID_RESPONSE`.
- Errores upstream con códigos HTTP relevantes preservados (`401→UPSTREAM_AUTH_ERROR`, `403→UPSTREAM_FORBIDDEN`, `404→UPSTREAM_NOT_FOUND`, `409`, `422`, `429→UPSTREAM_RATE_LIMITED`, `5xx→UPSTREAM_ERROR`) sin propagar cuerpos/mensajes internos.
- Reescritura de URLs de assets públicos relativas `/api/uploads/...` a la base pública de Commerce (`UNYX_COMMERCE_API_URL` origin o `BFF_PUBLIC_MEDIA_BASE_URL`) para que el navegador cargue imágenes optimizadas sin exponer credenciales.

### 2.3 Configuración (sin secretos en repo)

Server-side (BFF; `server/.env.example`, `server/.env.staging.example`, `.env.staging.example`):
```dotenv
NODE_ENV=production
APP_ENV=staging
PORT=3001
UNYX_COMMERCE_API_URL=https://api.dev.commerce.unyxsolutions.com
UNYX_COMMERCE_SITE_KEY=pao-barzallo
UNYX_STOREFRONT_KEY=
STOREFRONT_PUBLIC_URL=https://dev.pbarzallo.unyxsolutions.com
BFF_SESSION_SECRET=
BFF_REQUEST_TIMEOUT_MS=15000
BFF_LOG_LEVEL=info
# opcionales con default seguro
BFF_READY_TIMEOUT_MS=5000
BFF_UPSTREAM_MAX_RETRIES=1
BFF_RATE_LIMIT_WINDOW_MS=60000
BFF_RATE_LIMIT_MAX=120
BFF_CACHE_TTL_SECONDS=15
BFF_BODY_LIMIT_BYTES=32768
BFF_CORS_ALLOWED_ORIGINS=
PAO_INTERNAL_SUBNET=172.30.0.0/24
BFF_TRUST_PROXY=172.30.0.0/24
BFF_PUBLIC_MEDIA_BASE_URL=
```
- `loadConfig()` valida al iniciar (URL http/https válidas upstream y pública, siteKey slug, key no vacía, `BFF_SESSION_SECRET` >=32, timeouts/rangos); falla sin imprimir valores.
- `UNYX_STOREFRONT_KEY` y `BFF_SESSION_SECRET` se completan manualmente en el VPS; **no** usan prefijo `VITE_`, no se incluyen en build args/Docker image/código/Git/logs.
- Frontend público: `VITE_BFF_BASE_URL=/api/storefront`, `VITE_CATALOG_SOURCE=commerce`, `VITE_PAO_ROOT_MODE=pao`, `VITE_UNYX_PAGE_SLUG=inicio`, `VITE_UNYX_PREVIEW_ORIGINS`, `VITE_LEGACY_DIRECT_COMMERCE=false`.
- Archivos `.env.example`, `.env.staging.example`, `.env.development.example`, `.env.production.example` actualizados sin valores sensibles; `.gitignore` ya ignora `.env*` reales, `node_modules`, `dist`.

## 3. Integración del frontend Pao

### 3.1 Consumo del catálogo por BFF
- `src/config/runtime.ts`: fuente de configuración (`commerce` vs `demo`, `pao` vs `commercial`, `VITE_BFF_BASE_URL`, `legacyDirectCommerce`).
- `src/commerce/bffClient.ts`: cliente tipado same-origin; `getStorefrontSite/Page/Menu/Catalog/Categories/Featured/Product/Related`, soporte `ETag/304`, clasificación de errores (`auth`, `forbidden`, `not_found`, `connection`, `unavailable`, `validation`, `rate_limited`, `unknown`), **sin headers de credenciales**.
- `src/cms/PaoCatalogProvider.tsx`: reescrito para consumir catálogo+categorías desde BFF en modo Commerce:
  - Estados explícitos: `loading`, `fresh`, `empty`, `error` + `errorKind/errorMessage`; **sin fallback a `staticProducts`/`staticAdvisories` ni caché local en errores**.
  - `loadProductDetail(slug)` usa `GET /api/storefront/catalog/products/:slug` (detalle + relacionados) en vez de buscar solo en la lista cacheada; 404 → `notFound`; error de auth/conexión → estado error sin datos ficticios.
  - Mapeo de precios: conserva `priceCents`/`compareAtPriceCents`/`currency` y `offer` del servidor; no recalcula descuentos; `formatPriceCents(999) → "$9.99 USD"` solo en presentación.
  - Categorías desde `/catalog/categories` (publicadas); productos con `categoryIds` del snapshot publicado.
- `ProductPage.tsx`: detalle vía endpoint BFF; estados loading/no encontrado/sin publicar/error; muestra precio regular y promocional (`compareAtPriceCents` tachado si `offer` lo indica); renderiza relacionados con el mismo `ProductCard` cuando existen; sin fallback estático; textos actualizados ("Precio publicado en UNYX Commerce", pago Sandbox).
- `ShopPage.tsx`: estados loading/error/vacío explícitos; sin mensaje de "respaldo local"; error 401/403/conexión visible; catálogo vacío no genera productos ficticios.
- `ShopSection.tsx` / `AdvisorySection.tsx`: en modo Commerce solo productos/servicios vivos (sin `shopGuides`/`advisories` estáticos); modo demo conserva estáticos; error de catálogo en home muestra aviso explícito.
- `AdvisoryDetailPage.tsx`: fallback estático solo en modo demo; en Commerce muestra error/no encontrado real.
- CMS (`PaoCmsProvider`, `usePaoPage`, `usePaoHero`, `usePaoLanding`, `paoHero`, `paoLanding`) consumen BFF `/site`, `/pages/:slug` (mantienen contenido institucional estático de Pao como fallback hasta 10A.3 conforme al alcance); en modo demo no hacen fetch.
- `PaoCmsPreview`: assets de preview resueltos contra el origen del panel admin/preview (no contra el BFF) para no romper imágenes del preview CMS.
- Rutas (`src/routing.ts` + `main.tsx`): `pao` por defecto → `/` DemoApp, `/demo` → redirect a `/`; `commercial` → `/` landing UNYX original, `/demo` DemoApp; preview `?cmsPreview=1` funciona en `/` y tras redirect; legales y ecosistema conservados. `DemoBackLink` y sufijo "Demo preliminar" solo en modo commercial.

### 3.2 Seguridad de flujos no migrados
- `src/commerce/api.ts` (carrito/checkout/pedidos), `portalApi.ts` (cuenta/descargas) y `bookingApi.ts` (reservas/ICS) llaman `assertDirectCommerceAllowed()` antes de cualquier `fetch`: en modo integrado (predeterminado) lanzan `CommerceFlowUnavailableError` (`FEATURE_NOT_MIGRATED`, 503) y **no** realizan llamadas directas a Commerce ni exponen credenciales. Solo con `VITE_LEGACY_DIRECT_COMMERCE=true` explícito se mantiene compatibilidad legacy.
- `PaoEcosystemProvider` no refresca carrito/cuenta automáticamente en modo integrado para no lanzar tráfico directo; las acciones de usuario reciben mensaje claro de flujo aún no migrado.
- AuthModal/portal/reservas quedan preparados visualmente pero sus operaciones no aparentan funcionar; se migrarán en 10A.4–10A.6.

## 4. Docker, Nginx y despliegue preparado

- **Nuevos archivos independientes del sitio existente:** `docker-compose.staging.yml`, `Dockerfile.frontend`, `nginx.staging.conf`; el `Dockerfile`, `nginx.conf`, `docker-compose.yml` y `deploy.sh` originales de la web demo **no se modificaron**.
- Servicios: `pao-barzallo-dev-frontend` (Nginx SPA + proxy `/api/storefront/` al BFF, Traefik labels `Host(${APP_DOMAIN})`, red `traefik` + red privada `pao-internal`) y `pao-barzallo-dev-bff` (solo red `pao-internal`, sin puertos publicados al host, `read_only`, `tmpfs /tmp`, `no-new-privileges`, usuario `node`, healthcheck `/health`, límites 256m/0.75 CPU).
- Frontend: multistage Node 22 builder → Nginx alpine; build args solo públicos; healthcheck `/healthz`; límite 128m/0.5 CPU; `depends_on` BFF healthy.
- BFF: `server/Dockerfile` multistage Node 22 alpine con pnpm frozen lockfile, prune prod, usuario `node`, healthcheck `/health`; imagen reproducible sin secretos.
- Nginx staging: headers `nosniff`, `X-Frame-Options SAMEORIGIN`, `Referrer-Policy no-referrer`, `Permissions-Policy`; proxy `/api/storefront/` only GET (`limit_except GET { deny all; }`), timeouts, sin `x-storefront-key` en cliente; conserva el `X-Forwarded-For` saneado por Traefik (no agrega la IP interna de Nginx/Traefik) y el BFF confía únicamente en el CIDR de la red privada (`172.30.0.0/24`, configurable) para resolver la IP real del comprador en el rate limiting. `BFF_TRUST_PROXY` valida explícitamente IPs/CIDR y rechaza hop-count/comodines; `true` solo para diagnóstico controlado, no recomendado.
- **No se modificó** Traefik global, DNS, VPS, contenedores existentes, ni `pbarzallo.unyxsolutions.com`.

## 5. Incidencias Commerce verificadas (backlog, no corregidas en esta fase)

1. **Categoría no aparece en listado administrativo de productos:** verificado en código: el backend `productSnapshot()` devuelve `categoryIds` (y `productInclude` incluye `categories`), pero **no** devuelve la propiedad `categories`; el frontend `ProductsPage.tsx` renderiza `p.categories?.map((c) => c.category.name)` por lo que la columna siempre queda "—". El editor usa `categoryIds` y por eso sí conserva la selección al reabrir. **No afecta la respuesta pública del catálogo**, que usa `categoryIds` del snapshot publicado filtrados contra categorías `PUBLISHED`/visibles (si la categoría no está publicada o falta en `publishedData`, sí desaparece del catálogo público y de sus filtros). Corrección independiente recomendada en Commerce: añadir `categories` derivado en DTO admin o adaptar UI a `categoryIds`, sin tocar el BFF. No se implementó workaround en el BFF.
2. Editor muestra "cambios sin publicar" tras publicar: `hasUnpublishedChanges` compara `JSON.stringify(publishedData)` con `productSnapshot(p)` incluyendo campos derivados/orden; revisar comparación canónica (no corregido).
3. Interfaz de precios en centavos: pendiente UI dólares→centavos con aritmética segura; BFF y frontend Pao consumen `priceCents` enteros y formatean solo en presentación.

## 6. Archivos creados/modificados

**Pao nuevos:** `server/**` (BFF completo, tests, Dockerfile, env examples, lockfile), `src/config/runtime.ts`, `src/commerce/bffClient.ts`, `src/commerce/bffClient.test.ts`, `src/routing.ts`, `src/routing.test.ts`, `src/config/runtime.modes.test.tsx`, `Dockerfile.frontend`, `nginx.staging.conf`, `docker-compose.staging.yml`, `.env.staging.example`.
**Pao modificados:** `src/main.tsx`, `src/cms/PaoCatalogProvider.tsx`, `src/cms/PaoCmsProvider.tsx`, `src/cms/PaoCmsPreview.tsx`, `src/cms/paoHero.ts`, `src/cms/paoLanding.ts`, `src/cms/usePaoHero.ts`, `src/cms/usePaoPage.ts`, `src/commerce/api.ts`, `src/commerce/portalApi.ts`, `src/commerce/bookingApi.ts`, `src/demo/DemoApp.tsx`, `src/demo/ShopSection.tsx`, `src/demo/AdvisorySection.tsx`, `src/ecosystem/ShopPage.tsx`, `src/ecosystem/ProductPage.tsx`, `src/ecosystem/AdvisoryDetailPage.tsx`, `src/ecosystem/PaoEcosystemProvider.tsx`, `src/ecosystem/data.ts`, `src/ecosystem/ui.tsx`, `vite.config.ts`, `package.json`, `.env.example`, `.env.development.example`, `.env.production.example`.

**Commerce:** solo documentación (estos docs, README, BACKLOG, maestro v0.22); sin cambios de código backend/frontend ni migraciones.

## 6.1 Ampliación Fase 10A consolidada (2026-01-02)

Se extendió el BFF y el frontend Pao para el MVP comercial: sesiones server-side con cookies `HttpOnly; Secure; SameSite=Lax`, CSRF/Origin en mutaciones, rotación de sesión, tokens de comprador/carrito/pedido/reserva/descarga solo en sesión BFF; rutas explícitas de auth comprador, cuenta, carrito, checkout, pedidos, pagos Sandbox, descargas streaming con `prepareBuyerGrantDownload` en Commerce, reservas/availability/holds/confirmación/mine/reschedule/cancel/ICS. Se eliminaron tokens sensibles de `localStorage`/`sessionStorage`/URL en modo Commerce (tokens opacos de enlace se retiran de la URL); flujos directos legacy siguen bloqueados. Ver `PROGRESO_LANZAMIENTO_PAO.md`, `MATRIZ_INCIDENCIAS_PAO_COMMERCE.md`, `VALIDACION_MVP_PAO.md`, `DEPLOY_PRODUCTION_PAO.md` y `CHECKLIST_GO_LIVE_PAO.md`.

## 7. Limitaciones y pendientes

- Validación real contra Commerce staging **no ejecutada** (sin credenciales reales aquí, sin VPS): falta probar `GET https://dev.pbarzallo.../api/storefront/catalog` con `UNYX_STOREFRONT_KEY` real, productos New York/Eurotrip/Panamá publicados (no se crearon productos), imágenes desde UNYX/R2 y CORS/dominio.
- Docker real no disponible en esta máquina (daemon ausente): no se ejecutó `docker build` ni `docker compose up`; sí se validó `docker compose config --quiet` con variables ficticias (exit 0).
- Navegador/Playwright no disponible: no se ejecutaron pruebas visuales/responsive reales; se preservaron CSS/markup y se ejecutaron tests de render existentes y pruebas de routing/modo; falta verificación visual en staging.
- Flujos carrito/checkout/cuenta/descargas/reservas quedan bloqueados explícitamente en modo integrado (por diseñar y migrar en 10A.4–10A.6); en modo demo legacy se pueden habilitar solo con flag explícito.
- CMS institucional mantiene fallback estático hasta 10A.3; catálogo no usa fallback estático en modo Commerce.
- Sin migraciones Prisma nuevas.
