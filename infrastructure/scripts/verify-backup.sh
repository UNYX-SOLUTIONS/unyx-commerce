#!/usr/bin/env bash
# Verifica integridad de un respaldo completo de UNYX Commerce.
# Uso: bash infrastructure/scripts/verify-backup.sh /ruta/al/backup/full_YYYYMMDDTHHMMSSZ
# Verifica SHA-256, catálogo PostgreSQL (pg_restore --list), archivos tar y configuración de recuperación.

set -euo pipefail
umask 077

BACKUP_DIR="${1:-}"
BACKUP_IMAGE="${BACKUP_IMAGE:-alpine:3.20}"
POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:16-alpine}"

fail() { echo "ERROR: $*" >&2; exit 1; }

if [ -z "$BACKUP_DIR" ] || [ ! -d "$BACKUP_DIR" ]; then
  echo "ERROR: indica un directorio de respaldo válido" >&2
  exit 1
fi

for required in postgres.dump uploads.tar.gz private_uploads.tar.gz SHA256SUMS manifest.txt; do
  [ -s "$BACKUP_DIR/$required" ] || fail "falta o está vacío $required"
done

if grep -q '^includes_recovery_config=true$' "$BACKUP_DIR/manifest.txt"; then
  for config in recovery/env-file recovery/volumes.txt; do
    [ -s "$BACKUP_DIR/$config" ] || fail "falta configuración de recuperación: $config"
  done
fi

echo "[1/5] Verificando checksums SHA-256..."
(
  cd "$BACKUP_DIR"
  sha256sum -c SHA256SUMS
) || fail "checksum SHA-256 inválido"

echo "[2/5] Verificando que el dump PostgreSQL pueda leerse (pg_restore --list)..."
docker run --rm --network none -v "$(cd "$BACKUP_DIR" && pwd):/backup:ro" "$POSTGRES_IMAGE" \
  pg_restore --list /backup/postgres.dump >/dev/null || fail "catálogo PostgreSQL inválido (pg_restore --list)"

echo "[3/5] Verificando archivos tar de multimedia y archivos privados..."
docker run --rm --network none -v "$(cd "$BACKUP_DIR" && pwd):/backup:ro" "$BACKUP_IMAGE" \
  sh -c 'tar -tzf /backup/uploads.tar.gz >/dev/null && tar -tzf /backup/private_uploads.tar.gz >/dev/null' \
  || fail "archivos comprimidos inválidos"

echo "[4/5] Verificando manifiesto y volúmenes respaldados..."
if [ -s "$BACKUP_DIR/recovery/volumes.txt" ]; then
  volume_count="$(grep -c . "$BACKUP_DIR/recovery/volumes.txt" || true)"
  [ "$volume_count" -ge 3 ] || fail "manifiesto de volúmenes incompleto"
fi
if ! grep -q '^backup_type=full$' "$BACKUP_DIR/manifest.txt"; then
  fail "manifiesto inválido (backup_type)"
fi

echo "[5/5] Manifiesto:"
sed -E 's/^(database_user|env_file_name)=.*/\1=<redacted>/' "$BACKUP_DIR/manifest.txt"
echo "OK: respaldo íntegro: $BACKUP_DIR"
