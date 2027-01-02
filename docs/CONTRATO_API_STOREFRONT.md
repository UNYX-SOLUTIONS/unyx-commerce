# CONTRATO API STOREFRONT — UNYX Commerce (verificado en código)

**Fecha:** 2026-01-02  
**Alcance:** contrato real implementado en `apps/backend` (commit `c3c519a`), verificado en rutas/controladores/servicios/schemas y no solo en documentación. No se inventaron endpoints. Las ausencias se marcan explícitamente.

## 1. Base, autenticación y reglas transversales

### 1.1 Prefijos reales (montaje en `apps/backend/src/app.ts`)
| Prefijo | Router | Uso |
|---|---|---|
| `/api/v1/storefront` | `storefrontRouter` | CMS público: sitio, páginas, menús |
| `/api/v1/storefront/sites` | `commerceStorefrontRouter` | Catálogo, carrito, checkout, pedidos |
| `/api/v1/storefront/sites` | `portalPublicRouter` | Compradores, cuenta, descargas |
| `/api/v1/storefront/sites` | `bookingsStorefrontRouter` | Servicios, disponibilidad, reservas |
| `/api/v1/storefront/sites` | `paymentsStorefrontRouter` | Métodos de pago, pagos, simulación sandbox |
| `/api/v1/payments/webhooks` | `paymentsWebhookRouter` | Webhook de pagos (proveedor/config) |
| `/api/v1/admin/*` | routers admin | No Storefront; requieren JWT admin y permisos CMS/rol |

La ruta pública resultante es uniforme: **`/api/v1/storefront/sites/:siteKey/<recurso>`** (CMS usa `/api/v1/storefront/sites/:siteKey` también).

### 1.2 Autenticación Storefront (`requireStorefrontModule`, `modules/provisioning/siteModules.ts`)
1. Resuelve el sitio por `id`, `slug` (case-insensitive) o `domain` desde `:siteKey`.
2. Verifica estado operativo tenant/site (`assertSiteOperationalState`); sitio/tenant no publicados/suspendidos → error.
3. Consulta `StorefrontCredential` del sitio:
   - **Si el sitio tiene cualquier credencial registrada** (activa, revocada o expirada), exige una credencial activa en:
     - header `x-storefront-key: <key>`, o
     - `Authorization: Bearer <storefront-key>`.
   - Sin header → `401 STOREFRONT_CREDENTIAL_REQUIRED`; prefijo/hash inválido, revocada o expirada → `401 STOREFRONT_CREDENTIAL_INVALID`.
   - La comparación es por prefijo + hash SHA-256 con `timingSafeEqual`; se actualiza `lastUsedAt` best-effort.
   - Si la credencial tiene `allowedOrigins` y la petición trae header `Origin`, se exige pertenencia a la lista; si no → `403 STOREFRONT_ORIGIN_NOT_ALLOWED`.
   - **Pao Barzallo (`unyx-commerce-pao-dev`) tiene credencial activa** → todas las rutas Storefront requieren `x-storefront-key`; el frontend actual de Pao no lo envía (ver auditoría).
4. Si el sitio no tiene credenciales, mantiene compatibilidad pública por siteKey (comportamiento legado).
5. Verifica módulo habilitado del sitio (`CMS`, `CATALOG`, `PAYMENTS`, `BUYER_MANAGEMENT`, `BOOKINGS`); si no → `403 MODULE_DISABLED`.
6. **CORS** (`apps/backend/src/app.ts`): `cors` con orígenes de `CORS_ORIGIN` + `STOREFRONT_ALLOWED_ORIGINS` (lista separada por comas); `credentials: true`; si no hay orígenes configurados, el navegador cross-origin puede ser rechazado. En Pao el BFF evitará CORS del navegador.

