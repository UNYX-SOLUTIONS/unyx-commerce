# Despliegue VPS — UNYX Commerce (desarrollo/staging primero)

**Fecha:** 2026-12-31  
**Referencias:** documento maestro v0.16, Fases 9A/9A.1/9A.2, `unyx-storage` (S08) y convenciones Barbosa/UNYX Storage.  
**Estado:** **Fase 9B.4 implementada en repositorio; despliegue pendiente con `git pull && bash deploy.sh`.** Las fases 9B.3/9B.4 no agregan migraciones nuevas; `VITE_DOWNLOAD_TIMEOUT_MS` es opcional (default dinámico) y el frontend debe reconstruirse para incluir `nginx-logging.conf` y el nuevo cliente de descarga. Ver `docs/FASE9B_4_SEGURIDAD_DESCARGAS_DIGITALES.md` y `docs/VALIDACION_FASE9B_4.md`.

**Contexto 9B.3 (histórico):** Fase 9B.3 implementada en repositorio; recuperación de staging pendiente del operador con `git pull && bash deploy.sh`. Staging tiene registrado el commit `d3c867e` con los 4 contenedores healthy pero con una inconsistencia detectada: la imagen desplegada contiene 16 migraciones y PostgreSQL solo 15 (`20270101230000_phase9b2_storage_consistency_upload_limits` pendiente) porque `migrate.sh` usaba la imagen anterior por sobrescritura del tag al recargar `.env.staging`. La Fase 9B.3 hace determinista la imagen de migración, valida repositorio↔imagen↔PostgreSQL por nombre/checksum, elimina el no-op con migraciones pendientes y añade diagnóstico a `--check`/`--status`. No se conectó al VPS ni se ejecutó Docker/PostgreSQL real en esta máquina. Ver `docs/FASE9B_3_CONSISTENCIA_MIGRACIONES.md`, `docs/VALIDACION_FASE9B_3.md`, `docs/FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md` y `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`.

## 1. Resumen de auditoría previa

### Repositorios revisados

- `unyx-commerce`: Compose base/dev, Dockerfiles, nginx, worker, backups, healthchecks, storage abstraction, env examples.
- `unyx-storage` (solo lectura, no modificado): `docker-compose.prod.yml`, `docker-compose.prod.db.yml`, `.env.production.example`, `docs/DEPLOYMENT.md`, `docs/PRODUCTION_RUNBOOK.md`, `docs/S08_BARBOSA_REFERENCE.md`, `docs/API.md`. Convenciones adoptadas:
  - Compose con `name`, imágenes etiquetables para rollback, red externa `traefik` (`name: ${TRAEFIK_NETWORK:-traefik}`, `external: true`), labels `traefik.docker.network`, entrypoint/certresolver configurables, middlewares de cabeceras exclusivos, `restart: unless-stopped`, `init`, `no-new-privileges`, límites de recursos configurables, logs `json-file` rotados.
  - Sin puertos publicados para web/API/DB; acceso solo por Traefik; PostgreSQL dedicado sin exposición.
  - Migraciones manuales one-off; bootstrap administrativo explícito; actualización vía Git con respaldo, tag de imagen y rollback documentado.

### Inspección SSH del VPS

- En la máquina de desarrollo **no existe `~/.ssh` ni configuración/claves SSH** (`NO .ssh directory`); no hay host autorizado configurado. **No se realizó conexión SSH ni inspección del VPS.**
- Antes de desplegar, ejecutar en el VPS (solo lectura) `infrastructure/scripts/preflight-vps.sh` y compartir la salida o autorizar acceso SSH de solo lectura. Comandos equivalentes:

```bash
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
docker network ls
docker volume ls
docker ps --format '{{.Names}}\t{{.Image}}' | grep -i traefik
docker inspect <contenedor-traefik> --format '{{json .NetworkSettings.Networks}}'
free -h; df -h; nproc; uptime
ss -ltnp | grep -E ':80|:443|:3000|:3001|:4000|:5000|:5432' || true
```

- **Recursos disponibles, red Traefik real, entrypoint, certresolver y posibles colisiones quedan pendientes de esa inspección autorizada.**

## 2. Servicios, redes, volúmenes y dominios que se crearían (PREVISUALIZACIÓN)

