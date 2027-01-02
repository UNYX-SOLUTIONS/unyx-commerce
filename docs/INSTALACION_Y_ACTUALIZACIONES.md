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
  deploy.sh                   # punto único de despliegue/actualización
  .env.staging                # secreto, chmod 600, fuera de Git (desarrollo/staging)
  .deployed-version           # registro local de versión desplegada
  .deploy/                    # estado, lock, releases previos y evidencias (ignorado por Git)
  logs/deploys/               # logs por despliegue e historial (ignorado por Git)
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

## 5. Actualización mediante Git (procedimiento habitual)

```bash
cd /docker/unyx-commerce
git pull
bash deploy.sh
```

`deploy.sh` (raíz del repositorio) es el punto único de entrada y **no ejecuta `git pull`**. Usa `.env.staging` por defecto; se puede seleccionar otro archivo con `--env-file RUTA` o `--env NOMBRE`. Ejecuta 10 etapas: validaciones previas, respaldo completo, verificación de respaldo (SHA-256, catálogo PostgreSQL, tar y volúmenes reales), preservación de imágenes y Compose anterior, build backend, build frontend, migraciones Prisma, actualización de backend/worker/frontend, healthchecks y verificación HTTPS externa. Solo registra la versión en `.deployed-version` y actualiza `UNYX_COMMERCE_IMAGE_TAG` en el `.env` tras superar todas las verificaciones.

Comportamiento operativo:

- Sin confirmaciones interactivas en staging/desarrollo. En producción exige `--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY`.
- No ejecuta seed, bootstrap, `migrate reset`, `db push`, `docker system prune`, `down -v` ni toca Traefik/DNS/volúmenes.
- `migrate.sh` distingue migraciones pendientes (código 1 de `prisma migrate status`) de errores de conexión, divergencias o migraciones fallidas; solo detiene backend/worker cuando hay pendientes y aplica únicamente `prisma migrate deploy`.
- Build secuencial backend → frontend para reducir consumo de RAM; el worker reutiliza la imagen del backend.
- Respaldo atómico y reutilización de respaldo reciente verificado del mismo commit para evitar duplicados.
- `flock` bloquea despliegues simultáneos; el estado local `.deploy/` permite reanudar de forma segura tras fallos tempranos.
- Si falla el arranque sin migraciones nuevas, restaura automáticamente la versión anterior con el Compose preservado; si hubo migraciones, no revierte ni restaura bases y muestra instrucciones de recuperación.
- Logs por despliegue en `logs/deploys/deploy_<UTC>_<commit>.log` (sin secretos) con duración, commits, etiquetas, respaldo y resultado; historial en `logs/deploys/history.log`.

Comandos auxiliares:

```bash
bash deploy.sh --check    # validaciones de solo lectura, sin modificar servicios
bash deploy.sh --status   # versión, contenedores, healthchecks y último respaldo
bash deploy.sh --help
```

Los scripts `infrastructure/scripts/update-git.sh` y `infrastructure/scripts/deploy.sh` se conservan por compatibilidad, pero el flujo vigente es `git pull && bash deploy.sh`. Detalle completo en `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`.

Compatibilidad de migraciones: Prisma no genera migraciones `down` automáticas. Revisar migraciones nuevas antes de actualizar (`prisma migrate status`, diff de `prisma/migrations`); si una migración elimina/transforma datos, programar respaldo y ventana. Revertir una imagen **no revierte** una migración.

### Fase 9B.2 — variables nuevas y compatibilidad

- Opcionales con default: `MEDIA_MAX_UPLOAD_MB` (15), `DIGITAL_MAX_UPLOAD_MB` (100, PDF), `VITE_UPLOAD_TIMEOUT_MS` (900000). Se pueden fijar en `.env` o límites por sitio en **Almacenamiento**; un `.env.staging` existente no necesita cambios.
- La migración `20270101230000_phase9b2_storage_consistency_upload_limits` se aplica sola en la etapa 07 de `deploy.sh`; no requiere pasos manuales, seed ni `db push`.
- Timeout backend→UNYX: `UNYX_STORAGE_TIMEOUT_MS` sigue aplicando a metadatos; las subidas/descargas grandes usan timeout calculado por tamaño, por lo que el valor existente `15000` no bloquea PDFs grandes.
- Documentación detallada: `docs/FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md` y validación posterior en `docs/VALIDACION_FASE9B_2.md`.

### Fase 9B.3 — consistencia de imagen/migraciones y diagnóstico

- `deploy.sh` pasa el tag objetivo explícitamente (`MIGRATION_IMAGE_TAG` y `UNYX_COMMERCE_IMAGE_TAG`); `migrate.sh` ya no permite que el `UNYX_COMMERCE_IMAGE_TAG` antiguo del `.env` sobrescriba la imagen nueva al recargar el archivo, valida la imagen efectiva de Compose y compara por nombre/checksum SHA-256 repositorio, imagen objetivo y `_prisma_migrations` antes y después de migrar.
- El no-op de `deploy.sh` exige esquema consistente: si el commit figura desplegado pero hay migraciones pendientes, ejecuta respaldo verificado y reconciliación segura. `bash deploy.sh --check` y `--status` muestran el estado `CONSISTENT/PENDING_MIGRATIONS/IMAGE_MISMATCH/MIGRATION_FAILED/SCHEMA_INCONSISTENT/UNVERIFIED` sin modificar servicios ni compilar imágenes.
- No se requieren migraciones ni variables nuevas para esta fase; el procedimiento sigue siendo `git pull && bash deploy.sh`. Ver `docs/FASE9B_3_CONSISTENCIA_MIGRACIONES.md` y `docs/VALIDACION_FASE9B_3.md`.

### Fase 9B.4 — seguridad de descargas digitales

- Sin migraciones Prisma nuevas. Variable opcional `VITE_DOWNLOAD_TIMEOUT_MS=900000` (default dinámico 120 s–30 min) para descargas privadas autenticadas; `.env` existente sigue funcionando.
- El despliegue reconstruye el frontend (nuevo `download.ts`/`ProductEditorPage` y `nginx-logging.conf` con formato seguro `unyx_safe`) y el backend (streaming privado local/S3/UNYX, rechazo de JWT en query `401 TOKEN_IN_QUERY_NOT_ALLOWED`, redacción de credenciales en logs). Ver validación posterior y procedimiento de exposición de tokens en `docs/FASE9B_4_SEGURIDAD_DESCARGAS_DIGITALES.md` y `docs/VALIDACION_FASE9B_4.md`.

## 6. Rollback

### Rollback de aplicación (no revierte migraciones)

`deploy.sh` realiza rollback automático únicamente si falla el arranque y no se aplicaron migraciones nuevas, usando el `docker-compose.yml` preservado en `.deploy/releases/prev-*/` y las imágenes `rollback-*`. Si hubo migraciones o el rollback no es seguro, no lo intenta y muestra instrucciones.

Rollback manual de aplicación (no revierte migraciones):

```bash
cd /docker/unyx-commerce
# Ver tag/commit anterior en .deployed-version o .deploy/last-deploy.env
# editar .env.staging → UNYX_COMMERCE_IMAGE_TAG=<tag-anterior>
docker compose -f .deploy/releases/prev-<commit>-<tag>/docker-compose.yml \
  --env-file .env.staging up -d --no-deps --no-build backend worker frontend
```

Verificar healthchecks y logs (`bash deploy.sh --status`). No tocar PostgreSQL ni volúmenes. Los datos nuevos creados durante el release pueden no ser compatibles con la versión anterior.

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
