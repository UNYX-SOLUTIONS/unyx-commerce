# FASE 10A.1 — Auditoría técnica e integración Storefront de Pao Barzallo con UNYX Commerce

**Fecha:** 2026-01-02  
**Naturaleza:** auditoría y planificación exclusivamente; no se modificó código funcional, no se ejecutaron migraciones, no se tocó base de datos, Docker, VPS, DNS, Traefik ni la web existente. No se hizo commit/push. Los únicos artefactos creados son documentos Markdown de auditoría en `docs/`.  
**Repositorios inspeccionados:**
- UNYX Commerce: `D:\Trabajos\_UNYX\unyx_commerce`, rama `main`, commit `c3c519a` (Fase 9B.4), árbol limpio.
- Proyecto Pao Barzallo: **la ruta solicitada `demos_unyx/Paola Barzallo/paola` no existe en este workspace.** Se auditó el único repositorio Pao Barzallo disponible: `D:\Trabajos\_UNYX\demos_unyx\Paola Barzallo Luxviajes\paola_luxviajes_demo` (rama `main`, commit `6e1a767`, árbol limpio). Si existe otro repositorio en la ruta solicitada (p. ej. con Strapi), no está accesible aquí y debe aportarse; ver §1.2.

## 1. Resumen ejecutivo y hallazgos críticos

1. **El proyecto Pao disponible NO es un proyecto React + Strapi.** Es una SPA React 19 + Vite 7 + TypeScript + Tailwind 4 con Nginx/Docker, **sin backend propio, sin base de datos, sin dependencias ni archivos Strapi** (`package.json` no contiene `@strapi/*`, no hay `config/`, `src/api` de Strapi, ni referencias Strapi en el código). Todo el contenido no dinámico vive en módulos TypeScript (`src/demo`, `src/ecosystem/data.ts`) y existe ya un adaptador hacia UNYX Commerce (`src/cms`, `src/commerce`). **La auditoría específica de Strapi no puede completarse sin el repositorio/schema Strapi real**; la matriz de correspondencia se elabora sobre los modelos actuales verificados y se marca la ausencia como acceso faltante.
2. **Ya existe una integración funcional parcial en Pao, pero está arquitectónicamente incompleta/insegura:** los clientes `src/commerce/api.ts`, `portalApi.ts`, `bookingApi.ts` y los providers `PaoCmsProvider`/`PaoCatalogProvider` llaman directamente desde el navegador a `/api/v1/storefront/sites/:siteKey/...` de UNYX Commerce con `fetch`, sin backend/BFF.
3. **Bloqueante de autenticación Storefront:** el backend de Commerce, cuando el sitio tiene credenciales Storefront activas (caso `unyx-commerce-pao-dev`), exige `x-storefront-key` (o `Authorization: Bearer <storefront-key>`) en `requireStorefrontModule`. **Ningún archivo del proyecto Pao envía `x-storefront-key`** (verificado en todo el repo excluyendo `node_modules/dist`). Con la credencial activa, las llamadas actuales del navegador recibirán `401 STOREFRONT_CREDENTIAL_REQUIRED` (salvo que un proxy externo no versionado inyectara el header, lo cual no está en el repo). Esto confirma la necesidad de un BFF/proxy server-side.
4. **Riesgos de seguridad actuales en Pao:** tokens de comprador y de carrito en `localStorage` (`unyx:pao:customer-token`, `unyx:pao:cart-token`), token de pedido/booking en `sessionStorage` (`unyx:pao:last-order`, `unyx:pao:last-booking`), `token` de descarga en query string (`/mi-cuenta/descargas?token=...`), llamadas directas cross-origin a la API (`VITE_UNYX_API_URL` en `.env.development.example` apunta a `https://api.dev...`) con CORS dependiente de `STOREFRONT_ALLOWED_ORIGINS`/`CORS_ORIGIN`. No hay cookies HttpOnly ni CSRF.
5. **Arquitectura recomendada:** incorporar un **BFF ligero server-side en el mismo repositorio Pao** (servicio Node/Express o Fastify junto al frontend, delante de UNYX Commerce) que:
   - guarde `UNYX_STOREFRONT_KEY` exclusivamente en servidor y la inyecte en `x-storefront-key`;
   - exponga `/api/pao/*` al navegador y traduzca/adapte los contratos de Commerce;
   - mantenga sesión de comprador en cookie `HttpOnly; Secure; SameSite=Lax` (o almacén server-side), CSRF, rate limiting, timeouts, caché/ETag e invalidación;
   - haga streaming de descargas privadas (admin no aplica al público; comprador sí);
   - no requiera migrar el frontend a otro framework: se conserva íntegro el diseño, componentes, animaciones y rutas.
