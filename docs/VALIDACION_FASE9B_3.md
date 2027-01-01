# Validación Fase 9B.3 — Consistencia de imagen y migraciones

**Fecha:** 2027-01-01  
**Entorno local:** Windows 11, Git Bash, mocks de Docker/git/curl/flock/PostgreSQL; sin daemon Docker real, sin PostgreSQL en `localhost:5434`, sin acceso al VPS. No se presentan pruebas simuladas como validación real de infraestructura.

## 1. Resultado

```bash
bash infrastructure/scripts/tests/deploy-scripts.test.sh
# Deploy script tests: 38 passed, 0 failed
```

- **26** pruebas previas de Fase 9B.1/9B.2: todas aprobadas tras adaptar el harness al nuevo inventario de migraciones (26/26).
- **12 nuevas** pruebas de regresión Fase 9B.3: todas aprobadas.
- `bash -n deploy.sh` y todos los scripts de `infrastructure/scripts/` (incluido `_migrations.sh`): OK.
- No se modificó código de aplicación backend/frontend ni esquema Prisma; las suites de aplicación de Fase 9B.2 no cambian (backend unitarias 123/123 no-DB en su última ejecución, frontend 30/30; no se re-ejecutaron en esta fase porque no hubo cambios de app).

## 2. Mapeo de las 12 pruebas obligatorias

| # | Requisito | Prueba implementada | Resultado |
|---|---|---|---|
| 1 | Imagen anterior 15 migraciones y nueva 16 | `test_image_15_to_16_uses_new_target_image` — imagen `dev-latest` con 15, DB 15, build nuevo con 16; verifica migración pendiente `20270101230000...`, `APPLIED=yes (16/16)`, `migrations_applied=yes` y que `migrate-status`/`migrate-deploy` usaron el tag nuevo, no `dev-latest` | PASS |
| 2 | Sobrescritura accidental del tag al cargar `.env.staging` | `test_migrate_explicit_image_tag_not_overwritten_by_env_file` — `.env` con `dev-latest` (15) y `UNYX_COMMERCE_IMAGE_TAG=rel-target123-fixed` (16); `load_env_file` ocurre dentro de `migrate.sh`; verifica imagen objetivo, `APPLIED=yes`, `TARGET_TAG=rel-target123-fixed` y que nunca usó `dev-latest` | PASS |
| 3 | Diferencia migraciones repositorio vs imagen | `test_repo_vs_image_migration_mismatch_aborts` — repo 16 vs imagen 15; aborta `IMAGE_MISMATCH`, lista `IMAGE_MISSING_NAMES`, sin stop/deploy, `RESULT=image_mismatch` | PASS |
| 3b | Imagen efectiva de Compose distinta a objetivo | `test_compose_effective_image_mismatch_aborts` — `config --images` devuelve `oldtag`; aborta antes de status/deploy con `no coincide con la imagen objetivo` | PASS |
| 4 | Commit registrado como desplegado con migraciones pendientes | `test_commit_registered_with_pending_migrations_reconciles` — commit `target123`/imagen 16 desplegada, DB 15; no hace no-op, imprime `PENDING_MIGRATIONS`, crea respaldo verificado, reconstruye imagen, aplica migración, finaliza `CONSISTENT` y conserva secretos/Compose anterior | PASS |
| 5 | Recuperación de despliegue incompleto | Pruebas existentes `test_build_failure_preserves_old_and_resumes`, `test_verify_failure_retry_generates_new_backup`, `test_interrupted_after_services_finalizes_without_rebuild` (ahora exige coherencia de migraciones), `test_interrupted_during_migrations_blocks_safely` + reconciliación #4 | PASS |
| 6 | Despliegue sin migraciones nuevas | `test_deploy_without_new_migrations` — repo/imagen/DB 16; `APPLIED=no`, `migration_state=CONSISTENT`, sin `migrate-deploy`, status sobre imagen objetivo | PASS |
| 7 | Migración fallida o parcialmente aplicada | `test_failed_migration_history_aborts` (fila fallida en `_prisma_migrations` → `MIGRATION_FAILED`, sin deploy/stop) y `test_migrate_deploy_failure_keeps_services_stopped` (existente) | PASS |
| 8 | PostgreSQL inaccesible | `test_postgres_unreachable_aborts` — falla la consulta de inventario; `APPLIED=no`, sin deploy/stop | PASS |
| 9 | Historial divergente | `test_divergent_history_checksum_aborts` — checksum distinto en BD; `SCHEMA_INCONSISTENT` + `DB_CHECKSUM_MISMATCH`, sin deploy; `test_migrate_drift_fails` (existente, Prisma drift) | PASS |
| 10 | Verificación posterior inconsistente | `test_partial_post_migration_is_not_success` — `migrate deploy` simula éxito y status posterior 0 pero la BD sigue con 15; el inventario post detecta `PENDING_MIGRATIONS`, falla con `verificación posterior inconsistente`, `APPLIED=unknown`, sin mensaje de éxito | PASS |
| 11 | Idempotencia real tras reconciliación | Segunda ejecución dentro de `test_commit_registered_with_pending_migrations_reconciles`: `No hay cambios pendientes`, sin segundo respaldo ni segundo `migrate-deploy`, `result=success_noop` | PASS |
| 12 | Conservación de datos y respaldo previo | En #4: `backup_count=1`, `recovery/env-file` presente, Compose anterior preservado, `POSTGRES_PASSWORD`/`JWT_SECRET`/`PAYMENT_ENCRYPTION_KEY` sin cambios, ausencia de `FORBIDDEN_MIGRATION_COMMAND`/reset/db push/seed | PASS |

