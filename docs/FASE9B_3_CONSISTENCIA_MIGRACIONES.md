# Fase 9B.3 — Corrección de consistencia de imágenes y migraciones durante el despliegue

**Fecha:** 2027-01-01  
**Commit de referencia desplegado en staging:** `d3c867e` (Fase 9B.2).  
**Alcance:** corregir el falso positivo del despliegue que registró éxito sin aplicar la migración `20270101230000_phase9b2_storage_consistency_upload_limits`, haciendo determinista la imagen usada para migrar y obligatoria la validación de consistencia repositorio↔imagen↔PostgreSQL.  
**Restricciones:** sin conexión ni cambios en el VPS, sin infraestructura remota, sin seed/reset/`db push`, sin modificar datos ni historial de migraciones manualmente, sin tocar clientes/sitios/credenciales/archivos/volúmenes.

## 1. Causa raíz exacta (reproducida)

El flujo de `deploy.sh` era:

1. Etapas 05/06: `export UNYX_COMMERCE_IMAGE_TAG="$TARGET_TAG"` y `compose build backend/frontend` (imagen nueva con **16** migraciones).
2. Etapa 07: `deploy.sh` exportaba `UNYX_COMMERCE_IMAGE_TAG="$TARGET_TAG"` y ejecutaba `migrate.sh` como subproceso.
3. `migrate.sh` ejecutaba `load_env_file "$ENV_FILE"` (`infrastructure/scripts/_env.sh`), que hace `export "$key=$value"` para cada línea del `.env.staging`. Como `.env.staging` todavía contenía el tag **anterior** (el tag nuevo recién se escribe en `finalize_success`), la línea `UNYX_COMMERCE_IMAGE_TAG=dev-latest` **sobrescribía** la variable exportada por `deploy.sh`.
4. `docker compose run --rm --no-deps backend ...` resolvía entonces la imagen del `.env` recargado (imagen anterior con **15** migraciones). Esa imagen antigua no conocía la migración 16, por lo que `prisma migrate status` devolvía “up to date” y `migrate.sh` informaba `APPLIED=no` / `up_to_date`.
5. `deploy.sh` continuaba: `compose up -d` sí usaba la imagen nueva (el export seguía en `deploy.sh`, que no había recargado el `.env`), los 4 contenedores quedaban healthy (imagen con 16) y `finalize_success` escribía el tag nuevo y `.deployed-version` con `migrations_applied=no`. Resultado: código/imagen nuevo, PostgreSQL con 15 migraciones, despliegue reportado como exitoso e idempotencia futura que hacía no-op por commit+healthy sin verificar migraciones.

**Conclusión:** la causa raíz es la precedencia de `load_env_file` dentro de `migrate.sh` (`export` del archivo de entorno sobre la variable exportada por `deploy.sh`) combinada con la ausencia de (a) validación de la imagen efectiva de Compose, (b) validación de las tres fuentes de migraciones y (c) verificación de esquema en la idempotencia/no-op.

## 2. Solución implementada

### 2.1 Biblioteca común `infrastructure/scripts/_migrations.sh`

Utilidades de solo lectura compartidas por `deploy.sh` y `migrate.sh`:

