#!/usr/bin/env bash
# Restaura un respaldo completo en un entorno AISLADO (contenedor PostgreSQL temporal)
# sin tocar la base de datos principal de UNYX Commerce.
# Uso: bash infrastructure/scripts/restore-backup.sh /ruta/backup/full_... [--keep]
# Variables:
#   RESTORE_CONTAINER=unyx-commerce-restore-TIMESTAMP
#   RESTORE_DB=unyx_commerce_restore
#   RESTORE_USER=restore_user
#   RESTORE_PASSWORD=<temporal; se genera si no se define>
# El contenedor temporal NO publica puertos al host. Al finalizar se elimina salvo --keep.

set -euo pipefail

BACKUP_DIR="${1:-}"
KEEP=false
if [ "${2:-}" = "--keep" ]; then KEEP=true; fi
BACKUP_IMAGE="${BACKUP_IMAGE:-alpine:3.20}"
POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:16-alpine}"

if [ -z "$BACKUP_DIR" ] || [ ! -d "$BACKUP_DIR" ]; then
  echo "ERROR: indica un directorio de respaldo válido" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "[0/5] Verificando integridad antes de restaurar..."
bash "$SCRIPT_DIR/verify-backup.sh" "$BACKUP_DIR"

TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
RESTORE_CONTAINER="${RESTORE_CONTAINER:-unyx-commerce-restore-$TIMESTAMP}"
RESTORE_DB="${RESTORE_DB:-unyx_commerce_restore}"
RESTORE_USER="${RESTORE_USER:-restore_user}"
RESTORE_PASSWORD="${RESTORE_PASSWORD:-$(openssl rand -hex 24)}"
RESTORE_VOLUME="${RESTORE_VOLUME:-unyx_commerce_restore_$TIMESTAMP}"

cleanup() {
  if [ "$KEEP" = true ]; then
    echo "Contenedor temporal conservado: $RESTORE_CONTAINER (sin puertos publicados)"
    return
  fi
  docker rm -f "$RESTORE_CONTAINER" >/dev/null 2>&1 || true
  docker volume rm "$RESTORE_VOLUME" >/dev/null 2>&1 || true
  echo "Entorno temporal de restauración eliminado."
}
trap cleanup EXIT

echo "[1/5] Creando contenedor PostgreSQL temporal aislado (sin puertos host)..."
docker run -d --name "$RESTORE_CONTAINER" --network none \
  -e POSTGRES_DB="$RESTORE_DB" -e POSTGRES_USER="$RESTORE_USER" -e POSTGRES_PASSWORD="$RESTORE_PASSWORD" \
  -v "$RESTORE_VOLUME:/restore-media" \
  "$POSTGRES_IMAGE" >/dev/null

for _ in $(seq 1 60); do
  if docker exec "$RESTORE_CONTAINER" pg_isready -U "$RESTORE_USER" -d "$RESTORE_DB" >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$RESTORE_CONTAINER" pg_isready -U "$RESTORE_USER" -d "$RESTORE_DB" >/dev/null

echo "[2/5] Restaurando base de datos en el entorno aislado..."
docker exec -i "$RESTORE_CONTAINER" pg_restore -U "$RESTORE_USER" -d "$RESTORE_DB" --no-owner --no-privileges --exit-on-error < "$BACKUP_DIR/postgres.dump"

echo "[3/5] Restaurando multimedia y archivos privados en volumen temporal..."
docker run --rm --network none -v "$RESTORE_VOLUME:/restore-media" -v "$(cd "$BACKUP_DIR" && pwd):/backup:ro" "$BACKUP_IMAGE" \
  sh -c 'mkdir -p /restore-media/uploads /restore-media/private && tar -xzf /backup/uploads.tar.gz -C /restore-media/uploads && tar -xzf /backup/private_uploads.tar.gz -C /restore-media/private'

echo "[4/5] Comprobaciones de restauración..."
docker exec "$RESTORE_CONTAINER" psql -U "$RESTORE_USER" -d "$RESTORE_DB" -v ON_ERROR_STOP=1 -tAc \
  "SELECT 'migrations=' || count(*) FROM \"_prisma_migrations\" WHERE finished_at IS NOT NULL;"
docker exec "$RESTORE_CONTAINER" psql -U "$RESTORE_USER" -d "$RESTORE_DB" -v ON_ERROR_STOP=1 -tAc \
  "SELECT 'pages=' || count(*) FROM \"Page\"; SELECT 'products=' || count(*) FROM \"Product\"; SELECT 'orders=' || count(*) FROM \"Order\"; SELECT 'bookings=' || count(*) FROM \"Booking\";"
docker run --rm --network none -v "$RESTORE_VOLUME:/restore-media:ro" "$BACKUP_IMAGE" \
  sh -c 'echo "uploads_files=$(find /restore-media/uploads -type f | wc -l)"; echo "private_files=$(find /restore-media/private -type f | wc -l)"'

echo "[5/5] Restauración aislada completada sin modificar la base principal."
echo "Este entorno es temporal y no tiene acceso a red ni puertos publicados."
