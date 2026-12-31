# Instalación y actualizaciones — UNYX Commerce en VPS

## 1. Requisitos del host

- Docker Engine + Docker Compose v2.
- Traefik existente en ejecución con red externa, entrypoint HTTPS y `certresolver` verificables.
- Git, curl, openssl.
- DNS autorizado de los dominios a usar (`dev.commerce.unyxsolutions.com`, `api.dev.commerce.unyxsolutions.com`).
- Acceso SSH autorizado y recursos suficientes (verificar con `preflight-vps.sh`).
- No instalar un segundo Traefik, Mailpit ni PostgreSQL compartido con otros stacks.

## 2. Estructura en el VPS

```text
/docker/unyx-commerce/
  docker-compose.yml
  .env.staging                # secreto, chmod 600, fuera de Git (desarrollo/staging)
  .deployed-version           # registro local de versión desplegada
  backups/                    # respaldos completos (fuera de Git/Docker)
  infrastructure/scripts/
```

Producción futura usaría un directorio/entorno independiente (idealmente `/docker/unyx-commerce-prod`), `.env.production` y prefijo `unyx-commerce-prod` para contenedores, redes, volúmenes, secretos y routers.

## 3. Instalación inicial reproducible (desarrollo/staging)

```bash
# En el VPS, tras autorización y con DNS/Traefik verificados
sudo mkdir -p /docker/unyx-commerce && sudo chown "$USER":"$USER" /docker/unyx-commerce
cd /docker/unyx-commerce
git clone <URL_AUTORIZADA_UNYX_COMMERCE> .

# Preflight de solo lectura
bash infrastructure/scripts/preflight-vps.sh

# Entorno y secretos (no se imprimen secretos)
cp .env.staging.example .env.staging
chmod 600 .env.staging
# Editar dominios/Traefik/SMTP/STORAGE/etc.
nano .env.staging
bash infrastructure/scripts/generate-env-secrets.sh .env.staging

# Instalación idempotente
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/install-vps.sh
```

`install-vps.sh`:

1. Verifica herramientas, variables obligatorias, ausencia de placeholders, longitudes de secretos, restricciones de producción y existencia de la red Traefik.
2. Valida `docker compose config` y construye imágenes etiquetadas con `UNYX_COMMERCE_IMAGE_TAG`.
3. Inicia PostgreSQL dedicado (sin puertos públicos) y espera `healthy`.
4. Ejecuta `prisma migrate deploy` (idempotente).
5. Ejecuta `bootstrap-admin.js --check`; si no existe SUPER_ADMIN, ejecuta `bootstrap-admin.js --confirm` con `-it` y prompt oculto (correo, contraseña y confirmación). **No usa contraseñas por defecto, no sobrescribe un SUPER_ADMIN existente y exige TTY interactiva**.
6. No ejecuta seed de contenido ni crea usuarios demo; el instalador no siembra datos. El seed manual (`seed.sh`) solo permite staging/desarrollo y rechaza `APP_ENV=production`.
7. Levanta backend/worker/frontend, espera healthchecks (`http://127.0.0.1:3000/api/health/ready`, worker heartbeat) y verifica salud interna.
8. Registra commit/tag/entorno en `.deployed-version` y comprueba URLs públicas (advierte si DNS/TLS aún no está listo; no modifica Traefik/DNS).

Notas:

- PostgreSQL, backend y worker no publican puertos; el frontend en staging/producción tampoco publica puertos (solo Traefik). En dev local, `docker-compose.dev.yml` publica frontend/PostgreSQL/Mailpit en loopback.
- Si el bootstrap no tiene TTY falla explícitamente; ejecutar en sesión SSH interactiva (y con `docker compose run --rm --no-deps -it backend ...`). No se aceptan contraseñas por `ADMIN_PASSWORD` ni por variables/argumentos. Para recuperación autorizada usar `reset-admin-password.js --confirm` con `-it`, que incrementa `sessionVersion` e invalida sesiones previas.
- No ejecutar `prisma migrate reset`, seed de desarrollo en producción ni `docker compose down -v`.
- Si el `docker-compose.yml` del VPS fue editado manualmente, revisar `git status`/diff y conciliarlo antes de actualizar; `update-git.sh` exige árbol limpio y no sobrescribe cambios locales. Ver `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`.

## 4. Generación segura de secretos

```bash
cp .env.staging.example .env.staging && chmod 600 .env.staging
nano .env.staging   # dominios, Traefik, SMTP, storage
bash infrastructure/scripts/generate-env-secrets.sh .env.staging
```

