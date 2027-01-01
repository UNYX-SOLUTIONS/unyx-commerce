# Fase 9B.1 — Automatización definitiva del despliegue

**Fecha:** 2027-01-01  
**Referencias:** documento maestro v0.18, `docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md`, `docs/INSTALACION_Y_ACTUALIZACIONES.md`, `docs/BACKUP_Y_RECUPERACION.md`.  
**Alcance:** actualización habitual de UNYX Commerce en `/docker/unyx-commerce` (staging/desarrollo) mediante un único punto de entrada. No se conectó al VPS, no se modificó Traefik/DNS/UNYX Storage ni volúmenes, y no se ejecutó Docker real (daemon no disponible en la máquina local; ver §8).

## 1. Procedimiento operativo habitual

```bash
cd /docker/unyx-commerce
git pull
bash deploy.sh
```

`deploy.sh` en la raíz del repositorio es el único punto de entrada. **No ejecuta `git pull`**: el operador actualiza primero el código y el script despliega el commit presente en el repositorio. No solicita confirmaciones interactivas en staging/desarrollo.

Comandos auxiliares:

```bash
bash deploy.sh --check    # validaciones de solo lectura; no modifica servicios ni genera respaldos
bash deploy.sh --status   # versión registrada, contenedores, healthchecks y último respaldo
bash deploy.sh --help     # ayuda y variables configurables
```

Opciones:

- `--env-file RUTA` o `--environment NOMBRE` / `--env NOMBRE`: selecciona explícitamente otro entorno. Por defecto usa `.env.staging` en el directorio del proyecto.
- `--confirm-production` (o `ALLOW_PRODUCTION_DEPLOY=APPLY`): autorización explícita obligatoria cuando `APP_ENV=production`. Sin ella el despliegue se detiene antes de tocar servicios.

## 2. Flujo ejecutado por `deploy.sh`

```text
UNYX COMMERCE — DEPLOY
========================================
Entorno: STAGING
Versión anterior: <commit/tag anterior>
Nueva versión: <commit actual>

[01/10] Validaciones previas      OK
[02/10] Respaldo completo         OK
[03/10] Verificación de respaldo  OK
[04/10] Preservación de imágenes  OK
[05/10] Build backend             OK
[06/10] Build frontend            OK
[07/10] Migraciones Prisma        OK
[08/10] Actualización servicios   OK
[09/10] Healthchecks              OK
[10/10] Verificación externa      OK

DEPLOY COMPLETADO
========================================
```

| Etapa | Responsabilidad | Reutiliza |
|---|---|---|
| 01 | Variables obligatorias sin mostrar secretos, `docker compose config`, daemon Docker, espacio, memoria, red Traefik, volúmenes reales (`unyx-commerce-postgres-data`, `unyx-commerce-uploads-data`, `unyx-commerce-private-uploads-data`), contenedores existentes y PostgreSQL healthy; bloqueo `flock`; commit objetivo y versión desplegada previa | `validate-env.sh`, `_env.sh` |
| 02 | Respaldo PostgreSQL, multimedia y archivos privados; configuración de recuperación (`docker-compose.yml`, archivo de entorno y volúmenes) con permisos `700/600`; escritura atómica del respaldo; reutilización de respaldo reciente verificado del mismo commit para evitar duplicados | `backup-full.sh` |
| 03 | SHA-256, catálogo `pg_restore --list`, archivos `tar` y confirmación de que los volúmenes respaldados coinciden con los volúmenes persistentes reales configurados | `verify-backup.sh` |
| 04 | Detección de imágenes en uso, etiquetas de recuperación `rollback-*` y preservación del `docker-compose.yml` del commit anterior | Docker + Git |
| 05 | Build secuencial de backend con etiqueta única `rel-<commit>-<timestamp>`; servicios actuales siguen activos | `docker compose build backend` |
| 06 | Build secuencial de frontend | `docker compose build frontend` |
| 07 | Estado Prisma, detención temporal de backend/worker solo si hay migraciones pendientes, `prisma migrate deploy`, verificación posterior; sin seed, bootstrap, `migrate reset` ni `db push` | `migrate.sh` |
| 08 | Recreación únicamente de backend, worker y frontend (`up -d --no-deps`); worker reutiliza la imagen del backend; PostgreSQL, volúmenes, redes y Traefik se conservan | Docker Compose |
| 09 | 4 contenedores healthy con timeout configurable; API `/api/health` y `/api/health/ready`; heartbeat del worker | Healthchecks |
| 10 | HTTPS de frontend y API; solo después se registra `.deployed-version` y `UNYX_COMMERCE_IMAGE_TAG` en el `.env` | `curl` |

Variables configurables destacadas: `HEALTH_TIMEOUT_SECONDS` (120), `DB_HEALTH_TIMEOUT_SECONDS` (60), `EXTERNAL_CHECK_RETRIES` (3), `BACKUP_REUSE_MINUTES` (15), `MIN_FREE_DISK_MB` (2048), `MIN_FREE_MEM_MB` (512), `ALLOW_PRODUCTION_DEPLOY=APPLY`, `PROJECT_DIR`, `ENV_FILE`.

## 3. Migraciones Prisma

`prisma migrate status` devuelve código 1 cuando existen migraciones pendientes; con `set -e` eso detenía el script antes de `migrate deploy`. `migrate.sh` ahora captura salida y código sin abortar y clasifica:

