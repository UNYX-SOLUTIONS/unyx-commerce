# DEPLOY PRODUCCIÓN PAO BARZALLO — repositorio independiente, NO ejecutar sin autorización

**Fecha:** 2026-01-02  
**Repositorio Pao:** `https://github.com/UNYX-SOLUTIONS/pao-barzallo.git`, rama `main`.  
**Directorio VPS:** `/docker/unyx-storefronts/pao-barzallo/prod`.  
**Dominios:** `https://www.paobarzallo.com` (apex `paobarzallo.com` redirige a www); Commerce panel `https://commerce.unyxsolutions.com`; API `https://api.commerce.unyxsolutions.com`. Mantener intacto `pbarzallo.unyxsolutions.com`. No desplegar ni tocar DNS/Traefik/VPS desde este entorno.

## 1. Independencia respecto a DEV y al demo
- Proyecto Compose `pao-barzallo-prod` (`docker-compose.production.yml`), contenedores `pao-barzallo-prod-frontend`/`pao-barzallo-prod-bff`, imágenes `unyx-pao-barzallo-prod-*`, red privada `172.31.0.0/24`, routers Traefik `pao-barzallo-prod`/`pao-barzallo-prod-apex`, servicio `pao-barzallo-prod`. No colisiona con DEV (`pao-barzallo-dev`, `/docker/unyx-storefronts/pao-barzallo/dev`, `172.30.0.0/24`, `dev.pbarzallo...`) ni con Commerce (`unyx-commerce-*`).
- BFF sin puertos publicados; solo frontend en red externa `traefik`. Actualizar Commerce (`deploy.sh`) no reinicia Pao; actualizar Pao no reinicia Commerce.
- Base de datos, credenciales Storefront, proyecto UNYX Storage/R2, respaldos y SMTP **independientes de DEV**. No copiar compradores, pedidos de prueba, pagos Sandbox, credenciales ni tokens, ni contenido no aprobado.
- El repo Pao es autónomo: frontend raíz + `server/` propio; contextos Docker `./server` y `.`; sin dependencias de `unyx_commerce`.
- `deploy-production.sh` exige `--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY`.

## 2. Configuración inicial
```bash
mkdir -p /docker/unyx-storefronts/pao-barzallo
cd /docker/unyx-storefronts/pao-barzallo
git clone --branch main https://github.com/UNYX-SOLUTIONS/pao-barzallo.git prod
cd /docker/unyx-storefronts/pao-barzallo/prod
cp .env.production.example .env.production
chmod 600 .env.production
```
Completar manualmente en `.env.production`:
- `PRODUCTION_DOMAIN=www.paobarzallo.com`, `PRODUCTION_APEX_DOMAIN=paobarzallo.com`, `TRAEFIK_NETWORK=<red real>`, `TRAEFIK_ENTRYPOINT=websecure`, `TRAEFIK_CERTRESOLVER=letsencrypt`.
- `PAO_PROD_INTERNAL_SUBNET=172.31.0.0/24`; `BFF_TRUST_PROXY=172.31.0.0/24` (no usar `true`).
- `UNYX_COMMERCE_API_URL=https://api.commerce.unyxsolutions.com`, `UNYX_COMMERCE_SITE_KEY=pao-barzallo`, `UNYX_STOREFRONT_KEY=<credencial productiva independiente>`, `STOREFRONT_PUBLIC_URL=https://www.paobarzallo.com`.
- `BFF_SESSION_SECRET=$(openssl rand -hex 32)` (generar y guardar en gestor de secretos).
- `PRODUCTION_IMAGE_TAG` se deriva del commit si está vacío/local.
- En Commerce producción: sitio `pao-barzallo`, módulos CMS/CATALOG/PAYMENTS/BUYER_MANAGEMENT/BOOKINGS, UNYX Storage/R2 propio, SMTP real y proveedor de pago reales solo con autorización; productos/categorías publicados; contenido comercial aprobado transferido sin datos de prueba.

## 2.1 SEO y verificación (Fase 10C)
- PROD respeta `globals.seo.indexable` y contenido SEO publicado; el canonical se normaliza a `https://www.paobarzallo.com` (conservando la ruta) aunque el CMS apunte al apex u otro host. No hay noindex de ambiente en PROD.
- El deploy reintenta fallos transitorios de TLS con timeout default 180 s (`HTTPS_VERIFY_TIMEOUT_SECONDS`, `HTTPS_VERIFY_INTERVAL_SECONDS`, `HTTPS_PROBE_TIMEOUT_SECONDS`) y reconcilia registros de despliegue atómicamente sin rebuild/reinicio si el runtime es válido pero faltan registros; ver `docs/CONTRATO_IDENTIDAD_CMS.md` de Pao para logo, favicon, menús, footer, sociales y SEO aprobados.

