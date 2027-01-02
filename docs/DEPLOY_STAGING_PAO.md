# Despliegue Staging Pao Barzallo — repositorio independiente

**Fecha:** 2026-01-02  
**Arquitectura:** Headless Commerce. Pao Barzallo es un repositorio y despliegue independiente; UNYX Commerce solo expone su API comercial.  
**Estado:** guía preparada; **no ejecutar desde este entorno** (sin VPS/DNS/Traefik/pagos reales). El demo `pbarzallo.unyxsolutions.com` permanece intacto y no se toca `demos_unyx`.

## 1. Repositorio y estructura
- **Repositorio Pao:** `https://github.com/UNYX-SOLUTIONS/pao-barzallo.git`, rama `main`.
- **Directorio VPS:** `/docker/unyx-storefronts/pao-barzallo/dev`.
- **Contenido:** frontend en raíz (`src/`, `public/`, `index.html`, `vite.config.ts`), BFF propio en `server/` (`@unyx/storefront-bff`), `scripts/deploy-common.sh`, `deploy-staging.sh`, `docker-compose.staging.yml`, `Dockerfile.frontend`, `nginx.staging.conf`, `assets/`, `.env.staging.example`.
- **Contextos Docker:** BFF `./server`; frontend `.`. Sin dependencias de `unyx_commerce` ni `packages/storefront-bff`.
- Proyecto Compose `pao-barzallo-dev`; contenedores `pao-barzallo-dev-frontend`/`pao-barzallo-dev-bff`; imágenes `unyx-pao-barzallo-dev-*:<tag>`; red privada `172.30.0.0/24`; router/servicio Traefik `pao-barzallo-dev`; dominio `dev.pbarzallo.unyxsolutions.com`. BFF sin puertos publicados al host.

## 2. Configuración inicial en VPS (manual)
```bash
mkdir -p /docker/unyx-storefronts/pao-barzallo
cd /docker/unyx-storefronts/pao-barzallo
git clone --branch main https://github.com/UNYX-SOLUTIONS/pao-barzallo.git dev
# Si ya existe:
cd /docker/unyx-storefronts/pao-barzallo/dev && git pull --ff-only

cd /docker/unyx-storefronts/pao-barzallo/dev
cp .env.staging.example .env.staging
chmod 600 .env.staging
```
Completar manualmente en `.env.staging` (nunca en Git/build args/bundle):
- `APP_DOMAIN=dev.pbarzallo.unyxsolutions.com`
- `UNYX_COMMERCE_API_URL=https://api.dev.commerce.unyxsolutions.com`, `UNYX_COMMERCE_SITE_KEY=pao-barzallo`
- `UNYX_STOREFRONT_KEY=<credencial Storefront DEV real de pao-barzallo>`
- `STOREFRONT_PUBLIC_URL=https://dev.pbarzallo.unyxsolutions.com`
- `BFF_SESSION_SECRET=$(openssl rand -hex 32)` (generar en VPS; no imprimir)
- `PAO_INTERNAL_SUBNET=172.30.0.0/24`, `BFF_TRUST_PROXY=172.30.0.0/24` (solo IP/CIDR, no comodines/hop-count)
- `TRAEFIK_NETWORK=<red real, por defecto traefik>`, `TRAEFIK_ENTRYPOINT=websecure`, `TRAEFIK_CERTRESOLVER=letsencrypt`
- `VITE_BFF_BASE_URL=/api/storefront`, `VITE_CATALOG_SOURCE=commerce`, `VITE_PAO_ROOT_MODE=pao`, `VITE_UNYX_PAGE_SLUG=inicio`, `VITE_UNYX_PREVIEW_ORIGINS=https://dev.commerce.unyxsolutions.com`, `VITE_LEGACY_DIRECT_COMMERCE=false`.
- `STAGING_IMAGE_TAG` se deriva del commit si está vacío/local.

## 3. Verificaciones previas (solo lectura)
```bash
cd /docker/unyx-storefronts/pao-barzallo/dev
nslookup dev.pbarzallo.unyxsolutions.com
docker network ls
bash deploy-staging.sh --check
bash deploy-staging.sh --status
```
`--check` valida variables requeridas sin imprimir secretos, Compose (`docker compose config --quiet`), daemon Docker, red Traefik, DNS y capacidad (RAM≥512 MB, disco≥4 GB; override solo justificado `SKIP_CAPACITY_CHECK=true`); no compila ni modifica contenedores. `--status` muestra contenedores, healthchecks, `/ready` autenticado y HTTPS.

