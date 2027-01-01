# Fase 9A.2 — Correcciones derivadas del despliegue real en VPS

**Fecha:** 2026-12-31  
**Contexto:** primer intento real de instalación en `/docker/unyx-commerce` (staging `dev.commerce.unyxsolutions.com` / `api.dev.commerce.unyxsolutions.com`) con Traefik existente.  
**Estado:** correcciones implementadas y validadas en local; validación Docker/VPS real **pendiente** por falta de Docker local y de acceso autorizado al VPS.

## 1. Incidentes reales y causa raíz

| Incidente observado | Causa | Corrección implementada |
| --- | --- | --- |
| Crash-loop del worker con `ZodError: CORS_ORIGIN de producción debe usar HTTPS` | El worker no recibía `CORS_ORIGIN`; `env.ts` la exigía por `NODE_ENV=production` | Ancla `x-app-env` en `docker-compose.yml` compartida por backend y worker; incluye `CORS_ORIGIN`, dominios, storage, SMTP, TZ, etc. Test automático audita que todas las claves de `env.ts` (salvo `PORT`/`WORKER_POLL_MS` específicas) estén en el ancla |
| Scripts fallaban al leer `.env.staging` con `VITE_APP_NAME=UNYX Commerce (Dev)` | `set -a; source .env` interpretaba paréntesis/espacios como sintaxis Bash | `infrastructure/scripts/_env.sh`: parser `load_env_file` sin `source`/`eval`; `validate-env.sh` valida variables, placeholders, secretos, HTTPS y restricciones por entorno |
| Corepack/pnpm intentaba descarga interactiva en runtime | Scripts y healthchecks ejecutaban `pnpm` dentro del contenedor | Backend/worker usan `node` directo para migraciones, CLIs y healthchecks; `seed.sh` usa Node/tsx directo y bloquea producción; `COREPACK_ENABLE_DOWNLOAD_PROMPT=0` en build |
| Bootstrap creaba SUPER_ADMIN pero login devolvía 401 `INVALID_CREDENTIALS` | Causa raíz exacta no confirmada; hipótesis: captura raw del TTY sin confirmación ni verificación posterior (posible carácter perdido/corrupto o diferencia de hash) | CLIs reescritos: política de contraseña (12–72 bytes, mayúscula/minúscula/número, sin control), entrada oculta con confirmación, `StringDecoder` para UTF-8, verificación `bcrypt.compare` antes y después de persistir, compensación si falla, auditoría sin secretos y `--check` idempotente |
| Cambios de contraseña no invalidaban sesiones previas | JWT sin versión de sesión | `User.sessionVersion` + `sv` en JWT; `requireAuth` rechaza 401 si no coincide; reseteo incrementa versión y audita `ADMIN_PASSWORD_RESET`; bootstrap audita `ADMIN_BOOTSTRAPPED`/`ADMIN_BOOTSTRAP_VERIFICATION_FAILED` |
| Reinstalación no reanudable / riesgo de sobrescribir o borrar | Instalador sin etapas idempotentes ni confirmaciones | `install-vps.sh` con etapas `[0/9]..[9/9]`, respeta volúmenes, omite rebuild si la imagen existe (`FORCE_BUILD=true` para forzar), no hace seed, bootstrap con `-it` solo si no existe SUPER_ADMIN; `update-git.sh` con `CONFIRM_UPDATE=APPLY`, árbol limpio, respaldo previo, `pull --ff-only`, tag nuevo, migración con `CONFIRM_MIGRATION=APPLY`, sin `down -v` ni bootstrap/seed |

## 2. Bootstrap y reseteo administrativo seguro

- `apps/backend/src/cli/bootstrap-admin.ts` (`--check`, `--confirm`):
  - `--check` imprime solo `SUPERADMIN_EXISTS=yes|no` (sin TTY).
  - `--confirm` exige TTY interactiva, correo válido, contraseña con confirmación oculta y verificación bcrypt; crea como máximo un SUPER_ADMIN, toma advisory lock, audita y compensa si la verificación posterior falla. Si ya existe, no sobrescribe ni crea otro.