- **0 / sin pendientes:** no detiene servicios ni aplica nada.
- **Pendientes reconocidos** (`not yet been applied`): detiene backend/worker, ejecuta `prisma migrate deploy` y verifica el estado posterior.
- **Error de conexión** (`P1001`, `P1002`, `P1017`, `Connection refused`, timeout, etc.): falla sin tocar el esquema.
- **Divergencia o migración fallida** (`drift`, `P3009`, `P3018`, historial inconsistente): falla y exige revisión manual.
- **Cualquier otro error:** falla sin aplicar migraciones.

El resultado se escribe en `.deploy/migration-result.env` (`APPLIED=yes|no|unknown`) para que `deploy.sh` sepa si un rollback automático es seguro. Nunca se ejecutan seed, bootstrap, `migrate reset` ni `db push`.

## 4. Recuperación ante fallos

| Etapa del fallo | Comportamiento |
|---|---|
| Preflight (01) | No modifica servicios ni datos; no crea estado de despliegue. |
| Respaldo o verificación (02–03) | Detiene el despliegue; los servicios anteriores siguen intactos; el respaldo incompleto se elimina. |
| Preservación/build (04–06) | Mantiene la versión anterior funcionando. El estado `.deploy/in-progress.env` permite reintentar y reanudar reutilizando el respaldo y la etiqueta. |
| Migraciones (07) | Detiene el proceso, conserva evidencias (`.deploy/failures/...`), deja backend/worker detenidos si estaban activos y no revierte migraciones. Un reintento posterior se bloquea para revisión. |
| Arranque/healthchecks/HTTPS (08–10) | Si **no** se aplicaron migraciones nuevas, restaura automáticamente la versión anterior con el Compose preservado y las imágenes `rollback-*`; si se aplicaron migraciones o su estado es indeterminado, **no** hace rollback automático y muestra instrucciones concretas. |

Nunca se restauran bases de datos ni se revierten migraciones automáticamente. Si se requiere restauración, se hace con respaldo verificado en un entorno aislado (`restore-backup.sh` / procedimiento autorizado).

## 5. Idempotencia y estado

- Estado local en `.deploy/` (ignorado por Git, permisos `700`): `deploy.lock`, `in-progress.env`, `last-deploy.env`, `releases/prev-*` con Compose anterior y `failures/` con evidencias.
- Si el commit objetivo ya está desplegado, los 4 contenedores están healthy y las verificaciones internas/externas pasan: informa **“No hay cambios pendientes”** y termina sin respaldar, construir ni recrear.
- Si hay un despliegue incompleto en etapa temprana (respaldo, verificación, preservación, build), detecta el estado y continúa de forma segura reutilizando respaldo y etiqueta.
- Si se interrumpió después de actualizar servicios y la versión objetivo ya está arriba y healthy, completa el registro de versión sin reconstruir ni recrear.
- Si se interrumpió durante migraciones o el arranque quedó fallido con migraciones aplicadas, se bloquea y muestra instrucciones de recuperación.
- `flock` impide dos despliegues simultáneos.

## 6. Logs y auditoría del despliegue

- `logs/deploys/deploy_<UTC>_<commit>.log` (permisos `600`) y `logs/deploys/history.log` (ignorados por Git).
- Cada log registra duración, commit objetivo y anterior, etiquetas de imagen, respaldo asociado y resultado (`success`, `success_noop`, `success_resume`, `failed`).
- No se imprimen valores de secretos ni el contenido de `.env`; el respaldo guarda `recovery/env-file` con permisos `600` dentro de un directorio `700`.

## 7. Restricciones respetadas

`deploy.sh` solo actúa sobre `unyx-commerce-*` (backend, worker, frontend; PostgreSQL conservado), no modifica Traefik global ni DNS, no toca UNYX Storage productivo, no elimina volúmenes, no ejecuta `docker prune` global, no sobrescribe secretos, no reinstala ni recrea el SUPER_ADMIN y no ejecuta `git pull`.

## 8. Validación

`bash infrastructure/scripts/tests/deploy-scripts.test.sh` (o `node infrastructure/scripts/tests/run-deploy-tests.mjs` en Windows) ejecuta pruebas automatizadas con Docker/Git/curl/flock simulados (26 escenarios): ayuda, `--check` sin modificar servicios, `--status`, entorno explícito, despliegue completo con migraciones pendientes, despliegue repetido sin cambios, respaldo inválido por dump, tar y catálogo, reintento con respaldo nuevo tras fallo de verificación, fallo de build con reanudación, respaldo duplicado reutilizado, contenedor unhealthy con y sin migraciones (rollback seguro vs bloqueo), fallo HTTPS externo, autorización de producción, bloqueo `flock`, interrupción tardía finalizada sin rebuild, interrupción en migraciones bloqueada, detección de versión previa desde el último respaldo y restauración del Compose preservado.

Resultado local: **26/26 pruebas aprobadas** y `bash -n` correcto en `deploy.sh` y todos los scripts de `infrastructure/scripts/`.

**Limitación Docker real:** esta máquina tiene CLI de Docker (`docker 29.5.3`, Compose v5.1.4) pero el daemon no está disponible (`docker info` falla: `failed to connect to the docker API ... dockerDesktopLinuxEngine`). Por ello no se ejecutaron build/up reales, migraciones contra PostgreSQL contenedorizado ni verificación Traefik/HTTPS real; esas pruebas quedan para el VPS o un host con daemon Docker activo. Tampoco se conectó al VPS, tal como exige la fase.
