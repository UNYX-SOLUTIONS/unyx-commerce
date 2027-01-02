# DEPLOY PRODUCCIÓN PAO BARZALLO (preparado, NO ejecutar sin autorización)

**Fecha:** 2026-01-02  
**Dominios:** web `https://www.paobarzallo.com` (apex `paobarzallo.com` redirige a www); panel `https://commerce.unyxsolutions.com`; API `https://api.commerce.unyxsolutions.com`.  
**Restricción:** no desplegar ni modificar VPS/DNS/Traefik desde este entorno. No usar credenciales de DEV. No habilitar pagos/correo reales sin autorización.

## 1. Independencia respecto a DEV y a la web existente
- Proyecto Compose: `pao-barzallo-prod` (`docker-compose.production.yml`), contenedores `pao-barzallo-prod-frontend`/`pao-barzallo-prod-bff`, imágenes `unyx-pao-barzallo-prod-*`, red interna `pao-barzallo-prod-internal` (subred `172.31.0.0/24`), routers Traefik `pao-barzallo-prod`/`pao-barzallo-prod-apex` y servicio `pao-barzallo-prod`. No colisiona con DEV (`pao-barzallo-dev`, subnet `172.30.0.0/24`, dominio dev) ni con `pbarzallo.unyxsolutions.com`.
- BFF sin puertos publicados; sólo frontend en red `traefik` externa. DNS/Traefik global los configura el administrador en ventana autorizada.
- Base de datos, credenciales Storefront, proyecto UNYX Storage/R2, respaldos y SMTP deben ser **independientes** de DEV. No copiar compradores, pedidos de prueba, pagos Sandbox, credenciales ni tokens.
- `DEPLOY_PRODUCTION_PAO.md` no se ejecutó; el script `deploy-production.sh` exige `--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY`.

## 2. Configuración
1. Directorio VPS sugerido: `/docker/pao-barzallo-prod`, rama `main`.
2. Copiar `.env.production.example` → `.env.production` (chmod 600) y completar manualmente:
   - `PRODUCTION_DOMAIN=www.paobarzallo.com`, `PRODUCTION_APEX_DOMAIN=paobarzallo.com`, `TRAEFIK_NETWORK` real.
   - `UNYX_COMMERCE_API_URL=https://api.commerce.unyxsolutions.com`, `UNYX_COMMERCE_SITE_KEY=pao-barzallo`, `UNYX_STOREFRONT_KEY` (credencial productiva independiente), `STOREFRONT_PUBLIC_URL=https://www.paobarzallo.com`.
   - `BFF_SESSION_SECRET` generado con `openssl rand -hex 32` y guardado en gestor de secretos.
   - `BFF_TRUST_PROXY=172.31.0.0/24` (coincide con `PAO_PROD_INTERNAL_SUBNET`); no usar `true`.
3. En Commerce producción: crear/configurar sitio `pao-barzallo`, módulos necesarios (CMS, CATALOG, PAYMENTS, BUYER_MANAGEMENT, BOOKINGS), UNYX Storage/R2 propio, SMTP real y proveedor de pago reales sólo con autorización; plantillas/identidad Pao; categorías/productos publicados.

## 3. Despliegue (después de autorización)
```bash
cd /docker/pao-barzallo-prod
git pull --ff-only
bash deploy-production.sh --check
bash deploy-production.sh --confirm-production
bash deploy-production.sh --status
```
El script valida env sin imprimir secretos, Compose (`config --quiet`), Docker, red Traefik, DNS, construye imágenes versionadas por commit/tag, levanta servicios, espera healthchecks, valida `/ready` autenticado y HTTPS, guarda logs sin secretos en `.deploy-pao/production/logs/`, lock `flock` e idempotencia (no-op si misma versión healthy). Rollback automático a imagen anterior si falla arranque/verificación (si existe); rollback manual: `PRODUCTION_IMAGE_TAG=<tag-anterior> docker compose -f docker-compose.production.yml --env-file .env.production up -d --no-build` (sin borrar volúmenes).

## 4. Verificación post-despliegue
- `https://www.paobarzallo.com/healthz`, `/api/storefront/site`, redirect 301/308 desde `https://paobarzallo.com` a `https://www.paobarzallo.com`.
- 4 flujos: catálogo→compra digital Sandbox/producción controlada→descarga; asesoría→hold→checkout→pago→confirmación; cuenta/login/recuperación; correos reales autorizados.
- Confirmar `/ready` OK, cookies `Secure`, CSRF activo, logs sin secretos, headers de seguridad, certificados TLS, no exposición de BFF.

## 5. Recursos y riesgos
- Pao BFF 256 MB/0.75 CPU + frontend 128 MB/0.5 CPU por entorno (DEV+PROD ≈ 768 MB RAM/2.5 CPU sólo Pao). Sumar Commerce DEV/PROD, PostgreSQL, Storage/worker, Traefik y otros proyectos del VPS. **Capacidad de 7.8 GiB sin swap no está validada con PROD concurrently**; medir `docker stats` y memoria del host antes de producción; considerar swap/redimensionamiento si fuese necesario (decisión del administrador).
- Sesiones BFF en memoria (se pierden al reiniciar el contenedor → re-login; carritos invitados se pierden). Aceptable MVP; evaluar Redis/SQLite persistente si se requiere alta disponibilidad.
- No copiar contenido de staging sin revisión: transferir únicamente contenido comercial aprobado (productos/categorías/imágenes/páginas/plantillas) mediante export/import controlado o carga administrativa; nunca datos personales/pedidos/credenciales.
- Pasarela real de Pao no definida; no asumir Datafast. Auditar proveedores en Commerce y obtener aprobación antes de integrar producción.