- `migration_repo_inventory <dir>`: lista `nombre|sha256(migration.sql)` de las migraciones del repositorio objetivo.
- `migration_image_inventory <image_ref>`: ejecuta `docker run --rm --entrypoint node <image_ref> -e ...` para calcular desde la propia imagen los `nombre|sha256` de `/workspace/apps/backend/prisma/migrations` (sin depender de Compose ni del `.env`).
- `migration_db_inventory <container>`: consulta `_prisma_migrations` dentro del contenedor PostgreSQL (`psql` con variables del propio contenedor; la contraseña no viaja en argumentos ni se imprime) devolviendo `name|checksum|finished_at|rolled_back_at|applied_steps_count`; comprueba antes `to_regclass('public._prisma_migrations')` para tratar una BD nueva sin tabla como cero aplicadas.
- `migration_evaluate`: compara nombres y checksums exactos entre A (repositorio), B (imagen) y C (`_prisma_migrations`) y emite:
  - `STATE`: `CONSISTENT`, `PENDING_MIGRATIONS`, `IMAGE_MISMATCH`, `MIGRATION_FAILED`, `SCHEMA_INCONSISTENT`, `UNVERIFIED`.
  - `REPO_COUNT`, `IMAGE_COUNT`, `APPLIED_COUNT`, `PENDING_COUNT/NAMES`, `IMAGE_MISSING_NAMES`, `IMAGE_EXTRA_NAMES`, `IMAGE_CHECKSUM_MISMATCH`, `DB_UNKNOWN_NAMES`, `DB_CHECKSUM_MISMATCH`, `DB_DUPLICATE_NAMES`, `FAILED_NAMES`, `ROLLED_BACK_NAMES`, `ORDER_ISSUES`.
  - Detecta migraciones fallidas (`finished_at`NULL sin `rolled_back_at`), revertidas, duplicadas, checksum divergente, nombres desconocidos en BD, aplicación no-prefijo y diferencias repo↔imagen. No compara solo conteos.
- `migration_validate_target_image <instance> <tag> <env_file>`: exige tag no vacío, `docker image inspect <instance>-backend:<tag>` exitoso, resuelve la imagen efectiva de backend con `UNYX_COMMERCE_IMAGE_TAG=<tag> docker compose --env-file ... config --images backend` (fallback parseando `config`) y **aborta si no coincide exactamente** con la imagen objetivo.
- `migration_print_summary`: resumen legible.

### 2.2 `migrate.sh` — selección determinista y validación obligatoria

- Captura `REQUESTED_IMAGE_TAG` desde `MIGRATION_IMAGE_TAG` o `UNYX_COMMERCE_IMAGE_TAG` **antes** de `load_env_file`; tras recargar el `.env` restaura explícitamente ambas variables y calcula `IMAGE_TAG`/`IMAGE_REF`. El tag ya no puede ser sobrescrito por el archivo de entorno.
- `compose()` dentro de `migrate.sh` ejecuta siempre `UNYX_COMMERCE_IMAGE_TAG="$IMAGE_TAG" docker compose ...`, por lo que `prisma migrate status`, `prisma migrate deploy`, verificación posterior y restauración standalone usan la imagen objetivo.
- Antes de cualquier migración:
  1. Valida imagen objetivo existente y coincidencia con imagen efectiva de Compose.
  2. Calcula inventarios A (repo) y B (imagen objetivo), y C (`_prisma_migrations`).
  3. Evalúa: aborta si `IMAGE_MISMATCH`, `MIGRATION_FAILED`, `SCHEMA_INCONSISTENT` o `UNVERIFIED`; solo continúa si `PENDING_MIGRATIONS` o `CONSISTENT`.
  4. Ejecuta `prisma migrate status` sobre la imagen objetivo y cruza su código con el inventario: si el inventario dice pendiente y status dice actualizado (o viceversa), aborta por inconsistencia; errores de conexión/divergencia se reportan y abortan.
- Si hay pendientes: detiene backend/worker (solo entonces), ejecuta `prisma migrate deploy` sobre la imagen objetivo y registra el job.
- Después de migrar:
  1. `prisma migrate status` sobre la imagen objetivo debe devolver 0.
  2. Relee `_prisma_migrations` y vuelve a evaluar A/B/C; exige `CONSISTENT`, 0 pendientes, 0 fallidas y checksums coincidentes.
  3. Solo entonces escribe `APPLIED=yes`/`RESULT=applied`/`STATE=CONSISTENT`. Una verificación posterior inconsistente escribe `APPLIED=unknown`/`RESULT=post_verification_inconsistent` y termina con error (el despliegue no se registra como exitoso).