- `apps/backend/src/cli/reset-admin-password.ts` (`--confirm`):
  - Requiere TTY, permite `SUPER_ADMIN`/`CLIENT_ADMIN` activo, aplica la misma política, incrementa `sessionVersion` e invalida tokens previos, audita sin contraseña/hash.
- `apps/backend/src/cli/admin-cli-utils.ts`: validación de política (incluye máximo 72 bytes bcrypt), captura oculta con backspace/CRLF/UTF-8 multibyte, `assertPasswordMatchesPersisted`, `assertInteractiveTty`.
- No se aceptan contraseñas por variables de entorno ni argumentos; no hay contraseñas por defecto en el código.
- Uso en VPS (siempre con `-it` y terminal SSH interactiva):

```bash
cd /docker/unyx-commerce
docker compose --env-file .env.staging run --rm --no-deps -it backend \
  node apps/backend/dist/cli/bootstrap-admin.js --confirm

# Recuperación autorizada:
docker compose --env-file .env.staging run --rm --no-deps -it backend \
  node apps/backend/dist/cli/reset-admin-password.js --confirm
```

## 3. Sesión administrativa y auditoría

- Migración `20261231210000_phase9a2_admin_session_version_audit`:
  - `users.sessionVersion` (`INTEGER NOT NULL DEFAULT 0`).
  - Tabla `admin_audit_logs` (`id`, `tenantId?`, `actorUserId?`, `targetUserId?`, `action`, `metadata Json?`, `createdAt`) con índices por fecha/acción/actor.
- `signToken` incluye `sv`; `requireAuth` compara contra `user.sessionVersion` (usuarios legacy sin campo se tratan como 0 solo por compatibilidad de tests; en DB el campo es obligatorio) y responde 401 `Sesión administrativa invalidada; inicia sesión nuevamente`.
- El reseteo de contraseña y el bootstrap registran auditoría sin incluir contraseña, hash ni tokens.

## 4. Scripts de infraestructura

| Script | Comportamiento clave |
| --- | --- |
| `_env.sh` | `load_env_file`: parseo seguro `KEY=VALUE`, comillas simples/dobles, sin ejecutar contenido; rechaza valores sin comillas con caracteres especiales |
| `validate-env.sh <archivo> [vps|local]` | Valida requeridos, `APP_ENV`/`NODE_ENV`/`STORAGE_PROVIDER`, secretos mínimos, HTTPS para `CORS_ORIGIN`/storage/`STOREFRONT_ALLOWED_ORIGINS`, Sandbox/Mailpit prohibidos en producción y placeholders en perfil `vps`; no imprime valores |
| `install-vps.sh` | Reanudable `[0/9]..[9/9]`; verifica red Traefik; `compose config`; build solo si faltan imágenes; PostgreSQL healthy; `prisma migrate deploy` con Node directo; `bootstrap-admin.js --check` y `--confirm` con `-it` solo si no existe SUPER_ADMIN; levanta backend/worker/frontend; verifica 4 contenedores healthy, `/api/health/ready` interno y heartbeat del worker; registra `.deployed-version`; verificación externa solo advierte |
| `update-git.sh` | Exige `CONFIRM_UPDATE=APPLY` y árbol limpio; respaldo completo; `git fetch`/`pull --ff-only`; actualiza `UNYX_COMMERCE_IMAGE_TAG`; `compose config` y build; PostgreSQL healthy; `migrate.sh` con `CONFIRM_MIGRATION=APPLY`; `up -d` sin `down -v`; healthchecks; rollback documentado por tag; nunca ejecuta bootstrap ni seed |
| `migrate.sh` | Exige `CONFIRM_MIGRATION=APPLY`; valida entorno; respaldo completo; `prisma migrate status/deploy/status` con `node apps/backend/node_modules/prisma/build/index.js` |
| `backup-full.sh` / `backup-db.sh` | Respaldo PostgreSQL + multimedia + privados + manifiesto/SHA-256; `backup-db.sh` delega en el respaldo completo |
| `seed.sh` | Manual, solo staging/desarrollo; bloquea `APP_ENV=production`; sin pnpm (Node/tsx directo); nunca se invoca desde instalación/actualización |