### Servicios (desarrollo/staging; `INSTANCE_NAME=unyx-commerce`)

| Servicio Compose | Contenedor | Imagen | Puertos host | Redes | Función |
|---|---|---|---|---|---|
| `frontend` | `unyx-commerce-frontend` | `unyx-commerce-frontend:<tag>` | **Ninguno** (solo Traefik) | `unyx-commerce-front`, `traefik` (externa) | Panel admin/nginx, proxy `/api` interno |
| `backend` | `unyx-commerce-backend` | `unyx-commerce-backend:<tag>` | **Ninguno** | `unyx-commerce-front`, `unyx-commerce-back`, `traefik` | API Express/Prisma, health `/api/health/ready` |
| `worker` | `unyx-commerce-worker` | misma imagen backend | **Ninguno** | `unyx-commerce-back` | Outbox/notificaciones/reservas + heartbeat |
| `postgres` | `unyx-commerce-db` | `postgres:16-alpine` | **Ninguno** | `unyx-commerce-back` | PostgreSQL 16 dedicado, volumen exclusivo |

Producción (`INSTANCE_NAME=unyx-commerce-prod`, `COMPOSE_PROJECT_NAME=unyx-commerce-prod`) usaría `unyx-commerce-prod-*`, redes/volúmenes `unyx-commerce-prod-*` y los mismos servicios, sin compartir nada con desarrollo. **No se desplegará producción en esta etapa.**

### Redes

- Se **reutiliza** la red externa de Traefik (`${TRAEFIK_NETWORK:-traefik}`), que debe existir y ser verificada. **No se crea ni modifica Traefik.**
- Se crearían únicamente redes exclusivas del stack:
  - `unyx-commerce-front` (`${INSTANCE_NAME}-front`).
  - `unyx-commerce-back` (`${INSTANCE_NAME}-back`), privada para DB/backend/worker.

### Volúmenes nuevos (desarrollo/staging)

- `unyx-commerce-postgres-data` → `/var/lib/postgresql/data`.
- `unyx-commerce-uploads-data` → `/data/uploads` (públicos locales/fallback y archivos no compatibles).
- `unyx-commerce-private-uploads-data` → `/data/private` (privados locales/fallback).
- No se eliminan ni reutilizan volúmenes existentes; UNYX Storage conserva los archivos compatibles en su bucket/proyecto, evitando duplicar almacenamiento en el VPS.

### Dominios requeridos (nomenclatura definitiva)

| Entorno | Panel admin | API backend |
|---|---|---|
| **Desarrollo/staging** | `dev.commerce.unyxsolutions.com` | `api.dev.commerce.unyxsolutions.com` |
| **Producción (no activar)** | `commerce.unyxsolutions.com` | `api.commerce.unyxsolutions.com` |

- DNS A/AAAA de los dominios de desarrollo debe ser autorizado/creado antes de que Traefik emita certificados; **no se modificó DNS**.
- Storefront Pao de desarrollo: dominio pendiente de definición/autorización (`STOREFRONT_DOMAIN` vacío en `.env.staging.example`); no se cambia la conexión demo actual.

### Variables pendientes en el VPS (`.env.staging` local, chmod 600)

- `POSTGRES_PASSWORD`, `JWT_SECRET`, `PAYMENT_ENCRYPTION_KEY` (generar con `generate-env-secrets.sh` u `openssl rand -hex`).
- `TRAEFIK_NETWORK`, `TRAEFIK_ENTRYPOINT`, `TRAEFIK_CERTRESOLVER` verificados en VPS.
- `VITE_PAO_PREVIEW_URL` y `STOREFRONT_*` cuando se autorice dominio Pao de desarrollo.
- SMTP de pruebas (`SMTP_ALLOWED_HOSTS`) autorizado; Sandbox permitido en staging; sin correos externos no autorizados.
- API Key de UNYX Storage para proyecto de pruebas (se configura cifrada desde el panel, no en `.env` idealmente).
- No se requieren contraseñas de seed para usuarios; el SUPER_ADMIN se crea vía CLI con prompt oculto.

## 3. Riesgos identificados