6. **Estado real de UNYX Commerce Storefront:** API multitenant amplia y funcional (CMS/site/pages/menus, catálogo, carrito, checkout, pedidos, clientes, descargas, reservas, pagos sandbox, notificaciones internas) pero con ausencias verificadas: **no hay endpoints de cupones** (no existe modelo Prisma `Coupon` ni rutas), **no hay endpoints Storefront de notificaciones** (solo outbox/worker), **no hay endpoint de precios separado** (van embebidos en producto/oferta), no hay `PATCH /catalog/...` etc. Los endpoints requieren módulos por sitio (`CMS`, `CATALOG`, `PAYMENTS`, `BUYER_MANAGEMENT`, `BOOKINGS`).
7. **Incidencias funcionales abiertas detectadas en staging (no corregidas en esta fase, registradas en backlog):**
   - categoría seleccionada persiste al reabrir producto pero no aparece en listado de productos; revisar snapshot publicado (`publishedData`) y representación de categoría en versión publicada;
   - editor muestra «cambios sin publicar» tras publicar; revisar comparación borrador vs `publishedData`;
   - campos monetarios administrativos en centavos: falta UI en dólares con conversión segura a enteros.

## 2. Estado de repositorios y acceso

| Repositorio | Ruta auditada | Rama/commit | Estado | Observación |
|---|---|---|---|---|
| UNYX Commerce | `D:\Trabajos\_UNYX\unyx_commerce` | `main` @ `c3c519a` | Limpio | Implementación verificada en código (no solo docs) |
| Pao Barzallo (disponible) | `D:\Trabajos\_UNYX\demos_unyx\Paola Barzallo Luxviajes\paola_luxviajes_demo` | `main` @ `6e1a767` | Limpio | React/Vite; **sin Strapi**; integración Commerce parcial directa |
| Pao Barzallo (ruta pedida) | `demos_unyx/Paola Barzallo/paola` | — | **No existe** | Acceso faltante; si contiene el proyecto Strapi original, aportarlo |
| Strapi backend/schema | — | — | **No disponible** | No hay paquete, content-types ni config Strapi en el repo disponible |

## 3. Auditoría del proyecto Pao Barzallo

### 3.1 Framework, versiones y scripts
- `react` 19.1.1, `react-dom` 19.1.1, `vite` 7.2.x / `@vitejs/plugin-react`, `typescript` 5.9.x, `tailwindcss` 4.1.x (plugin Vite), `lucide-react`; pruebas `vitest` 3.2.7 con `jsdom`/testing-library.
- Gestor: pnpm (`pnpm-lock.yaml` / scripts con `pnpm`); scripts de build (`tsc -b && vite build`), dev (`vite`), test (`vitest`), preview; sin Express/Fastify/Next/Remix/Strapi.
- Sin dependencia HTTP externa (usa `fetch` nativo); sin gestor de estado global (React Context + hooks + `localStorage`/`sessionStorage`).

### 3.2 Estructura de carpetas relevante
```text
src/
  main.tsx                 # selección de aplicación por pathname
  App.tsx                  # landing comercial UNYX (propuesta) en "/"
  components/              # componentes de la propuesta comercial (Cms, BrandLoader, etc.)
  demo/                    # sitio Pao estático/dinámico: DemoApp, Hero, About, Advisory, Shop, Newsletter, Header/Footer, legal
  ecosystem/               # flujos comerciales: ShopPage, ProductPage, Checkout, Confirmation, Account*, AuthModal, CartDrawer,
                           # Advisory*, VisaAdvisory*, Booking*, ReservationManageModal, store.tsx (Context), data.ts (fallback)
  cms/                     # adaptadores Commerce CMS: PaoCmsProvider, PaoCatalogProvider, PaoHero/usePaoHero, paoLanding, PaoCmsPreview
  commerce/                # api.ts (carrito/checkout/orders), portalApi.ts (comprador/descargas), bookingApi.ts (reservas/pagos)
  styles/                  # diseño original Pao (paleta vino/ivory/butter, tipografía display/body, animaciones)
  lib/                     # utilidades (format.ts, etc.)
public/pao/                # imágenes/recursos originales (hero, asesorías, etc.)
```

### 3.3 Enrutamiento realizado (verificado en `src/main.tsx` y `EcosystemApp`)
- `/` → `App` (landing comercial UNYX, no es la web Pao final).
- `/demo` → `DemoApp` (web Pao con secciones aprobadas); `/demo?cmsPreview=1` → `PaoCmsPreview` (recibe bloques del admin por `postMessage` `unyx:preview` desde orígenes permitidos).
- `/politica-de-privacidad`, `/terminos-y-condiciones` → `DemoLegalPage` con datos estáticos (`legalData.ts`).
- `/sobre-mi`, `/shop`, `/shop/:slug`, `/asesorias`, `/asesorias/visas`, `/asesorias/:slug`, `/checkout`, `/checkout/confirmacion`, `/checkout/reserva`, `/checkout/reserva/confirmacion`, `/mi-cuenta` (+ subrutas) → `EcosystemApp`.
- No hay router library: selección manual por `window.location.pathname` + enlaces/anchor; `DemoApp`/`EcosystemApp` manejan scroll a secciones.

