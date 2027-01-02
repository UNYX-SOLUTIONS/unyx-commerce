# Despliegue Staging Pao Barzallo — Frontend + UNYX Storefront BFF

**Fecha:** 2026-01-02  
**Estado:** guía preparada para aprobación; **no ejecutada** desde esta fase. No se tocó VPS, DNS, Traefik ni el sitio productivo `pbarzallo.unyxsolutions.com`.

## 1. Repositorio, rama y componentes

- **URL Git real del repositorio Pao:** `https://github.com/UNYX-SOLUTIONS/demos_unyx.git` (monorepo `UNYX-SOLUTIONS/demos_unyx`; el proyecto Pao vive en la subcarpeta `Paola Barzallo Luxviajes/paola_luxviajes_demo`).
- **Rama de despliegue:** `main`.
- **Directorio VPS propuesto (independiente del demo existente):** `/docker/pao-barzallo-dev`.
- **Archivos exclusivos de staging:** `docker-compose.staging.yml` (proyecto `pao-barzallo-dev`; servicios `pao-barzallo-dev-frontend` y `pao-barzallo-dev-bff`; imágenes `unyx-pao-barzallo-dev-frontend:<tag>` y `unyx-pao-barzallo-dev-bff:<tag>`), `Dockerfile.frontend`, `nginx.staging.conf`, `server/` + `server/Dockerfile`, `.env.staging.example`.
- **No usar** `docker-compose.yml`, `Dockerfile`, `nginx.conf` ni `deploy.sh` originales de la web demo para staging; esos son del sitio existente y quedaron intactos.
- El BFF no publica puertos al host (solo `expose 3001` en red privada); solo `pao-barzallo-dev-frontend` se conecta a Traefik con router/servicio únicos `pao-barzallo-dev` y `Host(dev.pbarzallo.unyxsolutions.com)`.
- Red externa Traefik: variable `TRAEFIK_NETWORK` (por defecto `traefik`); entrypoint `websecure`; certresolver `letsencrypt`; confirmar valores reales en el VPS antes de desplegar.
- El repositorio Pao incluye `pnpm-lock.yaml` raíz y `server/pnpm-lock.yaml` para builds reproducibles con `pnpm install --frozen-lockfile`.

## 2. Variables en el VPS (sin secretos en Git)

Copiar `.env.staging.example` a `.env.staging` **solo en el VPS** (permisos `600`) y completar manualmente los secretos. **Nunca** imprimir el archivo ni pasar secretos por argumentos de build (`VITE_*` no lleva credenciales).

```dotenv
APP_ENV=staging
APP_DOMAIN=dev.pbarzallo.unyxsolutions.com
TRAEFIK_NETWORK=<red-real-de-traefik>
TRAEFIK_ENTRYPOINT=websecure
TRAEFIK_CERTRESOLVER=letsencrypt
PAO_INTERNAL_SUBNET=172.30.0.0/24
STAGING_IMAGE_TAG=local

VITE_BFF_BASE_URL=/api/storefront
VITE_CATALOG_SOURCE=commerce
VITE_PAO_ROOT_MODE=pao
VITE_UNYX_PAGE_SLUG=inicio
VITE_UNYX_PREVIEW_ORIGINS=https://dev.commerce.unyxsolutions.com
VITE_LEGACY_DIRECT_COMMERCE=false

UNYX_COMMERCE_API_URL=https://api.dev.commerce.unyxsolutions.com
UNYX_COMMERCE_SITE_KEY=pao-barzallo
UNYX_STOREFRONT_KEY=<completar manualmente; credencial unyx-commerce-pao-dev>
STOREFRONT_PUBLIC_URL=https://dev.pbarzallo.unyxsolutions.com
BFF_SESSION_SECRET=<completar manualmente; >=32 caracteres aleatorios>
BFF_REQUEST_TIMEOUT_MS=15000
BFF_LOG_LEVEL=info
BFF_READY_TIMEOUT_MS=5000
BFF_UPSTREAM_MAX_RETRIES=1
BFF_RATE_LIMIT_WINDOW_MS=60000
BFF_RATE_LIMIT_MAX=120
BFF_CACHE_TTL_SECONDS=15
BFF_CORS_ALLOWED_ORIGINS=
BFF_TRUST_PROXY=172.30.0.0/24
BFF_PUBLIC_MEDIA_BASE_URL=
```