- `migration-result.env` amplía: `PENDING_BEFORE`, `APPLIED`, `RESULT`, `STATE`, `TARGET_TAG`, `EXPECTED_COUNT`, `IMAGE_COUNT`, `APPLIED_COUNT`, `PENDING_AFTER`, `PENDING_NAMES`.
- **Compatibilidad standalone:** `ENV_FILE=... CONFIRM_MIGRATION=APPLY bash infrastructure/scripts/migrate.sh` usa el tag del `.env`; si se define `MIGRATION_IMAGE_TAG` o `UNYX_COMMERCE_IMAGE_TAG` en el entorno, ese tag explícito prevalece y no es sobrescrito por el archivo. Mantiene respaldo previo salvo `SKIP_BACKUP`, restauración de servicios si no se usa `KEEP_SERVICES_STOPPED`, y nunca ejecuta seed/reset/db push.

### 2.3 `deploy.sh` — imagen explícita, idempotencia real y diagnóstico

- `stage_migrations` pasa explícitamente `MIGRATION_IMAGE_TAG="$TARGET_TAG"` y `UNYX_COMMERCE_IMAGE_TAG="$TARGET_TAG"`; tras el éxito exige `STATE=CONSISTENT` en `migration-result.env` y registra en `.deployed-version`: `migration_state`, `migrations_expected`, `migrations_applied_count`.
- **Idempotencia corregida:** el no-op ya no basta con commit registrado + contenedores healthy. Si el commit coincide, evalúa A/B/C (usando la imagen desplegada/objetivo) y:
  - `CONSISTENT` + salud + healthchecks → no-op.
  - `PENDING_MIGRATIONS` / `IMAGE_MISMATCH` / imagen objetivo ausente con BD accesible → **no** no-op: ejecuta el flujo completo con respaldo verificado, reconstrucción de imagen objetivo y reconciliación segura; al aplicar la migración registra `migrations_applied=yes` y `migration_state=CONSISTENT`.
  - `MIGRATION_FAILED` / `SCHEMA_INCONSISTENT` / DB no verificable → se detiene sin modificar servicios con instrucciones (no resetea ni toca el historial).
  - La reanudación tardía (`LATE_FINALIZE_RESUME`) también exige `CONSISTENT` antes de finalizar.
- `--check` y `--status` añaden sección de diagnóstico de solo lectura:
  - Commit objetivo y desplegado.
  - Imagen objetivo (disponible sí/no; si el commit aún no tiene imagen, muestra `pendiente-de-build` y `NO VERIFICABLE` **sin compilarla**).
  - Imagen efectiva de Compose para backend e imagen en ejecución.
  - Migraciones esperadas en repositorio, presentes en imagen objetivo, aplicadas en PostgreSQL y pendientes por nombre.
  - Estado de consistencia (`CONSISTENT`, `PENDING_MIGRATIONS`, `IMAGE_MISMATCH`, `MIGRATION_FAILED`, `SCHEMA_INCONSISTENT`, `UNVERIFIED`) y detalles por inconsistencia.
  - `--check` mantiene el modo solo lectura (sin backups, builds, up, stop, tag ni escritura de `.deploy/`).
- Se preservan las etapas previas: respaldo atómico verificado, preservación de imágenes/Compose, bloqueo `flock`, recuperación por etapas, logs sin secretos y rollback seguro solo sin migraciones nuevas.

## 3. Recuperación del despliegue actual del VPS (sin SQL manual)

Escenario real: commit `d3c867e` registrado como desplegado, contenedores healthy, imagen desplegada con 16 migraciones, PostgreSQL con 15, migración `20270101230000_phase9b2_storage_consistency_upload_limits` pendiente.

Tras desplegar este código (nuevo commit) el procedimiento es el único habitual:

```bash
cd /docker/unyx-commerce
git pull && bash deploy.sh
```