## 5. Observabilidad y diagnóstico

- Logger Pino con `environment` y redacción de secretos/headers; `x-request-id` por petición.
- `GET /api/health` (proceso) y `GET /api/health/ready` (PostgreSQL `SELECT 1` + `getStorageProvider().healthCheck()`, responde 503 si degradado).
- Worker con heartbeat en tabla `worker_heartbeats`; `healthcheck.js` valida antigüedad máxima (`WORKER_HEALTH_MAX_AGE_SECONDS`) y se usa como healthcheck Docker.
- Panel SUPER_ADMIN `/sistema/diagnostico` con `GET /api/v1/admin/system/overview` y reintento global de trabajos fallidos (`POST /api/v1/admin/system/worker/retry-global`), protegido por `requireAuth` + `requireSuperAdmin`; ruta frontend con `RoleRoute roles={["SUPER_ADMIN"]}`.

## 6. Validación ejecutada en local (2026-12-31)

| Comprobación | Resultado |
| --- | --- |
| `prisma validate` | Esquema válido |
| `prisma migrate deploy` + `prisma generate` | Migraciones aplicadas en PostgreSQL local; cliente generado |
| `pnpm --filter @unyx-commerce/backend type-check` | OK |
| `pnpm --filter @unyx-commerce/frontend type-check` | OK |
| Backend `vitest run` | **20 archivos / 120 pruebas aprobadas** (incluye `envTemplates.test.ts`, `bootstrapAdmin.test.ts`, `storage.test.ts`, `observability.test.ts`, `storage.integration.test.ts`, `bookings.integration.test.ts`) |
| Frontend `vitest run` | **6 archivos / 24 pruebas aprobadas** |
| Pao storefront `vitest run` | **2 archivos / 12 pruebas aprobadas** |
| `pnpm lint` | OK (backend + frontend) |
| `pnpm build` | OK (4 tareas) |
| Pruebas nuevas relevantes | Política de contraseña y backspace/UTF-8; bootstrap idempotente con hash verificable y auditoría; reset invalida token previo (401 en `/api/auth/me`) y audita sin secretos; plantillas ENV y Compose sin `source`/pnpm en runtime; health/ready, panel superadmin y storage |

### Limitaciones de la validación

- **Docker no está instalado en la máquina local** y no hubo acceso autorizado al VPS: no se ejecutaron `docker compose config`, build, `up`, migraciones en contenedor, healthchecks Docker reales, persistencia, restauración ni pruebas de Traefik/staging. Queda documentado como bloqueo en `VALIDACION_DOCKER_REAL.md` y `VALIDACION_DOCKER_FASE9A.md`.
- La causa raíz del 401 tras bootstrap en el VPS no se reprodujo de forma concluyente; se mitigó con confirmación, captura segura y verificación bcrypt posterior, y se añadió `reset-admin-password` con invalidación de sesión.
- `validate-env.sh` falla intencionalmente con las plantillas mientras contengan `CHANGE_THIS`; primero debe ejecutarse `generate-env-secrets.sh` y completar valores.
- `docker-compose.yml` del VPS fue editado manualmente antes de estas correcciones; antes de actualizar debe revisarse `git status`/diff y conciliarse, ya que `update-git.sh` exige árbol limpio y no sobrescribe cambios locales.

## 7. Secuencia manual de actualización en `/docker/unyx-commerce`