- **`BFF_SESSION_SECRET` (generación segura en el VPS):** por ejemplo `openssl rand -hex 32` o el gestor de secretos aprobado, y pegar el resultado directamente en `.env.staging` con permisos 600; no almacenarlo en Git, logs, tickets ni historial de shell compartido.
- **`UNYX_STOREFRONT_KEY`:** se configura manualmente en el VPS con la credencial activa del sitio `pao-barzallo` (prefijo/valor real no se documenta aquí). Verificar que la credencial tenga orígenes permitidos coherentes con `https://dev.pbarzallo.unyxsolutions.com` si se configuró lista de orígenes.
- **TTL de catálogo:** `BFF_CACHE_TTL_SECONDS` (default 15 s) controla la caché en memoria del BFF para site/pages/menus/catalog/categories/featured/product/related con ETag; cambios de precio, categorías o publicación en Commerce se reflejan tras expirar el TTL (≤15 s) y recargar; no requieren reconstruir frontend. No se cachean errores ni respuestas privadas. El frontend usa `cache: "no-store"` y no guarda catálogo en localStorage en modo Commerce.
- **Proxies confiables / rate limiting:** `BFF_TRUST_PROXY` acepta únicamente `false`, `true` o una lista explícita de IPs/CIDR (rechaza hop-count/comodines al iniciar). En staging: `BFF_TRUST_PROXY=172.30.0.0/24` coincide con `PAO_INTERNAL_SUBNET` de la red privada Nginx→BFF; Nginx **conserva** el `X-Forwarded-For` saneado por Traefik (no agrega la IP interna) y el BFF resuelve la IP real del comprador (rightmost no confiable), evitando agrupar compradores bajo la IP interna de Nginx. No usar `BFF_TRUST_PROXY=true` en producción. Si se cambia `PAO_INTERNAL_SUBNET`, actualizar `BFF_TRUST_PROXY` al mismo CIDR. Verificar que Traefik sea el borde confiable y no confíe en XFF arbitrario de clientes (`forwardedHeaders.insecure` desactivado por defecto en Traefik).

## 2.1 Automatización posterior a la configuración inicial

Tras crear `.env.staging` y completar secretos en el VPS, el comando único de staging es:

```bash
cd /docker/pao-barzallo-dev
git pull --ff-only
bash deploy-staging.sh --check
bash deploy-staging.sh
bash deploy-staging.sh --status
```

`deploy-staging.sh` (reutiliza `scripts/deploy-common.sh`, sin duplicar el `deploy.sh` original del demo) valida entorno sin imprimir secretos, Compose (`config --quiet`), Docker, red Traefik, DNS, usa `flock`, construye imágenes versionadas por commit/tag, espera healthchecks, valida `/ready` autenticado y HTTPS, registra logs sin secretos en `.deploy-pao/staging/logs/`, evita rebuild si la misma versión ya está healthy (idempotente) y hace rollback a la imagen anterior si falla el arranque/verificación. Equivalente para producción: `deploy-production.sh` con `--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY` (ver `DEPLOY_PRODUCTION_PAO.md`).

**Flujos comerciales:** el BFF completo (auth comprador, carrito, checkout, pagos Sandbox, cuenta, descargas streaming, reservas/ICS) usa cookies `HttpOnly; Secure; SameSite=Lax` con sesión server-side, token CSRF y validación de `Origin` en mutaciones; los JWT/tokens opacos de Commerce viven solo en la sesión BFF (no en `localStorage`/`sessionStorage` ni en URLs). En esta fase el almacén de sesiones es en memoria: un reinicio del contenedor BFF invalida sesiones activas (el comprador debe iniciar sesión de nuevo); documentado como limitación MVP.

## 3. Procedimiento manual de primer despliegue (no ejecutar desde esta fase)

1. **Verificar DNS y red Traefik (solo lectura):**
   ```bash
   nslookup dev.pbarzallo.unyxsolutions.com
   docker network ls
   docker network inspect traefik --format '{{json .IPAM.Config}}' 2>/dev/null || true
   docker inspect <contenedor-traefik> --format '{{json .NetworkSettings.Networks}}'
   ```
   Debe existir registro DNS A/CNAME de `dev.pbarzallo.unyxsolutions.com` hacia el VPS y la red `TRAEFIK_NETWORK` real. **No crear/modificar DNS ni Traefik desde esta guía sin autorización.**