### 3.4 Dependencias de Strapi y fuentes de contenido
- **Strapi: no presente** en el repositorio disponible (búsqueda exhaustiva sin coincidencias en `package.json`, `src`, configuraciones).
- Fuentes reales de contenido/datos:
  1. **UNYX Commerce CMS/Storefront**: `PaoCmsProvider` consulta `GET /v1/storefront/sites/:siteKey` y `GET .../pages/:slug`; `PaoCatalogProvider` consulta catálogo; `paoHero.ts`/`paoLanding.ts` mapean bloques `hero`, `wordsBar`, `about`, `advisory`, `shop`, `newsletter`, `pageIntro`, `legalDocument` y resuelven assets por `assets[id].url`.
  2. **Fallbacks estáticos**: `paoHero.ts` (`paoDefaultHeroContent`), `paoLanding.ts` (`defaultLandingBlocks`), `src/ecosystem/data.ts` (`staticProducts`, `staticAdvisories`, categorías), `legalData.ts`, imágenes `public/pao`.
  3. **Caché local**: `PaoCmsProvider` y `PaoCatalogProvider` guardan respuestas en `localStorage` con versión/estado `cached`/`stale` y usan fallback estático ante error o ausencia de API.
  4. **Datos comerciales vivos**: carrito/pedidos/portal/reservas vienen de Commerce vía `fetch` directo (no Strapi).
- Conclusión: actualmente el contenido administrable ya está parcialmente migrado a Commerce; el resto es estático + fallback. No hay Strapi del cual migrar en este repo.

### 3.5 Servicios y clientes HTTP actuales
- `src/commerce/api.ts`: `apiBase = VITE_UNYX_API_URL || "/api"`, `siteKey = VITE_UNYX_SITE_KEY || "pao-barzallo"`; carrito con `x-cart-token` en `localStorage`; checkout con `x-cart-token`; pedido público con `x-order-token`/`accessToken`; `ORDER_STORE_KEY` en `sessionStorage`; sin `x-storefront-key`.
- `src/commerce/portalApi.ts`: comprador (`customer-token` en `localStorage`), login/registro/recuperación/verificación/reset; cuenta; token de grant; descargas; `downloadFileWithToken` usa `POST .../downloads/:grantId/file` con `x-download-token` y Blob + Object URL (respeta nombre del `Content-Disposition` parcialmente, regex simple).
- `src/commerce/bookingApi.ts`: servicios públicos de reservas, disponibilidad, holds, checkout de reserva, confirmación, mis reservas, reprogramar/cancelar, ICS, métodos de pago, crear pago, simular sandbox; tokens de pedido/booking en headers; `BOOKING_STORE_KEY` en `sessionStorage`; sin `x-storefront-key`.
- `src/cms/paoHero.ts`, `paoLanding.ts`, `PaoCmsProvider`, `PaoCatalogProvider`: `fetch` directo a CMS/catálogo; sin header Storefront; fallback estático.
- **Ninguno envía `x-storefront-key`** ni existe proxy/BFF que lo haga. No hay backend en el proyecto.

### 3.6 Variables de entorno actuales
- Frontend build/dev (públicas, `VITE_`): `VITE_UNYX_API_URL` (ej. `/api` o URL absoluta API), `VITE_UNYX_SITE_KEY` (`pao-barzallo`), `VITE_PAO_PREVIEW_URL`, `VITE_PAO_PREVIEW_ORIGINS` (usado por preview CMS).
- No existe variable con la credencial Storefront; correctamente no debería exponerse con prefijo `VITE_`. La credencial `unyx-commerce-pao-dev` no aparece en el repo.
- Ejemplos revisados: `.env.example`, `.env.development.example`, `.env.production.example` (valores de ejemplo, sin secretos).

### 3.7 Sesiones y autenticación actual
- Comprador: JWT de sesión devuelto por `POST /customers/login` guardado en `localStorage` (`unyx:pao:customer-token`) y enviado como `Authorization: Bearer`; no hay cookie HttpOnly ni BFF. `logout` limpia token y estado demo.
- Estado UI: usuario espejo en `sessionStorage` (`unyx:pao:user`), con `loginDemo`/`demoUser` de exhibición; no sustituye autenticación real pero puede ocultar fallos si hay token inválido.
- Carrito: token opaco de carrito `unyx:pao:cart-token` en `localStorage`; checkout genera `accessToken` de pedido y lo guarda en `sessionStorage`.
- Reservas: `holdToken`/`accessToken`/`bookingAccessToken` manejados en cliente y `sessionStorage` (`unyx:pao:last-booking`).
- Descargas: link de correo `/mi-cuenta/descargas?token=<download-token>` leído desde query string; token específico de descarga (opaco, expirable, no JWT de sesión), pero queda en URL/historial/referer.
- Riesgo: XSS en cualquier punto permitiría leer tokens de comprador/carrito; no hay CSRF porque no hay cookies de sesión, pero también falta protección server-side. La credencial Storefront no está en cliente (bien) pero tampoco se usa (bloqueante).

### 3.8 Docker, Traefik y despliegue
- `Dockerfile` multi-stage: build Node (`pnpm build`) → `nginx:alpine` sirviendo `dist`; copia `nginx.conf`; healthcheck HTTP.
- `docker-compose.yml`: servicio `pao-luxviajes-web` con Traefik labels (`traefik.enable=true`, red `traefik-public`, Host rules para `dev.pbarzallo...`/dominio demo), sin backend ni variables secretas; volumen read-only no; `deploy.sh` probablemente build/up simple (revisar `deploy.sh`; no contiene BFF).
- `nginx.conf`: SPA `try_files ... /index.html`; **solo sirve estáticos, no proxya `/api`**. Por tanto en producción `VITE_UNYX_API_URL` absoluto llamaría directo a la API (CORS + falta `x-storefront-key`); si se usa `/api` relativo no hay proxy configurado y fallaría 404. Esto confirma que el despliegue actual no puede autenticar contra Commerce con credencial activa.
- No hay proxy que inyecte `x-storefront-key` ni BFF en el compose actual.