### 1.3 Autenticación de comprador y tokens específicos
- **JWT de comprador** (`aud: "customer"`): se obtiene en `POST /customers/login` (y al cambiar contraseña se devuelve token nuevo). Se envía en `Authorization: Bearer <jwt>`. Se verifica firma, `aud`, `sessionVersion` contra `Customer.sessionVersion`, estado `ACTIVE` y ámbito tenant/site (`verifyCustomerToken`/`customerFromRequest`). Un JWT admin no es aceptado como comprador.
- **`x-cart-token`**: token opaco de carrito (se emite al crear carrito; hash en BD), también aceptado en `body.cartToken` para algunas rutas. Sin JWT de sesión.
- **`x-order-token`**: token opaco derivado por site+idempotencyKey (`accessToken`) para consultar un pedido y operar pagos sin sesión.
- **`x-download-token`** o `body.token`: token opaco de descarga (hash en BD, expira, revocable) para resolver/descargar; no es JWT de sesión.
- **`x-booking-token` / `x-order-token`**: tokens opacos para calendario ICS de reserva; se rechaza explícitamente un JWT `eyJ...` en `query.token` (`400 JWT_IN_QUERY_NOT_ALLOWED`).
- Los endpoints públicos de comprador tienen rate limit (portal `40/min`; bookings `120`, holds `45`, checkout `30`, actions `20`; payments `60`).

### 1.4 Convenciones de respuesta, errores y caché
- Éxito: JSON; listados envuelven `{ data: [...], total, page, pageSize, ... }` según recurso; catálogo devuelve `{ categories, data, total, page, pageSize, featured, assets }`; producto `{ product, related, assets }`; CMS devuelve el objeto de sitio/página/menú.
- Errores: `errorHandler` responde `{ error, code, requestId?, correlationId? }` (algunos middleware legacy usan `message` además). Códigos relevantes: `SITE_REQUIRED`, `SITE_NOT_FOUND`, `SITE_NOT_OPERATIONAL`, `STOREFRONT_CREDENTIAL_REQUIRED`, `STOREFRONT_CREDENTIAL_INVALID`, `STOREFRONT_ORIGIN_NOT_ALLOWED`, `MODULE_DISABLED`, `VALIDATION_ERROR`, `NOT_FOUND`, `CONFLICT`, `CUSTOMER_AUTH_REQUIRED`, `DOWNLOAD_TOKEN_*`, `DOWNLOAD_LIMIT_REACHED`, `ACCESS_EXPIRED`, `GRANT_REVOKED`, `CART_EMPTY`, `PRODUCT_NOT_AVAILABLE`, `ORDER_NOT_FOUND`, etc.
- Caché: `sendPublishedJson`/`sendCached` aplican `Cache-Control: public, max-age=0, must-revalidate` + `ETag` (304 con `If-None-Match`) en site/pages/menus/catálogo/producto/categorías/featured/related. Respuestas privadas (cuenta, pedidos, pagos, descargas) usan `Cache-Control: private, no-store`.
- Imágenes públicas: los assets devueltos incluyen `{ id, url: "/api/uploads/:tenantId/:siteId/:fileName", altText, width?, height? }`; el archivo se sirve con Content-Type real/ETag/`nosniff`. Privados nunca aparecen con URL pública.

## 2. Matriz de endpoints reales

> Auth column: `Storefront(module)` = `requireStorefrontModule`; si hay credencial activa requiere `x-storefront-key`/Bearer Storefront. `Customer` = JWT comprador `Authorization: Bearer`. `OrderHeader` = `x-order-token`. `CartHeader` = `x-cart-token`. `DownloadToken` = `x-download-token` o body. `Public*` = sin sesión, sujeto a Storefront(module).