| Riesgo | Mitigación preparada |
|---|---|
| Colisión con contenedores/redes/volúmenes/routers de UNYX Storage u otros stacks | Prefijos exclusivos `unyx-commerce-*` / `unyx-commerce-prod-*`, preflight de solo lectura y verificación de labels |
| Red/certresolver reales distintos a `traefik`/`websecure`/`letsencrypt` | Variables configurables `TRAEFIK_*`; verificación obligatoria antes de desplegar |
| Certificados TLS de subdominios anidados | Routers con `Host(...)` explícito por host; ACME por router; DNS A/AAAA autorizado; verificación post-TLS |
| Escrituras en bucket productivo de UNYX Storage | No usar `storage-api.unyxsolutions.com`/bucket productivo sin aprobación; solicitar proyecto de pruebas exclusivo/API Key con scopes mínimos; credenciales cifradas por sitio |
| Secretos en Git/logs/imágenes | `.env.*` ignorados, `.dockerignore` excluye env, `generate-env-secrets.sh` no imprime valores, logs redactados, bootstrap sin contraseña por defecto |
| Migraciones irreversibles en rollback de imagen | Respaldo completo antes de actualizar; rollback de aplicación no revierte migraciones; restauración en base aislada documentada |
| Semilla de desarrollo en VPS | `install-vps.sh` no ejecuta seed por defecto; `RUN_CONTENT_SEED=true` prohibido en producción; seed sin usuarios/contraseñas por defecto fuera de desarrollo |
| Acceso público a PostgreSQL/Mailpit/worker | DB y worker sin puertos/red privada; Mailpit solo en compose dev local y no incluido en VPS |
| Falta de validación Docker real | Declarada pendiente en `VALIDACION_DOCKER_REAL.md`; no se declara aprobada hasta ejecutar en host autorizado |

## 4. Comandos exactos para el PRIMER despliegue en VPS (ESPERANDO AUTORIZACIÓN)

> Ejecutar **solo** después de autorizar el despliegue y confirmar DNS/Traefik/recursos. Sustituir `<URL_REPO_UNYX_COMMERCE>` por el repositorio autorizado.

```bash
# 1) Preparar directorio y código (sin tocar otros stacks)
sudo mkdir -p /docker/unyx-commerce
sudo chown "$USER":"$USER" /docker/unyx-commerce
cd /docker/unyx-commerce
git clone <URL_REPO_UNYX_COMMERCE> .

# 2) Preflight de solo lectura: recursos, Traefik, redes, volúmenes y colisiones
bash infrastructure/scripts/preflight-vps.sh

# 3) Crear entorno local del VPS y generar secretos (no imprime valores)
cp .env.staging.example .env.staging
chmod 600 .env.staging
# Editar dominios/Traefik/SMTP/STORAGE y cualquier variable pendiente:
nano .env.staging
bash infrastructure/scripts/generate-env-secrets.sh .env.staging

# 4) Verificar Traefik/red real (NO asumir valores)
#   docker ps --format '{{.Names}}\t{{.Image}}' | grep -i traefik
#   docker inspect <traefik> --format '{{json .NetworkSettings.Networks}}'
# Ajustar en .env.staging: TRAEFIK_NETWORK, TRAEFIK_ENTRYPOINT, TRAEFIK_CERTRESOLVER

# 5) Instalación inicial idempotente (build, DB, migraciones, bootstrap seguro, arranque, healthchecks)
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/install-vps.sh

# 6) (Opcional staging/desarrollo, tras bootstrap) cargar contenido Pao de pruebas sin usuarios por defecto:
#    Añadir RUN_CONTENT_SEED=true al comando anterior (NUNCA en producción).

# 7) Configurar UNYX Storage para el sitio Pao (solo con autorización y proyecto de pruebas):
#    - Verificar servicio existente: curl -fsS https://storage-api.unyxsolutions.com/health
#    - Crear/reutilizar proyecto EXCLUSIVO de pruebas UNYX Commerce (previa aprobación si el bucket es productivo)
#    - Crear API Key con scopes mínimos: files:upload, files:read, files:list, storage:stats
#    - Iniciar sesión superadmin en https://dev.commerce.unyxsolutions.com
#    - Configuración → Almacenamiento: UNYX Storage, projectId/nombre, API Key; Probar conexión
#    - No usar archivos reales ni proyectos de otros clientes en pruebas.

# 8) Verificaciones post-despliegue
docker compose --env-file .env.staging ps
docker inspect --format '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' \
  unyx-commerce-frontend unyx-commerce-backend unyx-commerce-worker unyx-commerce-db
curl -fsS https://api.dev.commerce.unyxsolutions.com/api/health/ready
curl -fsSI https://dev.commerce.unyxsolutions.com/
```