### 3.9 Datos estáticos, mocks y funcionalidades comerciales existentes
- Fallbacks/mocks: `src/ecosystem/data.ts` (productos, asesorías, categorías estáticas), `paoDefaultHeroContent`, `defaultLandingBlocks`, `legalData`; catálogo/hero usan fallback si la API falla (estado `error`/`cached`), lo que puede enmascarar errores de credencial/CORS y mostrar datos ficticios.
- Funcionalidades comerciales ya implementadas en UI:
  - Shop con filtros/categorías y tarjetas (`ShopPage`, `ui.tsx`), detalle de producto con imágenes/galería, precio, cantidad, añadir al carrito, productos relacionados/asesorías recomendadas (`ProductPage`).
  - Carrito drawer con backend cart API, validación de issues, cantidades, subtotal/impuestos/total, checkout.
  - Checkout con datos de comprador, términos, total esperado, idempotencia; confirmación con consulta pública del pedido, métodos de pago, creación de pago y simulación Sandbox (polling de fulfillment), enlaces a cuenta/descargas.
  - Portal comprador: registro/login/recuperación/verificación/reset, perfil, cambio de contraseña, pedidos, descargas con token de grant y link por email, recuperación de descargas.
  - Reservas/asesorías: listado y detalle, disponibilidad por días/slots/timezone, hold, checkout de reserva con dirección/datos, confirmación, mis reservas, reprogramar/cancelar, descarga ICS, pago sandbox.
  - CMS preview desde admin (`postMessage` `unyx:preview`), navegación dinámica header/footer/menús, hero y bloques de landing.
- Gaps funcionales en Pao (a completar en 10A.x): dependencia de credencial/BFF, pagos reales (solo sandbox simulado), cupones (no existe en Commerce), notificaciones Storefront, SEO/metadatos dinámicos por página/producto (revisar `<title>`/meta; no hay helmet dinámico en SPA), campos monetarios, multi-idioma, etc.

### 3.10 Secciones Pao — análisis individual (1–15)