### 2.1 Configuración del sitio, identidad visual, páginas CMS, bloques, menús y globales
| Método | Ruta exacta | Auth | Parámetros | Respuesta (real) | Implementación | Estado |
|---|---|---|---|---|---|---|
| GET | `/api/v1/storefront/sites/:siteKey` | Storefront(CMS) | `siteKey` (slug/id/domain) | Datos publicados del sitio: `site`/`tenant`, tema/identidad (`theme`/tokens), `menus` (HEADER/FOOTER con items), `globals`, `assets`/módulos; ETag/304 | `modules/storefront/storefront.{routes,controller,service}.ts` | Funcional |
| GET | `/api/v1/storefront/sites/:siteKey/pages/:slug` | Storefront(CMS) | `slug` de página publicada | Página publicada: título/SEO, `blocks` con `type`, `schemaVersion`, `props`, `assets`, orden/visibilidad | `storefront.service.ts` (`getStorefrontPage`) | Funcional |
| GET | `/api/v1/storefront/sites/:siteKey/menus/:location` | Storefront(CMS) | `location` ∈ `HEADER`, `FOOTER` (case-insensitive) | Menú con items/labels/hrefs/orden/visibilidad | `storefront.service.ts` (`getStorefrontMenu`) | Funcional |
| — | Bloques de contenido | — | — | No hay endpoint independiente `/blocks`: los bloques vienen embebidos en `pages/:slug` y en el sitio | — | Embebido (no inexistente) |
| — | Globales | — | — | No hay endpoint `/globals` independiente en el contrato verificado; se exponen dentro de `/sites/:siteKey` (y/o páginas) | `storefront.service.ts` | Parcial/embebido: confirmar forma exacta en `getStorefrontSite` |
| — | Identidad visual | — | — | Tema/logo/fuentes/colores vienen en el payload de sitio (`theme`) y assets; no hay `/theme` ni `/branding` | — | Embebido |

### 2.2 Categorías, productos, relacionados y precios
| Método | Ruta exacta | Auth | Parámetros | Respuesta (real) | Implementación | Estado |
|---|---|---|---|---|---|---|
| GET | `/api/v1/storefront/sites/:siteKey/catalog` | Storefront(CATALOG) | query: `category` (slug o id; `"todos"`), `search`, `featured=true`, `sort` (`price_asc`, `price_desc`, `name`; default orden), `page` (>=1), `pageSize` (1..100, default 20) | `{ categories, data: [product+offer], total, page, pageSize, featured, assets }`; solo productos PUBLICADOS/visibles del sitio y tipos permitidos por módulos; filtro por categoría incluye descendientes; búsqueda por texto; `assets` mapa id→URL | `commerce.service.ts` `getStorefrontCatalog`, `commerce.controller.ts` | Funcional (limitación: filtra en memoria; 100 máx por página; no facets) |
| GET | `/api/v1/storefront/sites/:siteKey/catalog/products/:slug` | Storefront(CATALOG) | `slug` producto publicado | `{ product: {...publicProduct, offer}, related: [..], assets }`; 404 `PRODUCT_NOT_FOUND` si no publicado/visible/tipo no permitido/dev test bloqueado | `getStorefrontProduct`, `publicProduct` | Funcional |
| GET | `/api/v1/storefront/sites/:siteKey/catalog/categories` | Storefront(CATALOG) | — | `{ data: [category] }` solo `PUBLISHED` + `visible` del sitio, ordenadas | `storefrontCategories` | Funcional |
| GET | `/api/v1/storefront/sites/:siteKey/catalog/featured` | Storefront(CATALOG) | — | `{ data: [product+offer] }` productos `featured` publicados | `storefrontFeatured` | Funcional |
| GET | `/api/v1/storefront/sites/:siteKey/catalog/products/:slug/related` | Storefront(CATALOG) | `slug` | `{ data: [related products+offer] }` | `storefrontRelated` | Funcional |
| — | Precios | — | — | No hay endpoint `/prices`: precios vienen en `priceCents`, `compareAtPriceCents`, `currency` y `offer` calculado (`evaluateProductOffer`) dentro de producto/catálogo/carrito | `commerce.service.ts` | Embebido |

Forma de producto (ver `publicProduct`): `id, name, slug, sku, type (DIGITAL/PHYSICAL/SERVICE/BOOKABLE_SERVICE), shortDescription, description, primaryImageId, priceCents, compareAtPriceCents, currency, availability, visible, featured, sortOrder, attributes, seo, categoryIds (filtrados a categorías publicadas), images [{mediaAssetId, altText, position}], variants (activas), relatedProductIds, publishedAt, offer`; en `publishedData` se congela la versión publicada.