- Genera `POSTGRES_PASSWORD` (32 bytes hex URL-safe), `JWT_SECRET` (48 bytes hex) y `PAYMENT_ENCRYPTION_KEY` (48 bytes hex) si siguen como `CHANGE_THIS...`; no muestra valores.
- Secretos nunca en Git, imágenes, logs ni tickets; gestionar copia en bóveda segura.
- API Keys de UNYX Storage se configuran desde el panel y se cifran por sitio en base de datos; no se colocan en el frontend ni en `.env` salvo procedimiento de emergencia autorizado.

## 5. Actualización mediante Git

```bash
cd /docker/unyx-commerce
# Verificar estado y que no haya cambios locales versionados
git status
CONFIRM_UPDATE=APPLY PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/update-git.sh
```

`update-git.sh`:

1. Exige `CONFIRM_UPDATE=APPLY` y árbol Git sin cambios locales versionados (no sobrescribe modificaciones).
2. Respaldo completo previo (`backup-full.sh`: PostgreSQL + multimedia + archivos privados + manifiesto/SHA-256).
3. `git fetch --prune`, checkout de rama y `git pull --ff-only`.
4. Genera nueva etiqueta `UNYX_COMMERCE_IMAGE_TAG=<timestamp>-<commit>` en `.env` (conserva anterior para rollback).
5. Valida Compose y construye imágenes.
6. Asegura PostgreSQL, ejecuta migraciones controladas (`migrate.sh` con respaldo/estado/deploy/estado).
7. Actualiza backend/worker/frontend con `up -d` (sin borrar volúmenes), verifica healthchecks y registra `.deployed-version`.
8. No ejecuta `docker system prune`, no usa `down -v`, no destruye volúmenes.

Compatibilidad de migraciones: Prisma no genera migraciones `down` automáticas. Revisar migraciones nuevas antes de actualizar (`prisma migrate status`, diff de `prisma/migrations`); si una migración elimina/transforma datos, programar respaldo y ventana. Revertir una imagen **no revierte** una migración.

## 6. Rollback

### Rollback de aplicación (no revierte migraciones)

```bash
cd /docker/unyx-commerce
# editar .env.staging → UNYX_COMMERCE_IMAGE_TAG=<tag-anterior>
docker compose --env-file .env.staging up -d --no-build
```

Verificar healthchecks y logs. No tocar PostgreSQL ni volúmenes. Los datos nuevos creados durante el release pueden no ser compatibles con la versión anterior.

### Rollback con restauración de base de datos (si migración incompatible)

1. Detener backend/worker/frontend (`docker compose ... stop backend worker frontend`), no borrar volúmenes.
2. Verificar respaldo con `verify-backup.sh`.
3. Restaurar en base/instancia aislada (`restore-backup.sh` como ensayo; para producción, procedimiento autorizado con la app detenida), validar integridad/datos.
4. Desplegar la versión de aplicación correspondiente al respaldo y verificar `/api/health/ready`, worker y flujos.
5. Nunca eliminar volúmenes ni `docker compose down -v`.

## 7. Respaldos y verificación

```bash
# Respaldo completo
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/backup-full.sh
# Verificación
bash infrastructure/scripts/verify-backup.sh /docker/unyx-commerce/backups/full_<timestamp>
# Restauración de ensayo en contenedor aislado (sin red/puertos)
bash infrastructure/scripts/restore-backup.sh /docker/unyx-commerce/backups/full_<timestamp>
```

Los scripts son conscientes de `INSTANCE_NAME` (contenedor `<INSTANCE_NAME>-db` y volúmenes `<INSTANCE_NAME>-postgres-data`, `-uploads-data`, `-private-uploads-data`). La restauración `pg_dump/pg_restore` real en Docker permanece pendiente de ejecutar en host autorizado (ver `VALIDACION_DOCKER_REAL.md`).

## 8. Verificaciones post-instalación/actualización

```bash
docker compose --env-file .env.staging ps
docker inspect --format '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' \
  unyx-commerce-db unyx-commerce-backend unyx-commerce-worker unyx-commerce-frontend
curl -fsS https://api.dev.commerce.unyxsolutions.com/api/health/ready
curl -fsSI https://dev.commerce.unyxsolutions.com/
# Diagnóstico superadmin (token con permisos SUPER_ADMIN)
curl -fsS https://api.dev.commerce.unyxsolutions.com/api/v1/admin/system/overview -H "Authorization: Bearer <TOKEN>"
```

Checklist operativo completo en `docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md`.
