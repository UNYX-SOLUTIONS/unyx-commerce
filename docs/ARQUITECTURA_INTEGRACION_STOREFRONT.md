# ARQUITECTURA DE INTEGRACIÓN STOREFRONT — Pao Barzallo ↔ UNYX Commerce

**Fecha:** 2026-01-02  
**Naturaleza:** propuesta de arquitectura para aprobación; no implementada en esta fase.

## 1. Arquitectura actual verificada

```mermaid
flowchart LR
  subgraph VPS["VPS / Docker compartido"]
    T[Traefik]
    subgraph Pao["Paola Luxviajes (actual)"]
      N[Nginx estático\nSPA React + Vite]
      FE[Browser: React 19 + Vite + Tailwind]
    end
    subgraph Commerce["UNYX Commerce (staging)"]
      API[Express API\n/api/v1/storefront/...]
      ADM[Admin UI\nhttps://dev.commerce...]
      DB[(PostgreSQL)]
      STUNYX[UNYX Storage / R2]
      W[Worker notificaciones]
    end
    N --> FE
  end
  FE -- "fetch directo\nsin x-storefront-key\n(tokens en localStorage)" --> API
  API --> DB
  API --> STUNYX
  ADM --> API
  W --> API
  T --> N
  T --> ADM
```

**Hechos verificados:**
- Pao es una SPA estática servida por Nginx; no tiene backend ni proxy `/api`.
- `src/commerce/*` y `src/cms/*` hacen `fetch` directo a `/api/v1/storefront/sites/pao-barzallo/...` (o URL absoluta vía `VITE_UNYX_API_URL`).
- No se envía `x-storefront-key`; con `unyx-commerce-pao-dev` activa, `requireStorefrontModule` respondería `401 STOREFRONT_CREDENTIAL_REQUIRED`. El navegador también depende de CORS (`CORS_ORIGIN`/`STOREFRONT_ALLOWED_ORIGINS`).
- Tokens de comprador/carrito en `localStorage`, pedido/booking en `sessionStorage`, `token` de descarga en query string; sin cookies HttpOnly ni CSRF.
- Strapi no existe en el repo disponible; no se puede auditar su backend.

## 2. Arquitectura propuesta recomendada

**BFF ligero en el mismo repositorio Pao (Node), same-origin bajo `/api/pao`, con secreto Storefront solo en servidor.**

```mermaid
flowchart LR
  subgraph VPS["VPS / Docker compartido (sin cambios globales Traefik)"]
    T[Traefik]
    subgraph Pao["Paola Luxviajes (propuesto)"]
      NG[Nginx\nSPA + /api/pao proxy]
      FE[Browser: React 19/Vite\nsin secretos, cookies HttpOnly]
      BFF[BFF Node/Express o Fastify\nsesión, CSRF, caché, adaptadores,\ninyecta x-storefront-key]
    end
    subgraph Commerce["UNYX Commerce (sin cambios de contrato)"]
      API[Storefront API\n/api/v1/storefront/...]
      ADM[Admin UI]
      DB[(PostgreSQL)]
      ST[UNYX Storage / R2]
    end
  end
  FE -- "HTTPS same-origin\nCookie HttpOnly + CSRF\n(no x-storefront-key)" --> NG
  NG -- "/api/pao/*" --> BFF
  NG -- "estáticos SPA" --> FE
  BFF -- "HTTPS server-side\nx-storefront-key (secreto)\nBearer customer server-side" --> API
  API --> DB
  API --> ST
  ADM --> API
  T --> NG
  T --> ADM
```