## 2.2 Nginx/carrito invitado (INC-25)
- Paridad DEV/PROD: `limit_except GET HEAD POST PATCH DELETE OPTIONS { deny all; }` en `/api/storefront/`, `map` de `X-Forwarded-Proto` preservando HTTPS de Traefik, timeouts 300s y `proxy_buffering off` para descargas de hasta 100 MB. Validar `nginx -t` dentro del contenedor frontend productivo antes de habilitar tráfico y repetir el smoke test de carrito anónimo/checkout/pago con credenciales productivas solo cuando esté autorizado.

## 3. Despliegue (solo tras autorización)
```bash
cd /docker/unyx-storefronts/pao-barzallo/prod
bash deploy-production.sh --check
bash deploy-production.sh --confirm-production
bash deploy-production.sh --status
```
El script valida env sin secretos, Compose (`config --quiet`), Docker, red Traefik, DNS, capacidad (RAM≥512 MB/disco≥4 GB configurables), `flock` por entorno + lock de build, construye secuencialmente BFF/frontend versionados, healthchecks, `/ready` autenticado, HTTPS, registra `.deployed-version`/`.deploy-pao/production/last.env`, logs sin secretos y rollback a imagen anterior si falla arranque/verificación. No modifica `pbarzallo.unyxsolutions.com` ni Commerce.

## 4. Verificación post-despliegue
- `https://www.paobarzallo.com/healthz`, `/api/storefront/site`, redirección `https://paobarzallo.com` → `https://www.paobarzallo.com`.
- Flujos: catálogo→compra digital→pago/pago confirmado→download grant→correo real autorizado→descarga; asesoría→hold→checkout→pago→confirmación/ICS; cuenta/recuperación; sesiones con cookies `Secure`, CSRF, logs sin secretos, headers de seguridad, BFF no expuesto.
- Validar recursos VPS (`docker stats`, memoria host) con DEV+PROD concurrentes.

## 5. Rollback
- Automático por script si falla arranque/verificación y existe imagen anterior.
- Manual:
```bash
cd /docker/unyx-storefronts/pao-barzallo/prod
PRODUCTION_IMAGE_TAG=<tag-anterior> docker compose -f docker-compose.production.yml --env-file .env.production up -d --no-build
```
- Retirar solo proyecto prod: `docker compose -f docker-compose.production.yml --env-file .env.production down` (sin `-v`); no afecta DEV, Commerce ni `pbarzallo.unyxsolutions.com`.
- Nunca borrar volúmenes, DB, credenciales ni restaurar datos automáticamente.

## 6. Recursos y riesgos
- VPS observado: 7.8 GiB RAM (~4.9 GiB disponible), 2 vCPU, 0 swap, 57 GB disco; subredes ocupadas Traefik 172.16.15.0/24, Commerce back 172.16.20.0/24, front 172.16.21.0/24, Storage back 172.16.18.0/24, front 172.16.19.0/24; 172.30/172.31 no ocupadas.
- Pao BFF 256 MB/0.75 CPU + frontend 128 MB/0.5 CPU por entorno (DEV+PROD ≈ 768 MB/2.5 CPU) más Commerce/DB/worker/Storage/Traefik; validar capacidad real antes de producción; no modificar swap/servidor desde esta fase. Builds secuenciales con lock por directorio; coordinar ventanas de build si DEV y PROD coexisten.
- Sesiones BFF en memoria (reinicio = re-login/carrito invitado perdido); evaluar almacén persistente si se requiere HA.
- Proveedor de pago real no seleccionado (no asumir Datafast); correos reales solo tras configuración/autorización SMTP/SPF/DKIM/DMARC.


## 7. Fase 10D — Datafast producción (bloqueada)
- Datafast PRODUCTION permanece bloqueada en código (`PAYMENTS_PRODUCTION_BLOCKED`) hasta autorización explícita. Antes de habilitar: validar contrato/credenciales productivas, requisitos PCI/SAQ y 3DS con Datafast/adquirente, configurar `shopperResultUrl=https://www.paobarzallo.com/checkout/resultado`, migración aditiva aplicada y pruebas Sandbox/E2E aprobadas. No usar credenciales de Luxviajes.