## 5. Procedimiento de actualización (Git) y rollback

Procedimiento habitual (Fase 9B.1; ver `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`):

```bash
cd /docker/unyx-commerce
git pull
bash deploy.sh
```

- `deploy.sh` (raíz) no hace `git pull`; usa `.env.staging` por defecto (`--env`/`--env-file` para otro entorno), exige árbol Git limpio y valida sin mostrar secretos.
- Ejecuta: validaciones → respaldo completo → verificación de respaldo (SHA-256, catálogo PostgreSQL, tar y volúmenes reales) → preservación de imágenes y Compose anterior → build secuencial backend/frontend → migraciones Prisma solo pendientes (sin seed/bootstrap/reset/push) → actualización únicamente de backend/worker/frontend → healthchecks de 4 contenedores/API/worker → HTTPS frontend/API → registro de versión.
- Staging no pide confirmaciones interactivas. Producción requiere `--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY`.
- Ante fallo temprano no modifica servicios; ante fallo de build mantiene la versión previa; ante fallo de migración detiene y conserva evidencias; ante fallo de arranque hace rollback automático solo si no hubo migraciones nuevas. Nunca revierte migraciones ni restaura bases automáticamente.
- Comandos auxiliares: `bash deploy.sh --check`, `bash deploy.sh --status`, `bash deploy.sh --help`.
- Estado local `.deploy/` (`deploy.lock`, `in-progress.env`, `releases/prev-*`, `failures/`) y logs `logs/deploys/` con duración, commits, etiquetas, respaldo y resultado (sin secretos).
- `update-git.sh` se mantiene por compatibilidad, pero el procedimiento vigente es `bash deploy.sh`.
- Rollback de aplicación manual: usar el Compose preservado en `.deploy/releases/prev-*/` con `UNYX_COMMERCE_IMAGE_TAG=<tag-anterior>` y `up -d --no-deps --no-build`; **no revierte migraciones**; si el esquema es incompatible, restaurar respaldo verificado en base/entorno aislado (ver `docs/INSTALACION_Y_ACTUALIZACIONES.md`).
- Nunca usar `docker compose down -v`, `docker system prune` global ni borrar volúmenes.

### 5.1 Fase 9B.2 — migración y variables nuevas

- `git pull && bash deploy.sh` aplica la migración pendiente `20270101230000_phase9b2_storage_consistency_upload_limits` (columnas nullable de límites en `StorageConfiguration` y tabla `StorageDeletionJob`), sin seed, reset ni `db push`. La migración es compatible con datos/clientes/credenciales existentes.
- Variables opcionales con defaults seguros: `MEDIA_MAX_UPLOAD_MB=15`, `DIGITAL_MAX_UPLOAD_MB=100`, `VITE_UPLOAD_TIMEOUT_MS=900000`. `.env.staging` actual sigue funcionando sin edición; los límites también se pueden configurar por sitio en **Almacenamiento** (superadmin). `UNYX_STORAGE_TIMEOUT_MS=15000` existente sigue siendo válido para metadatos porque las subidas usan timeout por tamaño.
- `deploy.sh` valida con `validate-env.sh` que los límites sean enteros 1–100 MB y los timeouts milisegundos positivos; no imprime secretos.
- Nginx (`client_max_body_size 200M`) y Traefik no requieren cambios para PDF hasta 100 MB; el límite efectivo de UNYX Storage debe confirmarse en staging.
- Validación posterior recomendada: `bash deploy.sh --status`, health/readiness, una imagen optimizada (Content-Type WebP con URL `.jpg`), un PDF de 8 MB, una eliminación con/reintento de permisos y la reconciliación dry-run. Ver `docs/VALIDACION_FASE9B_2.md` §6.

### 5.2 Fase 9B.3 — consistencia de migraciones y recuperación de staging