## 3.1 Verificación HTTPS y reconciliación (Fase 10C)
- `deploy-staging.sh` reintenta de forma acotada fallos transitorios de certificado/TLS (p. ej. Traefik aún emitiendo el primer certificado ACME) con `HTTPS_VERIFY_TIMEOUT_SECONDS=180` por defecto, `HTTPS_VERIFY_INTERVAL_SECONDS=5` y `HTTPS_PROBE_TIMEOUT_SECONDS=15`. DNS inválido/HTTP 4xx fallan como permanentes; nunca se declara exitoso sin certificado válido ni se usa modo inseguro de curl. Un rollback solo se ejecuta si existe una imagen anterior real; en el primer despliegue se informa explícitamente que no hay versión previa.
- Antes de declarar no-op se verifica configuración Compose, labels de proyecto/servicio Docker, imágenes en ejecución, healthchecks, `/ready`, HTTPS y consistencia de `.deployed-version`/`.deploy-pao/staging/last.env`. Si el servicio quedó healthy pero los registros faltan o son inconsistentes, se reconstruyen atómicamente con `RECORD_TYPE=reconciliation` (sin inventar fecha/versión anterior, sin rebuild ni reinicio).
- Verificar SEO/CORP/Shop en staging: `curl -sSI https://dev.pbarzallo.unyxsolutions.com/` debe incluir `X-Robots-Tag: noindex, nofollow, noarchive`; `/robots.txt` debe responder `Disallow: /`; `/sitemap.xml` debe ser 404; `/api/storefront/site` debe devolver `globals.seo.indexable=false` y canonical DEV; las imágenes `/api/uploads/...` deben responder con `Cross-Origin-Resource-Policy: cross-origin` y cargar desde el navegador. Si la página CMS `shop` no está publicada, `/api/storefront/pages/shop` responde 404 y la tienda debe seguir operando con contenido base.

## 3.2 Verificación Nginx/carrito invitado (INC-25)
- Antes de desplegar, validar la sintaxis del frontend/Nginx en el VPS (p. ej. `docker compose -f docker-compose.staging.yml --env-file .env.staging run --rm --no-deps pao-barzallo-dev-frontend nginx -t` si la imagen ya está construida, o `nginx -t` dentro del contenedor).
- `location /api/storefront/` permite solo `GET HEAD POST PATCH DELETE OPTIONS` (PUT/TRACE/CONNECT siguen bloqueados) y conserva `X-Forwarded-Proto=https` de Traefik mediante `$pao_forwarded_proto`; timeouts de proxy/streaming 300s para descargas hasta 100 MB.
- Verificar tras desplegar: `curl -i -X POST https://dev.pbarzallo.unyxsolutions.com/api/storefront/cart/items ...` con sesión/CSRF/Origin válidos no debe devolver `403 access forbidden by rule`; el flujo del navegador debe mostrar confirmación al agregar, actualizar el contador del header y permitir modificar/eliminar, Comprar ahora, checkout invitado y pago Sandbox. CSRF inválido y Origin no autorizado siguen devolviendo 403 del BFF.

## 4. Build y arranque
```bash
cd /docker/unyx-storefronts/pao-barzallo/dev
bash deploy-staging.sh
```
El script (`scripts/deploy-common.sh`):
1. Adquiere `flock` por entorno (`.deploy-pao/staging/deploy.lock`) y lock global de build (`.deploy-pao/build.lock`).
2. Construye secuencialmente BFF (`./server` → imagen `unyx-pao-barzallo-dev-bff`) y frontend (`.` → `unyx-pao-barzallo-dev-frontend`) con tag versionado (commit o `STAGING_IMAGE_TAG`).
3. Levanta `docker compose -f docker-compose.staging.yml --env-file .env.staging up -d` sin tocar `pbarzallo.unyxsolutions.com` ni Commerce.
4. Espera healthchecks (`pao-barzallo-dev-bff` y `pao-barzallo-dev-frontend`), valida `/ready` (credencial real con lectura `getSite`) y HTTPS (`https://dev.pbarzallo.unyxsolutions.com/healthz` y `/api/storefront/site`).
5. Registra `.deployed-version` y `.deploy-pao/staging/last.env` (commit, tag, dominio, entorno, storefront) y logs sin secretos; rollback automático a la imagen anterior si falla arranque/verificación y existe tag previo.

## 5. Verificación manual de endpoints públicos
```bash
curl -fsS https://dev.pbarzallo.unyxsolutions.com/healthz
curl -fsS https://dev.pbarzallo.unyxsolutions.com/api/storefront/site | head -c 400
curl -fsS "https://dev.pbarzallo.unyxsolutions.com/api/storefront/catalog?pageSize=100" | head -c 600
curl -fsS https://dev.pbarzallo.unyxsolutions.com/api/storefront/catalog/categories | head -c 400
curl -fsS https://dev.pbarzallo.unyxsolutions.com/api/storefront/catalog/products/travel-guide-new-york | head -c 600
```
- Respuestas sin `x-storefront-key`/API keys; imágenes apuntan al origen público de Commerce (`https://api.dev.../api/uploads/...`).
- TTL de catálogo `BFF_CACHE_TTL_SECONDS=15`: cambios publicados se reflejan tras expirar TTL y recargar; errores/privados no se cachean.
- BFF no expone puertos host: `docker port pao-barzallo-dev-bff` debe estar vacío.