| # | Sección | Archivos involucrados | Origen actual de datos | Dependencia Strapi | Componentes reutilizables | Cambios necesarios para Commerce |
|---|---|---|---|---|---|---|
| 1 | Inicio y Hero | `src/main.tsx`, `src/demo/DemoApp.tsx`, `DemoHero.tsx`, `IdentityStrip.tsx`, `AboutSection`, `AdvisorySection`, `ShopSection`, `NewsletterSection`; `src/cms/usePaoHero.ts`, `paoHero.ts`, `usePaoPage`, `PaoCmsProvider`, `PaoCatalogProvider` | Bloque `hero` de página `inicio` vía API CMS (con caché localStorage) + fallback `paoDefaultHeroContent`; resto de secciones desde bloques CMS con fallbacks | No (no existe en repo) | `DemoHero`, `DemoHeader/Footer`, secciones de landing, `PaoCmsPreview`, mapper de bloques | Servir CMS vía BFF con `x-storefront-key` server-side; definir política de fallback (no mostrar datos demo si API responde error de credencial); SEO/OG/imágenes optimizadas por BFF |
| 2 | Sobre mí | `src/ecosystem/AboutPage.tsx`, `DemoApp` bloque `about`, `usePaoPage("sobre-mi")`, `pageIntro`, `about` | Bloques CMS `about`/`pageIntro` + fallbacks `paoLanding.ts` | No | `AboutPage`, `PaoImage`, bloques CMS | BFF CMS; contenido editable por bloques/globales; publicar/borrador desde admin; imágenes públicas desde Commerce |
| 3 | Asesorías | `AdvisoryPage.tsx`, `AdvisoryDetailPage.tsx`, `VisaAdvisoriesPage.tsx`, `VisaAdvisoryCard.tsx`, `BookingModal.tsx`, `BookingCheckoutPage.tsx`, `bookingApi.ts`, `PaoCatalogProvider` (mapea `BOOKABLE_SERVICE`/`SERVICE`), `PaoEcosystemProvider` | Productos tipo `BOOKABLE_SERVICE`/`SERVICE` desde `/catalog` + detalle por slug cacheado; servicios de reserva desde `GET /bookings/services`; fallback `staticAdvisories` | No | Tarjetas asesoría, detalle, modal de reserva, checkout reserva, UI dates/timezone | BFF unificado catálogo+bookings; usar endpoints por slug en vez de solo caché; validar features/availability/zonas horarias; mantener diseño |
| 4 | Shop | `ShopPage.tsx`, `PaoCatalogProvider.tsx`, `ui.tsx` (`ProductCard`, `SectionLabel`, etc.), `src/cms/paoLanding.ts` | `GET /catalog?pageSize=100` (cache local) + fallback `staticProducts`; categorías desde respuesta catalog; bloque CMS `shop` | No | `ShopPage`, tarjetas, filtros de categoría, grilla responsive | BFF catálogo con paginación/filtros reales, no limitar a 100; ocultar/errores degradados; cachear con ETag/invalidación; imágenes optimizadas |
| 5 | Categorías | `PaoCatalogProvider.tsx` (mapea categorías de respuesta catalog), `ShopPage.tsx`, `src/ecosystem/data.ts` (`staticCategories`) | `catalog.categories` (solo categorías PUBLICADAS/visibles desde backend) + fallback estático | No | Filtros/chips de categorías | BFF catálogo/categorías; revisar incidencia Commerce de categoría no reflejada en producto publicado; añadir imagen/SEO de categoría (hoy DTO `categorySnapshot` no incluye URL de imagen resuelta) |
| 6 | Detalle de producto | `ProductPage.tsx`, `AdvisoryDetailPage.tsx` (recomendaciones), `ui.tsx`, `PaoImage`/`paoImage` | Producto desde caché de `PaoCatalogProvider` (`products.find(slug)`) y recomendaciones estáticas/locales; `GET .../catalog/products/:slug` existe pero no se usa actualmente en el flujo directo | No | Galería, selector cantidad, bloque de compra, recomendados | BFF `catalog/products/:slug` y `/related`; soportar `digitalPolicy`/atributos, SEO/metadatos, imágenes optimizadas, estados agotado/no publicado; eliminar dependencia de caché para datos frescos |
| 7 | Carrito | `src/commerce/api.ts`, `PaoEcosystemProvider.tsx`, `CartDrawer.tsx`, `store.tsx` | API Commerce cart (`POST/GET /cart`, items, validate, clear); token de carrito en localStorage, header `x-cart-token` | No | `CartDrawer`, resumen, estados de issues | Migrar a BFF con cookie/sesión y CSRF; no exponer token crudo en localStorage; manejo de carrito invitado→autenticado/merge; reintentos idempotentes |
| 8 | Checkout | `CheckoutPage.tsx`, `ConfirmationPage.tsx`, `src/commerce/api.ts` (`submitCheckout`, `fetchPublicOrder`), `src/commerce/bookingApi.ts` (pagos/métodos), `data.ts` (países/datos) | `POST /checkout` con carrito y datos, `expectedTotalCents/Currency`, `idempotencyKey`, `acceptedTerms`; pedido público con token; pagos Sandbox (`payment-methods`, `payments`, `sandbox-simulate`) | No | Formulario checkout, resumen, confirmación, polling, modales | BFF orquesta checkout/pagos; validar totales en servidor; ocultar tokens/accessToken en cookie server-side; mostrar métodos reales; no exponer credenciales; pruebas sandbox |
| 9 | Contacto | `DemoFooter.tsx` (mailto/redes), `NewsletterSection.tsx` (formulario local), `paoLanding.ts` bloque newsletter, `DemoApp` | Email/redes desde footer CMS/global con fallback; newsletter sin endpoint detectado (solo UI/local storage) | No | Footer, newsletter form | Definir si newsletter se integra a Commerce/notificaciones (hoy no existe endpoint storefront de suscripción); BFF/endpoint o dejar externo; validar datos de contacto desde globales CMS |
| 10 | Cuenta del comprador | `PaoAccountPages.tsx` (`AccountOverviewPage`, `AccountProfilePage`, `AccountDownloadsPage`, `AccountDownloadsTokenPage`, `AccountActionPage`), `AccountOrdersPage.tsx`, `AccountLayout.tsx`, `AuthModal.tsx`, `portalApi.ts` | API Commerce portal (`/account`, `/orders`, perfil/contraseña, verify/recover); token JWT en localStorage; `demoUser` visual de sesión | No | `AccountLayout`, páginas de perfil/pedidos/descargas, `AuthModal` | BFF con cookie HttpOnly/CSRF; no guardar JWT en localStorage; validar sesión/expiración; pasar token de descarga por BFF; limpiar token de URL |
| 11 | Descargas digitales | `PaoAccountPages.tsx` (`AccountDownloadsPage`, `AccountDownloadsTokenPage`), `portalApi.ts` | `GET /account` (grants/downloads), `POST /account/downloads/:grantId/token`, `POST /downloads/resolve`, `POST /downloads/recover`, `POST /downloads/:grantId/file` con `x-download-token` (Blob) | No | Lista de grants, estados, botón descarga, página de link temporal | BFF de descarga con sesión/cookie y token de un solo uso; no token en query (o limpiar URL); parsear `Content-Disposition` RFC 5987; streaming/progreso/errores claros; no exponer JWT; validar límites/expiración/versión |
| 12 | Calendario y reservas | `AdvisoryDetailPage.tsx`, `BookingModal.tsx`, `BookingCheckoutPage.tsx`, `BookingConfirmationPage.tsx`, `AccountAdvisoriesPage.tsx`, `ReservationManageModal.tsx`, `bookingApi.ts` | Endpoints Storefront `bookings/services`, availability, holds, checkout, confirmation, mine, reschedule/cancel, ICS; pagos por pedido | No | Calendario/slots, modal de hold/checkout, confirmación, gestión de reservas | BFF reservas con sesión/cookie; validar timezone `America/Guayaquil`, pricePending, preguntas, disponibilidad real; ocultar tokens en storage; pagos sandbox; ICS sin JWT |
| 13 | Menús, header y footer | `DemoHeader.tsx`, `DemoFooter.tsx`, `PaoCmsProvider.tsx` (`header`, `headerMenu`, `footer`, `footerMenu`, `logoUrl`, `normalizeMenuHref`), `main.tsx` | `GET /v1/storefront/sites/:siteKey` menús `HEADER`/`FOOTER` + cache localStorage + fallback estático | No | `DemoHeader`, `DemoFooter`, normalización de links internos/anclas | BFF CMS; no exponer credencial; invalidación de caché tras publicar; soportar nuevos menús/globales; SEO |
| 14 | SEO y metadatos | `index.html` (title/meta/favicon base), componentes de páginas; no hay gestor de `<head>` por página/producto; `src/cms/paoLanding`/`PageIntro` pueden portar SEO | Estático en `index.html` + datos CMS (`seo` en páginas/productos disponible en Commerce pero no aplicado en Pao) | No | Layout/SEO helpers (por crear en 10A.3) | Aplicar title/description/OG/canonical/indexable desde Commerce para home, páginas CMS, producto, categoría y legales; sitemap/robots; mantener dominio `dev.pbarzallo...`/`pbarzallo...`; evitar `noindex` accidental |
| 15 | Identidad visual y multimedia | `src/styles/*`, `index.html` (fuentes Google), Tailwind theme (`pao-wine`, `pao-ivory`, `pao-butter`, `pao-surface`, `font-pao-display/body`), `public/pao/*` (imágenes optimizadas/originales), `DemoHero`, `PaoImage`/`paoImage` | Assets estáticos `public/pao` + assets CMS por ID (`assets` map de Commerce) con URLs públicas `/api/uploads/...` | No | Design system Pao, animaciones, imágenes responsive | Mantener exactamente estilos/animaciones; resolver imágenes CMS vía BFF/CDN con `srcset`/WebP; conservar originales; no romper imágenes locales; fallback visual |