- `migrate.sh` usa de forma determinista la imagen backend objetivo (`MIGRATION_IMAGE_TAG`/`UNYX_COMMERCE_IMAGE_TAG` explícitos, restaurados tras `load_env_file`), valida que Compose resuelva esa misma imagen y compara por nombre + checksum SHA-256 el repositorio, la imagen objetivo y `_prisma_migrations`. Antes de migrar exige repositorio=imagen; después exige repositorio=imagen=PostgreSQL, 0 pendientes y `prisma migrate status` 0.
- `deploy.sh` transmite explícitamente el tag objetivo a `migrate.sh`, exige `STATE=CONSISTENT` en el resultado y no hace no-op si el commit figura desplegado pero hay migraciones pendientes: en ese caso crea respaldo verificado, reconstruye imagen objetivo y reconcilia (sin SQL manual, seed, reset ni `db push`).
- `bash deploy.sh --check` y `bash deploy.sh --status` son de solo lectura e informan commit objetivo/desplegado, imagen objetivo y efectiva, migraciones en repositorio/imagen/PostgreSQL, pendientes por nombre y estado `CONSISTENT | PENDING_MIGRATIONS | IMAGE_MISMATCH | MIGRATION_FAILED | SCHEMA_INCONSISTENT | UNVERIFIED`; si la imagen objetivo aún no existe lo indican claramente sin compilarla.
- Recuperación de staging: `cd /docker/unyx-commerce && git pull && bash deploy.sh`. Salida esperada en etapa 07: `Estado de consistencia de migraciones: PENDING_MIGRATIONS` (16/16/15) → `Migraciones: APPLIED=yes (16/16, estado CONSISTENT)`. Luego `bash deploy.sh --status` debe mostrar `Estado de consistencia: CONSISTENT` y una segunda ejecución de `bash deploy.sh` debe informar “No hay cambios pendientes”. No requiere intervención manual adicional. Ver `docs/VALIDACION_FASE9B_3.md`.

## 6. Preparación Pao Barzallo para staging

- El frontend Pao sigue siendo independiente. Se añadieron plantillas en su repo: `.env.development.example` y `.env.production.example` con:
  - `VITE_UNYX_API_URL=https://api.dev.commerce.unyxsolutions.com/api`
  - `VITE_UNYX_SITE_KEY=pao-barzallo`
  - `VITE_UNYX_PREVIEW_ORIGINS=https://dev.commerce.unyxsolutions.com`
  - `VITE_UNYX_PAGE_SLUG=inicio`
- No se modificó la conexión de la web demo actual ni su diseño; no se desplegó una instancia Pao de desarrollo todavía.
- Cuando se autorice el dominio del frontend Pao de desarrollo: definir `STOREFRONT_DOMAIN`/`STOREFRONT_ALLOWED_ORIGINS`/`STOREFRONT_PUBLIC_URL` y `VITE_PAO_PREVIEW_URL` en `.env.staging` (y rebuild del frontend admin si cambia la URL de preview), y compilar Pao con su `.env.development`.
- Validación funcional Pao pendiente de ejecutarse en staging: inicio, Sobre mí, Asesorías, Shop, productos digitales, carrito, checkout Sandbox, reservas, portal del comprador y descargas (ver `docs/VALIDACION_DOCKER_REAL.md`).

## 7. Checklist de despliegue (estado real)

| Ítem | Estado |
|---|---|
| Auditoría de repositorios y convenciones UNYX Storage | Hecho (solo lectura) |
| Inspección SSH VPS (contenedores/redes/volúmenes/recursos/Traefik) | **Pendiente: sin acceso SSH autorizado/configurado** |
| Compose final, Traefik externo, dominios definitivos, env examples | Preparado y revisado estáticamente |
| Scripts preflight/install/update/backup/generate-secrets | Preparados (no ejecutados contra VPS) |
| Autorización para desplegar desarrollo | **Pendiente** |
| DNS dev.commerce / api.dev.commerce | **No creado; requiere autorización** |
| Proyecto/API Key de pruebas UNYX Storage | **Pendiente de autorización/aprobación** |
| Validación Docker real, persistencia, restauración y E2E | **Pendiente en host autorizado con Docker** |
| Producción | **No activar** |
