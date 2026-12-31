#!/usr/bin/env bash
# Verifica integridad de un respaldo completo de UNYX Commerce.
# Uso: bash infrastructure/scripts/verify-backup.sh /ruta/al/backup/full_YYYYMMDDTHHMMSSZ

set -euo pipefail

BACKUP_DIR="${1:-}"
BACKUP_IMAGE="${BACKUP_IMAGE:-alpine:3.20}"
POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:16-alpine}"

if [ -z "$BACKUP_DIR" ] || [ ! -d "$BACKUP_DIR" ]; then
  echo "ERROR: indica un directorio de respaldo válido" >&2
  exit 1
fi

for required in postgres.dump uploads.tar.gz private_uploads.tar.gz SHA256SUMS manifest.txt; do
  if [ ! -s "$BACKUP_DIR/$required" ]; then
    echo "ERROR: falta o está vacío $required" >&2
    exit 1
  fi
done

echo "[1/4] Verificando checksums SHA-256..."
(
  cd "$BACKUP_DIR"
  sha256sum -c SHA256SUMS
)

echo "[2/4] Verificando que el dump PostgreSQL pueda leerse (pg_restore --list)..."
docker run --rm --network none -v "$(cd "$BACKUP_DIR" && pwd):/backup:ro" "$POSTGRES_IMAGE" \
  pg_restore --list /backup/postgres.dump >/dev/null

echo "[3/4] Verificando archivos tar de multimedia y archivos privados..."
docker run --rm --network none -v "$(cd "$BACKUP_DIR" && pwd):/backup:ro" "$BACKUP_IMAGE" \
  sh -c 'tar -tzf /backup/uploads.tar.gz >/dev/null && tar -tzf /backup/private_uploads.tar.gz >/dev/null'

echo "[4/4] Manifiesto:"
cat "$BACKUP_DIR/manifest.txt"
echo "OK: respaldo íntegro: $BACKUP_DIR"