### 3.11 Observaciones de calidad/riesgo en Pao
- La doble naturaleza `/` (propuesta UNYX) y `/demo` (web Pao) debe aclararse antes de publicar en dominio de Pao: el dominio `https://dev.pbarzallo.unyxsolutions.com` debe servir la web Pao (posiblemente `/demo` o build separado); actualmente `/` no es la web Pao.
- Fallbacks silenciosos a datos estáticos ante errores de API pueden ocultar 401/CORS y mostrar contenido desactualizado; en BFF deben diferenciarse estados de error reales y modo explícito de contingencia.
- No hay tests de integración de clientes Commerce; solo `paoHero.test.ts` y `DemoHero.test.tsx` (render/hero).
- `localStorage` de tokens y `sessionStorage` de pedidos/booking; sin CSP detectable en `index.html`/Nginx; sin headers de seguridad Nginx del proyecto Pao (no se auditó si el proxy Traefik los añade).
- No hay manejo de renovación de sesión; JWT expirado produce errores en UI; BFF debe gestionar 401 y limpiar cookie.

## 4. Auditoría de UNYX Commerce Storefront (resumen)

Detalle y matriz completa en `CONTRATO_API_STOREFRONT.md`. Puntos clave verificados en código:
- **Base:** `/api/v1/storefront/sites/:siteKey` para CMS, catálogo, carrito, checkout, pedidos, compradores, descargas, reservas y pagos; webhook `/api/v1/payments/webhooks/:provider/:configId`.
- **Autenticación Storefront:** `requireStorefrontModule(module)` resuelve sitio por `siteKey` (slug/id/dominio) y si existen credenciales Storefront (`StorefrontCredential`) exige `x-storefront-key` o `Authorization: Bearer <key>` activo con hash SHA-256; valida origen contra `allowedOrigins` de la credencial y `CORS_ORIGIN`/`STOREFRONT_ALLOWED_ORIGINS`; actualiza `lastUsedAt`; verifica estado tenant/site y módulo habilitado (con excepción de superadmin para admin). Sin credenciales, acceso público por sitio publicado.
- **Módulos:** `CMS`, `CATALOG`, `PAYMENTS`, `BUYER_MANAGEMENT`, `BOOKINGS`; validados por sitio y bloquean 403 si no habilitados.
- **Publicación:** catálogo solo `Product.status=PUBLISHED`, `visible=true`, `publishedData` congelado; categorías `PUBLISHED`/visibles; páginas publicadas; algunos `isDevTestBlocked` excluidos.
- **Errores:** JSON `{ error | message, code, requestId? }`; `errorHandler` + `requestId`/`correlationId`; 401/403/404/409/422/429/5xx.
- **Caché CMS/catálogo:** `Cache-Control`/ETag en catálogo y storefront; `sendCached` en catálogo; páginas/site service.
- **Comprador:** JWT `aud:"customer"` + `sessionVersion`, `customerFromRequest`; rate limiter en portal; tokens de descarga opacos hasheados.
- **Público/privado:** imágenes públicas por `/api/uploads/:tenantId/:siteId/:fileName` (optimizado WebP con Content-Type real); privados sin URL pública, solo descarga autenticada (admin Bearer; comprador token/grant).
- **Faltantes verificados:** no hay `Coupon` (modelo/rutas) ni endpoints Storefront de cupones; no hay endpoints Storefront de notificaciones (solo outbox/worker y correos); no hay endpoint de precios independiente ni de facetas; no hay endpoint de suscripción newsletter; el endpoint de detalle de producto devuelve `{product, related, assets}` sin `categories` embebidas resueltas; `GET /orders/:orderNumber` requiere `x-order-token` (no sesión únicamente); no hay endpoint de historial de notificaciones.