### 2.3 Carrito
Todas bajo `Storefront(CATALOG)`; token en `x-cart-token`/`body.cartToken`; respuesta `{ cart: { id, status, currency, expiresAt, items: [...] }, summary: { currency, subtotalCents, discountCents, taxCents, totalCents, itemCount, issues, priceChanged, canCheckout }, token? }` (`serializeCart`/`computeCartState`).
| Método | Ruta exacta | Auth | Body/params | Estado |
|---|---|---|---|---|
| POST | `/api/v1/storefront/sites/:siteKey/cart` | Storefront(CATALOG), Customer opcional | `{}` (si hay customer usa/crea su carrito; si no crea invitado y devuelve `token`) | Funcional |
| GET | `/api/v1/storefront/sites/:siteKey/cart` | Storefront(CATALOG), Customer opcional/CartHeader | — | Funcional |
| POST | `/api/v1/storefront/sites/:siteKey/cart/items` | Storefront(CATALOG), cart header/customer | `{ productId, variantId?, quantity? (1..99) }`; valida producto comprable, stock/availability, digital maxPerOrder (default 1) | Funcional |
| PATCH | `/api/v1/storefront/sites/:siteKey/cart/items/:itemId` | ídem | `{ quantity (1..99) }`; valida límite digital | Funcional |
| DELETE | `/api/v1/storefront/sites/:siteKey/cart/items/:itemId` | ídem | — | Funcional |
| DELETE | `/api/v1/storefront/sites/:siteKey/cart` | ídem | — | Funcional |
| POST | `/api/v1/storefront/sites/:siteKey/cart/validate` | ídem | `{}` | Funcional (recalcula issues/precio) |
| POST | `/api/v1/storefront/sites/:siteKey/cart/merge` | Storefront(CATALOG) + **Customer obligatorio** + CartHeader | `{}`; requiere `x-cart-token` de invitado | Funcional |

### 2.4 Checkout, pedidos, cupones y notificaciones
| Método | Ruta exacta | Auth | Body/params | Respuesta | Implementación | Estado |
|---|---|---|---|---|---|---|
| POST | `/api/v1/storefront/sites/:siteKey/checkout` | Storefront(CATALOG) + `requireStorefrontModule("PAYMENTS")`; Customer opcional; CartHeader opcional | body validado `checkoutSchema`: `firstName,lastName,email,phone?,country?,idType?,idNumber?,billing?,marketingOptIn,acceptedTerms:true,termsVersion,expectedTotalCents,expectedCurrency,idempotencyKey(8..128)` | `{ order: publicOrder, accessToken }`; 201; crea pedido y descuenta/inactiva? carrito (ver `createOrder`); idempotente por `siteId_idempotencyKey`; valida total/currency; no entrega digital hasta pago confirmado | `commerce.sales.controller.ts` `checkout`, `commerce.orders.service.ts` `createOrder` | Funcional |
| GET | `/api/v1/storefront/sites/:siteKey/orders` | Storefront(CATALOG) + **Customer** | — | `{ data: [publicOrder...] }` (historial compras; `Cache-Control: private,no-store`) | `listMyOrders`, `listCustomerOrders` | Funcional |
| GET | `/api/v1/storefront/sites/:siteKey/orders/:orderNumber` | Storefront(CATALOG) + `x-order-token` obligatorio | header `x-order-token` | `publicOrder`: `id,orderNumber,status,paymentStatus,fulfillmentStatus,currency,subtotalCents,discountCents,taxCents,totalCents,buyer{firstName,lastName,email},createdAt,updatedAt,items[...]`; 404 si token inválido | `getPublicOrder` | Funcional |
| — | Cupones | — | — | **NO EXISTE**: no hay modelo Prisma `Coupon` ni rutas/endpoint Storefront de cupones; `discountCents` existe en carrito/pedido pero sin motor de cupones verificado | búsqueda en `prisma/schema.prisma` y `src` | **Ausente — no prometerlo** |
| — | Notificaciones Storefront | — | — | **NO EXISTE endpoint Storefront de notificaciones/historial**; existen outbox/worker y envío de correos desde flujos de pedido/reserva/portal; no hay centro de notificaciones para el comprador | `modules/notifications`, worker | **Ausente/parcial (solo correo/outbox)** |
| — | Newsletter/suscripción | — | — | **NO EXISTE endpoint Storefront**; el formulario de Pao es local y sin persistencia verificada | — | **Ausente** |