### 2.1 Decisión y justificación
| Alternativa | Ventajas | Desventajas | Decisión |
|---|---|---|---|
| **A. BFF ligero Node en repo Pao** (Express/Fastify) | Mantiene React/Vite y diseño; oculta credencial; cookies HttpOnly/CSRF; adaptadores/caché/streaming; un contenedor extra; reutilizable para futuros clientes | Añade runtime Node y servicio a compose; requiere implementar y probar | **Recomendada** |
| B. Solo proxy Nginx que inyecte `x-storefront-key` | Cambio mínimo urgente; no toca frontend | Credencial en Nginx; no resuelve tokens de comprador en localStorage, CSRF, adaptadores, caché ni streaming; deuda de seguridad | Solo contingencia temporal si se aprueba (10A.2) |
| C. Reutilizar backend existente de Pao | — | No existe backend en el repo | No aplica |
| D. Migrar a Next/Remix/SSR | SEO server-side | Alto retrabajo, riesgo de romper diseño/animaciones, no resuelve por sí solo sesión/credencial | No recomendada ahora |
| E. Mantener Strapi como fuente principal | Ya existía según contexto | No está en repo; objetivo es consolidar Commerce; no resuelve credencial Storefront | No; transición progresiva |

### 2.2 Responsabilidades del BFF
1. **Cliente Commerce tipado** (server-side): base `UNYX_COMMERCE_API_URL`, `x-storefront-key` desde `UNYX_STOREFRONT_KEY`, timeouts separados (catálogo 10–15 s, checkout 30 s, descargas streaming), correlación `X-Request-Id`, reintentos seguros solo GET/idempotentes.
2. **Sesión de comprador:** tras `POST /customers/login`, guardar JWT de comprador y tokens opacos (cart/order/download) en almacén server-side (por ejemplo memoria/Redis/SQLite ligero o cookie cifrada con `BFF_SESSION_SECRET`) y emitir cookie `HttpOnly; Secure; SameSite=Lax; Path=/` (nombre propuesto `unyx_pao_sid`). El navegador nunca ve JWT ni tokens de Commerce.
3. **CSRF:** para métodos no seguros (`POST/PATCH/PUT/DELETE`) exigir token CSRF de doble envío o header `X-CSRF-Token` emitido por `GET /api/pao/session`/cookie legible no sensible; validar `Origin`/`Referer` contra `BFF_ALLOWED_ORIGINS`; rechazar content-types inesperados.
4. **Credencial Storefront:** `UNYX_STOREFRONT_KEY` solo en variables del BFF (nunca `VITE_*` ni bundle); rotación por variable de entorno/secret manager; no loggearla.
5. **Adaptadores de contenido:** normalizar site/theme/menus/globals, páginas/bloques, catálogo/productos/categorías/assets, carrito/pedidos/pagos, cuenta/descargas, reservas; contratos TypeScript compartidos (`packages/pao-contracts` o `src/contracts`); mapear errores Commerce a errores BFF con códigos estables y `requestId`.
6. **Caché e invalidación:** cachear en BFF GET públicos de CMS/catálogo con TTL configurable (`BFF_CACHE_TTL_SECONDS`, p.ej. 30–60 s) y soporte `ETag`/`If-None-Match`; invalidación por webhook/admin o TTL corto; no cachear cuenta/carrito/checkout/pagos/descargas (siempre `private, no-store`).
7. **Rate limiting:** por IP/sesión en BFF (`BFF_RATE_LIMIT_PER_MINUTE`, límites estrictos en login/registro/checkout/descargas) además del rate limit existente de Commerce.
8. **Streaming de descargas:** proxy autenticado `/api/pao/account/downloads/:grantId/file` que obtiene token server-side y hace streaming desde Commerce al navegador con `Content-Disposition` RFC 5987, `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`, progreso en cliente; nunca expone token en URL.
9. **Seguridad de errores/logs:** mapear errores sin filtrar stack/secretos; logs del BFF con redacción (Authorization, cookies, tokens, `x-storefront-key`, API keys); nunca loguear bodies sensibles ni tokens.
10. **Multitenant:** configuración por despliegue/sitio (`UNYX_SITE_KEY=pao-barzallo`, credencial correspondiente). La capa es reusable por otros clientes cambiando env/adaptador de identidad visual; **sin lógica de Pao dentro de Commerce**.