2. **Clonar el repositorio en directorio independiente** (no tocar `/docker/paola_luxviajes_demo` ni contenedores existentes):
   ```bash
   cd /docker
   git clone --branch main https://github.com/UNYX-SOLUTIONS/demos_unyx.git pao-barzallo-dev
   cd /docker/pao-barzallo-dev/Paola\ Barzallo\ Luxviajes/paola_luxviajes_demo
   ```
   (Si se prefiere un checkout más liviano, usar sparse-checkout únicamente para esa subcarpeta; el directorio de trabajo operativo sigue siendo el de la subcarpeta.)
3. **Crear `.env.staging`** con permisos restrictivos y completar secretos manualmente:
   ```bash
   cp .env.staging.example .env.staging
   chmod 600 .env.staging
   # editar .env.staging: UNYX_STOREFRONT_KEY, BFF_SESSION_SECRET, TRAEFIK_NETWORK, PAO_INTERNAL_SUBNET/BFF_TRUST_PROXY
   ```
4. **Validar Docker Compose sin imprimir secretos:**
   ```bash
   docker compose -f docker-compose.staging.yml --env-file .env.staging config --quiet
   echo "compose config OK"
   ```
   No usar `docker compose config` sin `--quiet` si el entorno contiene secretos reales.
5. **Construir e iniciar únicamente los servicios staging** (proyecto `pao-barzallo-dev`; nombres de imagen/contenedor independientes):
   ```bash
   docker compose -f docker-compose.staging.yml --env-file .env.staging build --pull
   docker compose -f docker-compose.staging.yml --env-file .env.staging up -d
   docker compose -f docker-compose.staging.yml --env-file .env.staging ps
   ```
   Imágenes esperadas: `unyx-pao-barzallo-dev-bff:<tag>` y `unyx-pao-barzallo-dev-frontend:<tag>`; contenedores `pao-barzallo-dev-bff` / `pao-barzallo-dev-frontend`; el BFF no debe tener puertos publicados (`docker port pao-barzallo-dev-bff` vacío).
6. **Healthchecks internos** (sin exponer entorno):
   ```bash
   docker inspect --format '{{.State.Health.Status}}' pao-barzallo-dev-bff
   docker inspect --format '{{.State.Health.Status}}' pao-barzallo-dev-frontend
   docker compose -f docker-compose.staging.yml --env-file .env.staging exec -T pao-barzallo-dev-bff wget -qO- http://127.0.0.1:3001/health
   docker compose -f docker-compose.staging.yml --env-file .env.staging exec -T pao-barzallo-dev-bff wget -qO- http://127.0.0.1:3001/ready
   ```
   Esperado: `healthy`/`healthy`; `/health` = `{"status":"ok","service":"unyx-storefront-bff"}`; `/ready` = `{"status":"ready","checks":{"configuration":"ok","commerce":"ok"}}` (valida credencial con `getSite` real, no solo health pública).
7. **Verificar endpoints públicos del BFF a través de Nginx same-origin:**
   ```bash
   curl -fsS https://dev.pbarzallo.unyxsolutions.com/healthz
   curl -fsS https://dev.pbarzallo.unyxsolutions.com/api/storefront/site | head -c 400
   curl -fsS "https://dev.pbarzallo.unyxsolutions.com/api/storefront/catalog?pageSize=100" | head -c 600
   curl -fsS https://dev.pbarzallo.unyxsolutions.com/api/storefront/catalog/categories | head -c 400
   curl -fsS https://dev.pbarzallo.unyxsolutions.com/api/storefront/catalog/products/travel-guide-new-york | head -c 600
   ```
   Confirmar: respuestas sin `x-storefront-key`/API key; URLs de imágenes apuntan al origen público de Commerce (`https://api.dev.../api/uploads/...`); productos New York/Eurotrip/Panamá cuando estén publicados; catálogo vacío si no hay publicados (sin ficticios).