### 2.5 Pagos Sandbox y producción
Base `/api/v1/storefront/sites/:siteKey/orders/:orderNumber/...`, `Storefront(PAYMENTS)`, `x-order-token` obligatorio, rate limit 60/min:
| Método | Ruta exacta | Body | Respuesta | Estado |
|---|---|---|---|---|
| GET | `/orders/:orderNumber/payment-methods` | — | `{ methods: [PaymentMethod], payable }`; si pedido no pagable `{ methods: [], payable:false, reason:"ORDER_NOT_PAYABLE" }`; `Cache-Control: private,no-store` | Funcional |
| POST | `/orders/:orderNumber/payments` | `createPaymentSchema`: `providerConfigId?, idempotencyKey (8..128), metadata?`; también acepta header `idempotency-key` | `{ payment, ... }` (201 o 200 si reutilizado) | Funcional |
| GET | `/orders/:orderNumber/payments/:paymentId` | — | Datos de pago del pedido (scope tenant/site/order) | Funcional |
| POST | `/orders/:orderNumber/payments/:paymentId/sandbox-simulate` | `{ outcome?: "approved"|"failed"|"cancelled"|"expired" }` (default approved) | Resultado de simulación Sandbox (webhook firmado interno/efecto en pedido) | Funcional (solo proveedor Sandbox habilitado) |
| POST | `/api/v1/payments/webhooks/:provider/:configId` | raw body + headers `x-sandbox-signature`, `x-sandbox-timestamp`, `content-type`, `user-agent` | Resultado de webhook (firma, idempotencia, conciliación) | Funcional (proveedor Sandbox; producción requiere configuración) |

### 2.6 Compradores: registro, login, recuperación, perfil e historial
Base `/api/v1/storefront/sites/:siteKey`, `Storefront(BUYER_MANAGEMENT)`, rate limit 40/min:
| Método | Ruta | Auth | Body/params | Respuesta | Estado |
|---|---|---|---|---|---|
| POST | `/customers/register` | Storefront(BUYER) | `customerRegisterSchema`: `firstName,lastName,email,password(8..200),phone?,marketingOptIn?` | 201 `{ message, ... }` (crea comprador; email verificación) | Funcional |
| POST | `/customers/login` | Storefront(BUYER) | `{ email, password }` | `{ token: JWT customer, customer:{id,email,firstName,lastName,phone?,marketingOptIn?} }` | Funcional |
| POST | `/customers/recover` | Storefront(BUYER) | `{ email }` | 202 mensaje genérico; envía token recuperación por correo | Funcional |
| POST | `/customers/resend-verification` | Storefront(BUYER) | `{ email }` | 202 | Funcional |
| POST | `/customers/verify` | Storefront(BUYER) | `{ token }` | `{ verified, message }` | Funcional |
| POST | `/customers/reset-password` | Storefront(BUYER) | `{ token, password }` | `{ message }`; invalida sesiones (`sessionVersion`) | Funcional |
| GET | `/account` | Customer | — | `{ profile{id,firstName,lastName,email,phone,marketingOptIn,emailVerified,createdAt}, orders[...], downloads[...] }`; `private,no-store` | Funcional |
| PATCH | `/account` | Customer | `profileSchema` (`firstName,lastName,phone?,marketingOptIn`) | Perfil actualizado | Funcional |
| POST | `/account/password` | Customer | `{ currentPassword, newPassword }` | `{ token }` nuevo JWT; invalida sesiones previas | Funcional |
| — | Historial de compras | — | — | Ver `GET /orders` y `GET /account` (incluye `orders`); no hay endpoint separado adicional | Funcional embebido |