## 5. Arquitectura de integración y transición (resumen)

Detalle en `ARQUITECTURA_INTEGRACION_STOREFRONT.md`, `MATRIZ_INTEGRACION_STRAPI_COMMERCE.md` y `PLAN_IMPLEMENTACION_FASE10.md`.

### 5.1 Decisión recomendada
- **No migrar de framework.** Conservar React/Vite/Tailwind y el diseño; incorporar **BFF Node ligero en el mismo repo** (por ejemplo Express/Fastify con `http-proxy` selectivo o endpoints tipados) como servicio adicional en Docker Compose detrás de Nginx/Traefik:
  `Navegador → Nginx/Traefik (Pao) → BFF Pao (Node) → UNYX Commerce API → UNYX Storage`.
- El BFF es el único que conoce `UNYX_STOREFRONT_KEY`; el navegador solo conoce su propia cookie de sesión. Se eliminan llamadas directas del navegador a Commerce y los tokens de sesión/carrito de `localStorage`.
- Alternativa mínima intermedia (solo si se requiere urgente): proxy Nginx que añada `x-storefront-key` server-side. **No recomendada como solución final** porque no resuelve sesión HttpOnly, CSRF, ocultar tokens de comprador, adaptadores ni caché; puede servir como paso temporal 10A.2 si se acepta deuda.
- Otras alternativas evaluadas: reutilizar un backend existente de Pao (no existe), server-side de framework (Vite no tiene runtime server; migrar a Next/Remix sería alto retrabajo y riesgo visual), mantener Strapi (no está en repo y se busca retirarlo progresivamente).

### 5.2 Estrategia Strapi
- No hay Strapi en el repo disponible; no se puede inventariar content-types reales. La matriz `MATRIZ_INTEGRACION_STRAPI_COMMERCE.md` mapea los modelos de contenido verificados actualmente (Pao CMS/static/ecosystem) contra modelos Commerce y deja marcado qué faltaría confirmar del Strapi real. Transición progresiva con doble lectura/feature flags, manteniendo Strapi operativo hasta validar Commerce; nunca borrar Strapi desde esta fase.

## 6. Incidencias pendientes de Commerce (backlog, no corregidas)

Agregadas en `docs/BACKLOG.md`:
1. Categoría seleccionada persiste al reabrir producto pero no aparece en listado de productos: revisar `publishedData` y `categoryIds` en producto publicado (`getStorefrontCatalog` filtra `categoryIds` contra categorías publicadas; si la categoría no quedó publicada/actualizada o el snapshot no incluyó el ID, desaparece del listado). Verificar flujo `publishProduct`/`publishCategory` y snapshot.
2. Editor muestra «cambios sin publicar» tras publicar: revisar comparación `draft` vs `publishedData`/`updatedAt`/hash; probablemente campos derivados/normalizados o `updatedAt` posterior al publish.
3. Campos monetarios administrativos en centavos: UI debe aceptar dólares con 2 decimales, convertir con aritmética segura (string→centavos sin flotantes) manteniendo enteros en backend/DB; validar en frontend/backend y no romper precios existentes.

## 7. Riesgos y bloqueantes

| Riesgo/Bloqueante | Impacto | Mitigación propuesta |
|---|---|---|
| Falta `x-storefront-key` en Pao y credencial activa | Todas las llamadas Storefront fallan 401; fallbacks ocultan el problema | BFF server-side con credencial en secreto (10A.2); proxy temporal solo si se aprueba |
| CORS sin origen configurado / URL absoluta | Bloqueo navegador en producción | BFF same-origin `/api/pao`; CORS cerrado a dominio Pao |
| Tokens de comprador/carrito en `localStorage` | Robo por XSS; sesión sin revocación centralizada | Cookie HttpOnly/Secure/SameSite + session store/CSRF en BFF |
| Ruta solicitada y Strapi no disponibles | No se puede inventariar Strapi real | Solicitar repo/ruta exacta; matriz parcial marcada; no asumir |
| Fallbacks estáticos silenciosos | Contenido desactualizado/errores ocultos | BFF con estados explícitos y métricas; fallback solo si se configura |
| Categoría no aparece en listado publicado | Filtros/UX incompletos | Incidencia registrada para corrección antes de 10A.3 |
| Cupones/notificaciones Storefront inexistentes | Funcionalidades comerciales futuras bloqueadas | No prometer en 10A.2–10A.4; diseñar endpoint/modelo en fase aprobada |
| Pagos reales | Riesgo financiero | Mantener Sandbox en 10A.4; 10B define producción con aprobación |
| Falta de pruebas reales E2E en este entorno | Validación incompleta | Playwright/E2E en staging con datos de prueba; no usar datos reales de Pao |