### Pruebas adicionales de diagnóstico
- `test_status_and_check_migration_diagnostics`: `--status` y `--check` reportan commit objetivo/desplegado, imagen objetivo y efectiva, conteos 16/16/15, pendiente por nombre `20270101230000_phase9b2_storage_consistency_upload_limits`, estado `PENDING_MIGRATIONS`, sin build/up/tag/stop ni creación de `.deploy/`; solo lectura.
- `test_diagnostics_missing_target_image_reports_unverified`: imagen objetivo inexistente se reporta explícitamente (`disponible: no`, `NO VERIFICABLE`, `no se compila en modo diagnóstico`, `UNVERIFIED`), sin compilar ni respaldar.

## 3. Reproducción específica del falso positivo

El harness ahora simula el estado real:
- Imagen anterior (`dev-latest`) con inventario de 15 migraciones.
- Imagen nueva construida con el repositorio (16 migraciones).
- PostgreSQL con 15 filas exitosas en `_prisma_migrations` y checksums reales SHA-256 de los `migration.sql`.
- `.env.staging` conserva `UNYX_COMMERCE_IMAGE_TAG=dev-latest` hasta el final.

Sin la corrección, `migrate.sh` habría usado `dev-latest` (15) y terminado con “up to date” (`APPLIED=no`) mientras `deploy.sh` registraba éxito. La prueba `test_image_15_to_16_uses_new_target_image` falla si el tag se sobrescribe o si no se aplica la migración 16; actualmente pasa y exige `migrate-deploy tag=rel-target123-…`, nunca `tag=dev-latest`.

## 4. Limitaciones y pendientes

- **Docker real no disponible en esta máquina** (CLI sin daemon): las pruebas usan mocks fieles de `docker compose`, `docker run/exec/image/tag`, `psql` y `prisma migrate`; no sustituyen `docker compose config --images`, `docker run --entrypoint node`, `psql` ni `prisma migrate deploy` reales.
- **PostgreSQL local no disponible** (`localhost:5434`): la consulta real a `_prisma_migrations` y la migración no se ejecutaron contra una base real.
- **VPS no contactado:** la recuperación real del despliegue actual (`d3c867e` con 15 migraciones) se realizará por el administrador con `git pull && bash deploy.sh`.
- Al desplegar en el VPS, verificar en la salida: imagen objetivo = tag nuevo, `PENDING_MIGRATIONS` antes de migrar, `Migraciones: APPLIED=yes (16/16, estado CONSISTENT)`, `DEPLOY COMPLETADO`, `.deployed-version` con `migrations_applied=yes` y `migration_state=CONSISTENT`; luego `bash deploy.sh --status` debe mostrar `Estado de consistencia: CONSISTENT`, y una segunda ejecución de `bash deploy.sh` debe informar “No hay cambios pendientes”.
- Si el contenedor PostgreSQL tuviera un `psql` no disponible o credenciales que impidan la consulta local, el script se detendrá en `UNVERIFIED` (comportamiento seguro) y mostrará el diagnóstico.