### 2.3 Variables de entorno propuestas (sin valores secretos)
**BFF (server-only):**
- `NODE_ENV=production|staging|development`, `PORT=8080`, `BFF_PUBLIC_ORIGIN=https://dev.pbarzallo.unyxsolutions.com`
- `UNYX_COMMERCE_API_URL=https://api.dev.commerce.unyxsolutions.com`
- `UNYX_SITE_KEY=pao-barzallo`
- `UNYX_STOREFRONT_KEY` **(secreto, solo BFF; nunca VITE_)** — corresponde a credencial activa `unyx-commerce-pao-dev`
- `BFF_SESSION_SECRET` **(secreto)**, `BFF_SESSION_STORE=memory|redis|sqlite`, `BFF_REDIS_URL` (si aplica)
- `BFF_COOKIE_NAME=unyx_pao_sid`, `BFF_COOKIE_SECURE=true`, `BFF_COOKIE_SAME_SITE=Lax`, `BFF_SESSION_TTL_SECONDS=43200`
- `BFF_CSRF_ENABLED=true`, `BFF_ALLOWED_ORIGINS=https://dev.pbarzallo.unyxsolutions.com`
- `BFF_COMMERCE_TIMEOUT_MS=15000`, `BFF_DOWNLOAD_TIMEOUT_MS=900000`, `BFF_CHECKOUT_TIMEOUT_MS=30000`
- `BFF_CACHE_TTL_SECONDS=30`, `BFF_RATE_LIMIT_PER_MINUTE=120`, `BFF_AUTH_RATE_LIMIT_PER_MINUTE=20`
- `BFF_LOG_LEVEL=info`, `BFF_PREVIEW_ORIGINS=https://dev.commerce.unyxsolutions.com` (solo preview CMS)
- `BFF_SMTP_*` no requerido (correos los envía Commerce)

**Frontend (público, build):**
- `VITE_BFF_BASE_URL=/api/pao` (mismo origen; sin URL directa a Commerce)
- `VITE_SITE_KEY=pao-barzallo` (informativo; el BFF fija el site real)
- `VITE_PAO_PREVIEW_URL`, `VITE_PAO_PREVIEW_ORIGINS` (preview CMS)
- Sin `VITE_UNYX_STOREFRONT_KEY` (prohibido).

**Nginx Pao:** `location /api/pao/ { proxy_pass http://pao-bff:8080; proxy_set_header Host ...; proxy_buffering off; proxy_read_timeout 900s; client_max_body_size ...; }`; resto SPA `try_files`. Traefik sigue apuntando al servicio web; no se modifica config global.

### 2.4 Cookies, CSRF, CORS, sesiones
- Cookie de sesión BFF: `HttpOnly; Secure; SameSite=Lax` (o `Strict` si no se necesita navegación externa), rotada al login/logout; expiración deslizante configurable; invalidar sesión BFF al cambiar contraseña/logout/401 de Commerce (`sessionVersion`).
- CSRF: token por sesión (double-submit cookie `unyx_pao_csrf` legible + header `X-CSRF-Token`) o synchronizer token en endpoint `/api/pao/session`; validar en POST/PATCH/PUT/DELETE; SameSite reduce riesgo pero no reemplaza CSRF.
- CORS: el navegador solo habla same-origin con `/api/pao`; no necesita CORS abierto en Commerce para Pao (el BFF llama server-side). Configurar `STOREFRONT_ALLOWED_ORIGINS` de Commerce solo si se usa proxy temporal/otros clientes; no comodines.
- Separación: credencial Storefront (`x-storefront-key`) ≠ JWT de comprador ≠ tokens opacos de carrito/pedido/descarga; nunca intercambiables; BFF los almacena por separado.
- Rate limiting y timeouts en BFF + Commerce; manejo de 401 (limpiar sesión BFF y responder 401 controlado), 403 módulo, 404, 409/429 con mapeo a mensajes UX.

### 2.5 Reutilización para futuros clientes (evaluación, no implementar aún)
- Capa compartida propuesta: `packages/storefront-client` (cliente HTTP tipado server-side con `x-storefront-key`), `packages/storefront-contracts` (DTO Zod/TS de catálogo, CMS, carrito, pedidos, descargas, reservas), `packages/storefront-bff-kit` (middleware sesión/cookie/CSRF/rate-limit/cache/error mapping) parametrizado por `UNYX_SITE_KEY`.
- Cada sitio mantiene su propio repo/identidad/adaptador visual; el BFF de cada cliente importa la capa común sin lógica específica de Pao en Commerce.
- Alternativa si múltiples clientes comparten proveedor: servicio BFF multi-tenant por configuración; no necesario para 10A.
- Evitar lógica específica de Pao en UNYX Commerce; personalizaciones de contenido/maquetación solo en adaptadores Pao y configuración CMS.