## 6. Diagnóstico de errores
- **401 `UPSTREAM_AUTH_ERROR`**: `UNYX_STOREFRONT_KEY` incorrecta/inactiva; `/ready` devuelve `reason=commerce_credentials`. Revisar credencial DEV y `x-storefront-key` solo en servidor.
- **403 `UPSTREAM_FORBIDDEN` / `ORIGIN_NOT_ALLOWED`**: módulo del sitio deshabilitado, permisos/orígenes de credencial o `Origin` no coincide con `STOREFRONT_PUBLIC_URL`/CORS.
- **404 `UPSTREAM_NOT_FOUND` / `NOT_FOUND`**: producto no publicado/slug inexistente o ruta BFF inexistente (no hay proxy genérico).
- **502/504 `UPSTREAM_UNAVAILABLE`/`UPSTREAM_TIMEOUT`**: BFF no alcanza `UNYX_COMMERCE_API_URL`; `/ready` devuelve `commerce_unavailable`.
- **503 `NOT_READY`**: revisar `reason` seguro (`commerce_credentials`, `commerce_unavailable`, `commerce_site_not_found`); no expone secretos.
- **429 `RATE_LIMITED`**: límite `BFF_RATE_LIMIT_MAX`/ventana; confirmar `BFF_TRUST_PROXY` coincide con subred privada y Nginx conserva XFF saneado por Traefik.

## 7. Actualización posterior
```bash
cd /docker/unyx-storefronts/pao-barzallo/dev
git pull --ff-only
bash deploy-staging.sh --check
bash deploy-staging.sh
bash deploy-staging.sh --status
```
Idempotente: misma versión healthy/verificada informa no-op sin rebuild. Actualizar Commerce (`deploy.sh` en `/docker/unyx-commerce`) no reinicia contenedores `pao-barzallo-*`; actualizar Pao no reinicia Commerce.

## 8. Rollback
- Automático por script si falla arranque/verificación y existe imagen anterior.
- Manual sin borrar volúmenes/datos:
```bash
cd /docker/unyx-storefronts/pao-barzallo/dev
STAGING_IMAGE_TAG=<tag-anterior> docker compose -f docker-compose.staging.yml --env-file .env.staging up -d --no-build
```
- Retirar solo este proyecto: `docker compose -f docker-compose.staging.yml --env-file .env.staging down` (sin `-v`). No afecta `pbarzallo.unyxsolutions.com` ni Commerce.

## 9. Logs sin secretos
```bash
cd /docker/unyx-storefronts/pao-barzallo/dev
docker compose -f docker-compose.staging.yml --env-file .env.staging logs --tail=100 pao-barzallo-dev-bff
docker compose -f docker-compose.staging.yml --env-file .env.staging logs --tail=100 pao-barzallo-dev-frontend
docker inspect pao-barzallo-dev-bff --format '{{.State.Status}} {{json .State.Health}}'
```
No ejecutar `docker compose config` sin `--quiet`, ni `env`/`printenv`/`docker inspect` completo en canales compartidos. Pino redacta credenciales/tokens; no copiar `.env.staging` a tickets/logs.


## 10. Fase 10D — Flujo Datafast y migración
- Aplicar en Commerce la migración aditiva `20270102210000_phase10d_datafast_checkout` mediante el flujo normal de `deploy.sh`; no borra pedidos/pagos históricos.
- Configurar Datafast SANDBOX en Commerce DEV (Pagos > Métodos de pago): `entityId`, `bearerToken`, `merchantId`, `terminalId`, `shopperResultUrl=https://dev.pbarzallo.unyxsolutions.com/checkout/resultado` (https), opcional `baseUrl` test o timeout; nunca PAN/CVV; producción bloqueada.
- Pao no requiere variables Datafast: el BFF almacena token de sesión de checkout y el frontend recibe `checkoutId`/`widgetBaseUrl`/`shopperResultUrl` públicos. Verificar que CheckoutPage muestra datos de facturación/impuestos, PaymentPage carga widget oficial y CheckoutResultPage solo muestra número de pedido tras `APPROVED`; probar pendiente/rechazado/reintento y recuperación admin de pagos aprobados sin pedido.

## 11. Fase 10D.1 — Verificación de estabilización (sin migración nueva)
- Tras desplegar Commerce y Pao DEV, validar: `POST /api/v1/storefront/sites/pao-barzallo/checkout/sessions` no devuelve `TAX_CONFIG_INVALID`; carrito con IVA incluido 15% sobre 999 muestra impuestos 130 (incluidos) y total 999; caso exclusivo 13% coherente 999+130=1129 también es aceptado; si el total cambió el frontend recibe `CART_PRICE_CHANGED` y solicita confirmar.
- Verificar que las imágenes del carrito/checkout usan `https://api.dev.commerce.unyxsolutions.com/api/uploads/...`, que `/api/uploads/...` en dominio Pao devuelve 404 JSON y que `nginx -t` es válido en el contenedor frontend.
- Confirmar logs sin `GET /pages/shop` 404 ni doble secuencia inicial de carrito; `ensureCart` deduplica en vuelo. No hay migración nueva en 10D.1.