## 8. Decisiones que requieren aprobación explícita

1. Confirmar la ruta/repositorio real de Pao (¿`Paola Barzallo Luxviajes/paola_luxviajes_demo` es el proyecto correcto? ¿existe un repo Strapi aparte en `demos_unyx/Paola Barzallo/paola` no disponible aquí?).
2. Aprobar la arquitectura BFF ligero Node en el mismo repo Pao vs proxy Nginx temporal (recomendado BFF).
3. Aprobar variables/gestión de secretos (`UNYX_STOREFRONT_KEY` en `.env`/secret manager del VPS, nunca `VITE_`).
4. Aprobar dominio de publicación: la raíz `/` actualmente es propuesta comercial; definir si Pao servirá `/demo` o si se reconfigura build para que `/` sea la web Pao en `dev.pbarzallo...`.
5. Aprobar modelo de sesión de comprador en BFF (cookie HttpOnly + almacén server-side vs JWT cifrado en cookie) y política CSRF.
6. Aprobar alcance de 10A.2: solo catálogo/CMS lectura inicialmente o incluir carrito/checkout; y qué fallbacks estáticos se mantienen.
7. Autorizar acceso al esquema/contenido Strapi si existe, para completar matriz y plan de migración.
8. Aprobar criterios de aceptación y rollback por fase; no avanzar a 10A.2 sin aceptación de este informe.

## 9. Recomendación concreta para iniciar 10A.2

Iniciar **10A.2 — Conexión segura y consumo de catálogo** únicamente tras aprobación:
1. Crear BFF Pao (Node) con endpoints `/api/pao/cms/site`, `/api/pao/cms/pages/:slug`, `/api/pao/catalog`, `/api/pao/catalog/products/:slug`, `/api/pao/catalog/categories`, `/api/pao/catalog/featured`, `/api/pao/catalog/products/:slug/related` que inyecte `x-storefront-key` desde secreto server-side, valide sitio `pao-barzallo`, configure timeouts, caché/ETag e invalidación y mapee errores.
2. Sustituir en Pao `PaoCmsProvider`/`PaoCatalogProvider` y `usePaoHero` las llamadas directas por el cliente BFF same-origin; mantener fallbacks solo como modo explícito de contingencia.
3. Configurar Docker Compose/Nginx de Pao: Nginx sirve SPA y proxya `/api/pao/` al BFF; BFF en red interna; Traefik sigue delante sin cambios globales.
4. Pruebas: unitarias de mapeo/adaptadores, contract tests contra mocks/fixtures de Commerce, verificación en staging con `x-storefront-key` real sin exponerla, y comprobación de que `dev.pbarzallo...` carga home/CMS/catálogo/producto con el diseño intacto.
5. Rollback: feature flag/entorno que permite volver a datos estáticos o al cliente anterior; nunca afecta a Commerce ni a la web productiva existente.

## 10. Archivos analizados (principales)

**Commerce:** `apps/backend/src/app.ts`, `middleware/auth.ts`, `middleware/errorHandler.ts`, `modules/provisioning/siteModules.ts`, `modules/storefront/storefront.{routes,controller,service}.ts`, `modules/commerce/commerce.{routes,controller,service,schemas,cart.service,orders.service,sales.controller,portal.routes,portal.controller,portal.service,fulfillment.service}.ts`, `modules/payments/payments.{routes,controller,service,schemas}.ts`, `modules/bookings/bookings.{routes,controller,service,schemas}.ts`, `storage/storage.service.ts`, `prisma/schema.prisma`, tests/unitarios relevantes, docs maestros v0.17–v0.21.

**Pao Barzallo:** `package.json`, `vite.config.ts`, `index.html`, `Dockerfile`, `docker-compose.yml`, `nginx.conf`, `deploy.sh`, `DEPLOY.md`, `.env*.example`, `src/main.tsx`, `src/App.tsx`, `src/demo/*` (DemoApp, DemoHeader, DemoFooter, DemoHero, secciones, legalData), `src/ecosystem/*` (PaoEcosystemProvider, store, data, EcosystemApp, ShopPage, ProductPage, CartDrawer, CheckoutPage, ConfirmationPage, AuthModal, PaoAccountPages, AccountOrdersPage, AccountAdvisoriesPage, Advisory*, VisaAdvisory*, Booking*, ReservationManageModal, ui), `src/cms/*` (PaoCmsProvider, PaoCatalogProvider, PaoHero/usePaoHero, paoLanding, PaoCmsPreview, tests), `src/commerce/{api,portalApi,bookingApi}.ts`, `src/styles`, `public/pao`, tests Pao.

## 11. Documentos generados

1. `docs/FASE10A_1_AUDITORIA_PAO_BARZALLO.md` (este documento)
2. `docs/CONTRATO_API_STOREFRONT.md`
3. `docs/MATRIZ_INTEGRACION_STRAPI_COMMERCE.md`
4. `docs/ARQUITECTURA_INTEGRACION_STOREFRONT.md`
5. `docs/PLAN_IMPLEMENTACION_FASE10.md`

No se creó ningún archivo de código ni se modificó configuración; los documentos quedan sin commit/push a la espera de autorización.