## 3. Flujo de compra digital (propuesto, con BFF)

```mermaid
sequenceDiagram
  autonumber
  participant U as Navegador Pao
  participant N as Nginx Pao
  participant B as BFF Pao
  participant C as UNYX Commerce Storefront API
  participant S as UNYX Storage / R2
  U->>N: GET /api/pao/catalog/products/travel-guide-new-york
  N->>B: proxy same-origin
  B->>C: GET /api/v1/storefront/sites/pao-barzallo/catalog/products/travel-guide-new-york\nx-storefront-key (server)
  C-->>B: {product, related, assets}
  B-->>U: DTO adaptado (sin credenciales)
  U->>B: POST /api/pao/cart/items (CSRF + cookie HttpOnly)
  B->>C: POST /api/v1/storefront/sites/pao-barzallo/cart/items\nx-storefront-key + x-cart-token (sesión server)
  C-->>B: carrito
  U->>B: POST /api/pao/checkout
  B->>C: POST /checkout (validar total, idempotencia)
  C-->>B: {order, accessToken}
  B-->>U: {orderNumber} + sesión BFF guarda accessToken
  U->>B: GET /api/pao/orders/:orderNumber/payment-methods
  B->>C: GET .../payment-methods con x-order-token
  U->>B: POST /api/pao/orders/:orderNumber/payments
  B->>C: POST .../payments (Sandbox)
  U->>B: POST .../payments/:paymentId/sandbox-simulate (solo Sandbox)
  C->>C: confirma pago, crea DownloadGrant/DownloadToken, encola correo
  C-->>B: order PAID / fulfillment
  U->>B: GET /api/pao/account (cookie sesión)
  B->>C: GET /account con Bearer customer (server)
  C-->>B: grants/downloads
  U->>B: POST /api/pao/account/downloads/:grantId/token (CSRF)
  B->>C: POST .../token (Bearer server)
  C-->>B: downloadToken (se guarda en sesión BFF)
  U->>B: GET /api/pao/account/downloads/:grantId/file
  B->>C: POST .../file con x-download-token (header server)
  C->>S: getObject private (checksum)
  S-->>C: bytes
  C-->>B: stream/response privado
  B-->>U: stream con Content-Disposition, no-store
  U->>U: verificar SHA-256 / abrir PDF (sesión y límites aplicados en Commerce)
```

## 4. Riesgos de la arquitectura y mitigaciones
| Riesgo | Mitigación |
|---|---|
| Header `x-storefront-key` en el cliente | Solo BFF server; revisar bundle en CI (prohibir `VITE_UNYX_STOREFRONT_KEY`); escaneo de secretos |
| CORS/credencial mal configurados | BFF same-origin evita CORS; mantener `allowedOrigins` de credencial coherente solo para preview/proxy |
| Sesiones en memoria se pierden al reiniciar | Store persistente (SQLite/Redis) o cookies firmadas; en 10A.2 usar store persistente simple; documentar |
| CSRF en cookies | `SameSite=Lax`, validación Origin/Referer + CSRF token; no exponer mutaciones GET |
| Descargas grandes | Streaming BFF→Commerce→navegador, backpressure, timeout largo, límites de tamaño, sin buffer completo; no loguear tokens |
| Caché obsoleta | TTL corto + ETag + invalidación por evento; no cachear sesiones/privados |
| Fuga de tokens en logs/URLs | Redacción BFF/Nginx, sin query tokens para JWT, limpieza de URL en páginas de token específico, `Referrer-Policy: no-referrer` |
| Dependencia de contrato Commerce | Contratos Zod/TS y contract tests; versión de API fijada en path `/api/v1`; alertas de cambios |
| Frameworks/dependencias nuevas | Mantener Express/Fastify ya disponibles en ecosistema Node; justificar en 10A.2 y no añadir dependencias innecesarias |
| Staging vs producción | Feature flags/BFF env por entorno; Sandbox únicamente; sin producción hasta 10B |
