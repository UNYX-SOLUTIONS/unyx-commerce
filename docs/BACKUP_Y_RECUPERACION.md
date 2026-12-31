# Respaldos y recuperación — UNYX Commerce

## 1. Alcance

Se preparan scripts para:

- Respaldo lógico de PostgreSQL (`pg_dump -Fc`).
- Respaldo de multimedia (`uploads_data`) y archivos digitales privados (`private_uploads_data`).
- Manifiesto y verificación de integridad SHA-256.
- Restauración en un entorno **aislado** (contenedor PostgreSQL temporal sin red ni puertos publicados) sin tocar la base principal.
- Migraciones controladas con confirmación explícita y respaldo previo.

## 2. Scripts

| Script | Uso |
|---|---|
| `infrastructure/scripts/backup-full.sh` | `PROJECT_DIR=/docker/unyx-commerce ENV_FILE=... bash infrastructure/scripts/backup-full.sh` — crea `backups/full_YYYYMMDDTHHMMSSZ/` con `postgres.dump`, `uploads.tar.gz`, `private_uploads.tar.gz`, `SHA256SUMS`, `manifest.txt`; aplica retención (`BACKUP_RETENTION_DAYS`, por defecto 30). Los `.env`/secretos no se incluyen. |
| `infrastructure/scripts/verify-backup.sh <dir>` | Verifica checksums, `pg_restore --list`, listado de archivos tar y manifiesto. |
| `infrastructure/scripts/restore-backup.sh <dir> [--keep]` | Verifica el respaldo, crea un contenedor PostgreSQL temporal `--network none` sin puertos, restaura dump y archivos en volumen temporal, ejecuta consultas de comprobación y elimina el entorno temporal (salvo `--keep`). No se conecta a la base principal. |
| `infrastructure/scripts/migrate.sh` | Exige `CONFIRM_MIGRATION=APPLY`, ejecuta respaldo completo previo, muestra estado Prisma, aplica `prisma migrate deploy` y vuelve a verificar estado. |
| `infrastructure/scripts/backup-restore-local.mjs` | Prueba local multiplataforma (sin Docker) con Prisma: respalda tablas públicas + media/privados, verifica checksums, crea base temporal, aplica migraciones, restaura datos, compara conteos, elimina base temporal y confirma que la base principal no cambió. |

## 3. Buenas prácticas operativas

1. Ejecutar respaldo antes de cada despliegue/migración (`deploy.sh` y `migrate.sh` lo hacen).
2. Copiar `backups/` fuera del VPS (almacenamiento cifrado/otra región) y restringir permisos (`700` directorios, `600` archivos).
3. Probar restauraciones periódicamente en entorno aislado; no confiar solo en que el archivo existe.
4. Los respaldos no incluyen `.env` ni credenciales: gestionar secretos en bóveda separada.
5. Aplicar migraciones solo con `CONFIRM_MIGRATION=APPLY` y revisar `prisma migrate status`.
6. Para restauración productiva real se requiere procedimiento autorizado; el script aislado sirve como verificación y ensayo, no sobrescribe producción.

## 4. Prueba de restauración ejecutada (local, aislada)

- Comando: `node infrastructure/scripts/backup-restore-local.mjs`.
- Resultado en `docs/evidence/phase8_1-restore-test.json`:
  - 63 tablas públicas respaldadas y restauradas en base temporal `unyx_restore_test_*`.
  - Migraciones Prisma aplicadas sobre la base temporal.
  - Conteos por tabla coinciden; `mismatches: []`.
  - Base temporal eliminada al finalizar.
  - Base principal sin cambios (`mainDatabaseUnchanged: true`).
  - Archivos multimedia/privados empaquetados y validados con SHA-256 y listado tar.
- Esta prueba usó respaldo lógico con el cliente Prisma ya instalado, sin agregar dependencias. **Los scripts `backup-full.sh`/`verify-backup.sh`/`restore-backup.sh` basados en `pg_dump`/`pg_restore`/Docker no pudieron ejecutarse en esta máquina por ausencia de Docker; deben validarse en el VPS o host con Docker antes de producción.**

## 5. Restauración de referencia en host con Docker

```bash
# Respaldo
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.production \
  bash infrastructure/scripts/backup-full.sh

# Verificación
bash infrastructure/scripts/verify-backup.sh /docker/unyx-commerce/backups/full_YYYYMMDDTHHMMSSZ

# Ensayo de restauración aislada (no toca la base principal)
bash infrastructure/scripts/restore-backup.sh /docker/unyx-commerce/backups/full_YYYYMMDDTHHMMSSZ
```

Para recuperación real ante desastre: crear una base/instancia nueva, restaurar allí el dump y archivos verificados, validar integridad y conmutar la aplicación tras aprobación; no ejecutar `restore-backup.sh` sobre la base productiva en caliente.