### 2.7 Permisos de descarga y descargas digitales
| Método | Ruta | Auth | Body/params | Respuesta | Estado |
|---|---|---|---|---|---|
| POST | `/api/v1/storefront/sites/:siteKey/account/downloads/:grantId/token` | Customer + Storefront(BUYER) | `{}` | `{ token, expiresAt }` (DownloadToken opaco temporal para el grant) | Funcional |
| POST | `/api/v1/storefront/sites/:siteKey/downloads/resolve` | Storefront(BUYER) (público con token) | `{ token }` | `{ grantId, orderNumber, productName, assetVersion, environment, status, accessExpiresAt, maxDownloads, downloadsUsed, remaining, unlimited, canDownload, tokenExpiresAt }` | Funcional |
| POST | `/api/v1/storefront/sites/:siteKey/downloads/recover` | Storefront(BUYER) | `{ email }` | 202; reenvía instrucciones si hay grants vigentes | Funcional |
| POST | `/api/v1/storefront/sites/:siteKey/downloads/:grantId/file` | Storefront(BUYER) + `x-download-token` o `body.token` | — | Binario del archivo (`Content-Type` real, `Content-Disposition` RFC 5987, `Content-Length`, `Cache-Control: private,no-store`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Download-Kind: buyer`); incrementa atómicamente `downloadsUsed` tras validar grant/límite/expiración/versión/checksum; límite null=ilimitado, 0=ninguna, N=N; días null=sin vencimiento, 0=vence al emitirse, N=días; 429 `DOWNLOAD_LIMIT_REACHED`, 410 `ACCESS_EXPIRED`/token; 409 `ASSET_CORRUPTED`/`ASSET_VERSION_MISMATCH` | Funcional |
| POST | `/api/v1/storefront/sites/:siteKey/account/downloads/...` | — | — | No existe listado/descarga alternativa fuera de `/account`/`downloads/...` | — |
| — | Permisos de descarga admin | — | — | Fuera de Storefront: `/api/v1/admin/commerce/products/:id/assets` y `.../download` (JWT admin + `cms:read`, streaming, no consume límites) | Funcional (Fase 9B.4) |

### 2.8 Servicios, disponibilidad y reservas
Base `/api/v1/storefront/sites/:siteKey`, `Storefront(BOOKINGS)`, rate limits indicados; `Customer` opcional/solo en `/mine`; tokens opacos en headers o `query.token` solo ICS (se rechaza JWT):
| Método | Ruta | Auth/limit | Body/params | Respuesta | Estado |
|---|---|---|---|---|---|
| GET | `/bookings/services` | general 120/min | — | `{ data: PublicBookingService[] }` (servicios publicados/bookables con preguntas/precio/availabilityStatus) | Funcional |
| GET | `/bookings/services/:slug` | general | — | `{ service: PublicBookingService }` | Funcional |
| GET | `/bookings/services/:slug/availability` | general | query `from,to,timezone?` | `PublicAvailability`: `serviceId,productId,slug,timezone,displayTimezone,from,to,now,days[{date,timezone,displayTimezone,available,slots[{startsAt,endsAt,localTime,displayTime?,displayDate?}]}],publicCalendarPolicy` | Funcional |
| POST | `/bookings/holds` | hold 45/min | `{ serviceId? | serviceSlug?, startsAt }` | `{ holdToken, hold{id,serviceId,productId,slug,serviceName,startsAt,endsAt,timezone,expiresAt,ttlMinutes,priceCents,taxCents,totalCents,currency,localDate,localTime,displayDateTime,modality,durationMinutes} }` | Funcional |
| GET | `/bookings/holds/current` | general | hold token (header/query/body según handler) | Hold vigente o 404 | Funcional |
| POST | `/bookings/holds/release` | general | hold token | Libera hold | Funcional |
| POST | `/bookings/checkout` | checkout 30/min | body checkout reserva (holdToken, datos comprador, términos, idempotencia, respuestas) | `{ order, booking, accessToken, bookingAccessToken, paymentRequired, reused }` | Funcional |
| GET | `/bookings/confirmation/:identifier` | general | token/identifier (order/booking token) | Reserva/pedido de confirmación (según handler) | Funcional |
| GET | `/bookings/mine` | Customer + general | — | `{ upcoming: BookingDto[], past: BookingDto[] }` | Funcional |
| GET | `/bookings/mine/:id` | Customer + general | — | `BookingDto` con acciones/políticas/historial | Funcional |
| POST | `/bookings/mine/:id/reschedule` | Customer + action 20/min | body reprogramación | Reserva actualizada | Funcional |
| POST | `/bookings/mine/:id/cancel` | Customer + action 20/min | body cancelación (motivo?) | Reserva cancelada/estado | Funcional |
| GET | `/bookings/:bookingNumber/calendar.ics` | general + token opaco/header | `x-order-token`/`x-booking-token` o `?token=` opaco; JWT en query rechazado 400 | `text/calendar` adjunto, `Cache-Control: private,no-store`, `nosniff`, `no-referrer` | Funcional |
| — | Cupones en reservas | — | — | No existe | **Ausente** |

### 2.9 Resumen de endpoints/necesidades no existentes (verificado)
- **Cupones/descuentos**: no existe modelo ni endpoints; `discountCents` es campo de cálculo sin cupones.
- **Notificaciones Storefront**: no hay endpoints para que el comprador liste/lea notificaciones; solo outbox/correos.
- **Newsletter/suscripción**: no hay endpoint Storefront.
- **Precios aislados**: no hay endpoint; va en producto/oferta/carrito/pedido.
- **Globales/tema aislados**: no hay endpoints separados `/globals` o `/theme`; van en el payload del sitio/páginas (verificar contrato exacto de `getStorefrontSite` al implementar BFF).
- **Descargas**: no hay streaming server-side para comprador (buffer); admin sí streaming. El BFF puede ofrecer streaming/progreso al navegador en 10A.5.
- **Health/readiness** son admin/infra (`/api/health`, `/api/health/ready`), no Storefront.
- **CORS**: depende de `CORS_ORIGIN`/`STOREFRONT_ALLOWED_ORIGINS`; sin BFF el navegador cross-origin puede fallar.

## 3. Contrato recomendado para el BFF de Pao (sin inventar endpoints Commerce)

El BFF expondrá endpoints propios same-origin al navegador (por ejemplo `/api/pao/...`) que internamente llamarán a los endpoints reales anteriores con `x-storefront-key`:

| BFF propuesto | Commerce real invocado | Notas |
|---|---|---|
| `GET /api/pao/cms/site` | `GET /api/v1/storefront/sites/pao-barzallo` | Cachea/ETag; adapta theme/menus/globals; nunca devuelve credencial |
| `GET /api/pao/cms/pages/:slug` | `GET .../pages/:slug` | Mapea bloques a props Pao; `inicio`, `sobre-mi`, legales |
| `GET /api/pao/catalog` | `GET .../catalog` | Reenvía filtros/paginación; adapta assets a URLs públicas; cachea |
| `GET /api/pao/catalog/products/:slug` | `GET .../catalog/products/:slug` (+ `/related`) | Producto detalle + relacionados; SEO |
| `GET /api/pao/catalog/categories` | `GET .../catalog/categories` | Categorías publicadas |
| `POST /api/pao/auth/login` | `POST .../customers/login` + `POST .../cart/merge` | Guarda JWT de comprador en sesión server-side; cookie HttpOnly; CSRF |
| `POST /api/pao/auth/*` | endpoints `/customers/*` | Registro/recuperación/verificación/reset; no exponer tokens en URL |
| `GET/POST/PATCH/DELETE /api/pao/cart/**` | endpoints `/cart/**` | Token de carrito en sesión/cookie; merge al login |
| `POST /api/pao/checkout` | `POST .../checkout` | Valida total en servidor; guarda accessToken de pedido en sesión server-side |
| `GET/POST /api/pao/orders/**` | `/orders`, `/orders/:orderNumber`, payments | `x-order-token` se mantiene server-side; respuesta adaptada al frontend |
| `GET/POST /api/pao/account/**` | `/account`, `/account/password`, `/account/downloads/:grantId/token`, `/downloads/**` | Cookie HttpOnly/CSRF; descarga por streaming desde BFF (token en header) sin token en URL |
| `GET/POST /api/pao/bookings/**` | `/bookings/**` | Tokens de hold/booking en sesión server-side; validar timezone/precio |
| `POST /api/pao/newsletter` | — | No existe en Commerce: dejar deshabilitado/estático o definir en fase futura |

El navegador nunca recibe `x-storefront-key`, `UNYX_STOREFRONT_KEY`, JWT de comprador ni tokens opacos de pedido/descarga en URLs. Los endpoints admin de Commerce no se exponen vía BFF público.