8. **Validar navegador** en `https://dev.pbarzallo.unyxsolutions.com`: `/` muestra la web Pao; `/demo` redirige a `/`; hero/menús/footer/diseño/animaciones intactos; `/shop` lista productos reales; `/shop/travel-guide-new-york` muestra detalle/precio `$9.99 USD` y relacionados; sin errores 401/CORS en consola; DevTools muestra peticiones same-origin `/api/storefront/...` sin `x-storefront-key`.
9. **Diagnóstico de errores comunes:**
   - **401 `UPSTREAM_AUTH_ERROR`**: credencial Storefront incorrecta/inactiva/revocada o ausente en `.env.staging`; revisar `/ready` (debe decir `commerce_credentials`), prefijo/valor de `UNYX_STOREFRONT_KEY` y estado de la credencial en Commerce; logs BFF redactados.
   - **403 `UPSTREAM_FORBIDDEN` / `ORIGIN_NOT_ALLOWED`**: módulo del sitio deshabilitado en Commerce, credencial sin permisos/orígenes, o `Origin` no coincide con `STOREFRONT_PUBLIC_URL`/`BFF_CORS_ALLOWED_ORIGINS`.
   - **404 `UPSTREAM_NOT_FOUND` / `NOT_FOUND`**: producto no publicado/inexistente, slug incorrecto o ruta BFF inexistente; no hay proxy genérico.
   - **502 `UPSTREAM_UNAVAILABLE` / `504 UPSTREAM_TIMEOUT`**: sin conectividad BFF→`UNYX_COMMERCE_API_URL`, DNS/TLS del api, timeout bajo; revisar red interna y `/ready` (`commerce_unavailable`).
   - **503 `NOT_READY`**: `/ready` con `reason` seguro (`commerce_credentials`, `commerce_unavailable`, `commerce_site_not_found`) sin detalles sensibles; revisar env/credencial/DNS.

## 4. Actualizaciones posteriores mediante Git

```bash
cd /docker/pao-barzallo-dev
git pull --ff-only
cd "Paola Barzallo Luxviajes/paola_luxviajes_demo"
bash deploy-staging.sh --check
bash deploy-staging.sh
bash deploy-staging.sh --status
```
El script ejecuta internamente `compose config --quiet`, `build --pull`, `up -d` y healthchecks/readiness/HTTPS con tag versionado; no ejecutar `docker compose config` sin `--quiet` con secretos reales.
- No reemplazar `.env.staging` real ni reconstruir con secretos en build args. No tocar el proyecto/contenedores del demo existente.
- Tras cambios de contenido/CMS o precio/categoría/publicación en Commerce no es necesario reconstruir el frontend: respetar TTL (`BFF_CACHE_TTL_SECONDS`) y recargar.

## 5. Logs sin exponer credenciales

```bash
# Logs recientes de servicios (Pino ya redacta x-storefront-key, Authorization, cookies, tokens y query sensible; el BFF no imprime process.env)
docker compose -f docker-compose.staging.yml --env-file .env.staging logs --tail=100 pao-barzallo-dev-bff
docker compose -f docker-compose.staging.yml --env-file .env.staging logs --tail=100 pao-barzallo-dev-frontend
# Estado/healthcheck sin variables
docker inspect pao-barzallo-dev-bff --format '{{.State.Status}} {{json .State.Health}}'
```
No ejecutar `docker compose config` sin `--quiet`, `env`, `printenv` ni `docker inspect` completo del contenedor en canales compartidos: pueden exponer valores de entorno. No copiar `.env.staging` a tickets/logs.

## 6. Rollback

- **Aplicación staging:** `docker compose -f docker-compose.staging.yml --env-file .env.staging down` (sin `-v`) o volver al commit anterior y repetir build/up. No afecta PostgreSQL/UNYX Storage ni el sitio productivo/demo.
- **Modo demo explícito (contingencia):** fijar `VITE_CATALOG_SOURCE=demo` y/o `VITE_PAO_ROOT_MODE=commercial`, reconstruir solo frontend staging y reiniciar; no usar en producción sin aprobación.
- **BFF:** revertir variables/credencial solo en el entorno del VPS; no modificar datos de Commerce (no hay migraciones en 10A.2).
- **Datos:** no se crean productos/datos reales en esta fase; las pruebas de staging deben usar datos ficticios y base aislada.

## 7. Restricciones que permanecen

No modificar DNS, Traefik global, VPS, contenedores existentes ni `https://pbarzallo.unyxsolutions.com`; no habilitar pagos reales; no usar credenciales reales en local/Git; no ejecutar seed/reset/db push; no iniciar 10A.3.