> **Nota Fase 9B.1 (2027-01-01):** esta secuencia se conserva como antecedente manual. El procedimiento vigente es `cd /docker/unyx-commerce && git pull && bash deploy.sh`, que automatiza respaldo verificado, preservación, build, migraciones, healthchecks y recuperación segura; ver `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`.
>
> No ejecutar hasta tener acceso autorizado al VPS y respaldo verificado. No tocar Traefik, DNS ni volúmenes desde este procedimiento.

```bash
cd /docker/unyx-commerce

# 1) Inspección sin modificar nada
git status
git diff -- docker-compose.yml docker-compose.dev.yml .env.staging.example
git log --oneline -5
docker compose --env-file .env.staging ps
docker volume ls | grep unyx-commerce

# 2) Conservar cualquier edición local válida de docker-compose.yml (respaldo fuera del repo)
cp docker-compose.yml /root/unyx-commerce-docker-compose.local.$(date -u +%Y%m%dT%H%M%SZ).bak

# 3) Respaldo completo previo (BD + multimedia + privados)
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/backup-full.sh

# 4) Si hay cambios locales versionados, integrarlos/resolverlos antes del pull.
#    No hacer reset --hard ni borrar .env/volúmenes.
git fetch --prune origin
git pull --ff-only origin main

# 5) Validar entorno y reconstruir imágenes con tag nuevo
bash infrastructure/scripts/validate-env.sh .env.staging vps
docker compose --env-file .env.staging config >/dev/null
NEW_TAG="$(date -u +%Y%m%d%H%M%S)-$(git rev-parse --short HEAD)"
sed -i "s/^UNYX_COMMERCE_IMAGE_TAG=.*/UNYX_COMMERCE_IMAGE_TAG=${NEW_TAG}/" .env.staging
docker compose --env-file .env.staging build

# 6) Migración controlada solo si hay migraciones nuevas (hace respaldo previo)
CONFIRM_MIGRATION=APPLY PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/migrate.sh

# 7) Recrear servicios sin borrar volúmenes ni ejecutar seed/bootstrap
docker compose --env-file .env.staging up -d backend worker frontend

# 8) Verificar 4 contenedores healthy, endpoints internos y login
docker compose --env-file .env.staging ps
curl -fsS https://api.dev.commerce.unyxsolutions.com/api/health/ready
curl -fsS -o /dev/null -w '%{http_code}\n' https://dev.commerce.unyxsolutions.com/

# 9) Rollback de aplicación si falla (las migraciones NO se revierten solas)
# Fijar en .env.staging el tag anterior guardado y ejecutar:
# docker compose --env-file .env.staging up -d --no-build
```

Notas:

- `update-git.sh` automatiza los pasos 3–8 cuando el árbol está limpio; esta secuencia manual sirve cuando el `docker-compose.yml` local del VPS diverge del repositorio.
- El bootstrap no se re-ejecuta en actualizaciones. Si se perdió la contraseña, usar `reset-admin-password.js --confirm` con `-it` en sesión SSH interactiva.
- Después de la actualización, verificar en el panel `/sistema/diagnostico` que el worker aparezca healthy y que no existan alertas de almacenamiento o base de datos.

## 8. Pendientes / bloqueos

1. Ejecutar en host con Docker autorizado: `docker compose config`, build, `up`, migraciones, healthchecks, persistencia, restauración y prueba de Traefik con dominios reales.
2. Confirmar en el VPS que el worker ya no entra en crash-loop con `CORS_ORIGIN` y que el login del SUPER_ADMIN funciona tras `reset-admin-password`.
3. Probar E2E de los flujos A–F en staging cuando DNS/TLS y servicios estén disponibles; guardar evidencias en `docs/evidence/phase9a/`.
4. Integración real UNYX Storage/R2 y Datafast siguen pendientes de contrato/credenciales autorizadas (no se simula como validado).