Comportamiento:
1. El commit nuevo es distinto al registrado → flujo normal: preflight, respaldo completo y verificado, preservación de imagen/Compose anterior, build de nueva imagen backend (16 migraciones) y frontend.
2. `migrate.sh` recibe explícitamente el tag nuevo; valida que la imagen efectiva de Compose sea esa; inventaría A=16, B=16, C=15 → `PENDING_MIGRATIONS`; confirma con `prisma migrate status`; detiene backend/worker; aplica la migración pendiente; verifica status + tres fuentes → `CONSISTENT`; registra `APPLIED=yes`.
3. Servicios arrancan con la imagen nueva y esquema 16; 4 contenedores healthy, API/worker/HTTPS OK; se registra `.deployed-version` con `migrations_applied=yes`, `migration_state=CONSISTENT`, `migrations_applied_count=16`.
4. Un segundo `bash deploy.sh` detecta A=B=C=16, commit desplegado y healthy → **No hay cambios pendientes** sin respaldo/build/migración.

También funciona si el commit ya está registrado y solo faltan migraciones (caso de idempotencia): el script no hace no-op, crea respaldo verificado y reconcilia. No requiere SQL manual, flags extraordinarios, seed, `db push` ni reset.

## 4. Archivos modificados / nuevos

- **Nuevo:** `infrastructure/scripts/_migrations.sh`.
- **Modificados:** `deploy.sh`, `infrastructure/scripts/migrate.sh`, `infrastructure/scripts/tests/deploy-scripts.test.sh`.
- **Documentación:** `docs/FASE9B_3_CONSISTENCIA_MIGRACIONES.md`, `docs/VALIDACION_FASE9B_3.md`, README, `docs/BACKLOG.md`, `docs/UNYX_Commerce_Documento_Maestro_v0.20.md`, `docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md`, `docs/INSTALACION_Y_ACTUALIZACIONES.md`, `docs/DESPLIEGUE_STAGING.md`, `docs/DESPLIEGUE_DOCKER_VPS.md`.
- Sin cambios de esquema Prisma, sin migraciones nuevas, sin cambios de datos ni de configuración de contenedores.

## 5. Riesgos y compatibilidad

- `migrate.sh` ahora exige que la imagen objetivo exista y que Compose la resuelva; en ejecución standalone hay que haber construido la imagen o pasar el tag correcto. Documentado en la ayuda/comentarios del script.
- La lectura de `_prisma_migrations` usa `psql` dentro del contenedor PostgreSQL (disponible en la imagen oficial `postgres:16-alpine`). Si el contenedor no estuviera disponible o la BD no aceptara la consulta, el despliegue se detiene (`UNVERIFIED`) en lugar de asumir éxito.
- `--check`/`--status` ejecutan inventario remoto `docker run --rm --entrypoint node` (solo lectura, sin red ni cambios) y `psql SELECT`; no compilan ni modifican servicios.
- Si el archivo `.env.staging` contiene el tag antiguo, se conserva la compatibilidad: el tag explícito de `deploy.sh` prevalece durante migraciones y `finalize_success` continúa actualizando el archivo al tag nuevo al finalizar.
- Los checksums se comparan con SHA-256 de `migration.sql` (formato compatible con `_prisma_migrations.checksum` de Prisma). No se compara solo el número de directorios.

## 6. Pruebas y limitaciones

Ver `docs/VALIDACION_FASE9B_3.md`: **38/38** pruebas de despliegue/migración aprobadas, incluidas **12 nuevas** de regresión que reproducen el falso positivo 15→16, la sobrescritura del tag por `.env`, diferencias repo/imagen, commit desplegado con pendientes, recuperación, no-op sin migraciones, fallo parcial, PostgreSQL inaccesible, historial divergente, diagnóstico `--status`/`--check` y conservación de respaldo/datos. No hay daemon Docker local ni acceso al VPS; la validación real de infraestructura queda pendiente tras `git pull && bash deploy.sh`.
