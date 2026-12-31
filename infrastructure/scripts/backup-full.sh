#!/usr/bin/env bash
# Respaldo completo de UNYX Commerce: PostgreSQL + multimedia + archivos digitales privados.
# Uso en VPS (Docker):
#   PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.production \
#     bash infrastructure/scripts/backup-full.sh
# Los respaldos se guardan fuera de los volúmenes de la aplicación, con permisos 700/600.
# Los secretos (.env*) NO se incluyen en el respaldo; gestiónalos en tu bóveda de secretos.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$SCRIPT_DIR/_env.sh"

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
BACKUP_ROOT="${BACKUP_ROOT:-$PROJECT_DIR/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
BACKUP_IMAGE="${BACKUP_IMAGE:-alpine:3.20}"

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: no existe $ENV_FILE" >&2
  exit 1
fi

load_env_file "$ENV_FILE" || { echo "ERROR: no fue posible leer $ENV_FILE de forma segura" >&2; exit 1; }

INSTANCE_NAME="${INSTANCE_NAME:-unyx-commerce}"
DB_CONTAINER="${DB_CONTAINER:-$INSTANCE_NAME-db}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-$INSTANCE_NAME-uploads-data}"
PRIVATE_VOLUME="${PRIVATE_VOLUME:-$INSTANCE_NAME-private-uploads-data}"

for value in POSTGRES_USER POSTGRES_DB; do
  actual="$(printenv "$value" 2>/dev/null || true)"
  if [ -z "$actual" ]; then
    echo "ERROR: falta $value en $ENV_FILE" >&2
    exit 1
  fi
done

if ! docker ps --format '{{.Names}}' | grep -qx "$DB_CONTAINER"; then
  echo "ERROR: el contenedor $DB_CONTAINER no está en ejecución" >&2
  exit 1
fi

docker exec "$DB_CONTAINER" pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null

TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
APP_VERSION="${APP_VERSION:-unknown}"
GIT_COMMIT="$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
BACKUP_DIR="$BACKUP_ROOT/full_$TIMESTAMP"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

echo "[1/5] Respaldo lógico de PostgreSQL (formato custom)..."
docker exec "$DB_CONTAINER" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-privileges \
  > "$BACKUP_DIR/postgres.dump"
if [ ! -s "$BACKUP_DIR/postgres.dump" ]; then
  echo "ERROR: el dump de PostgreSQL está vacío" >&2
  rm -rf "$BACKUP_DIR"
  exit 1
fi
chmod 600 "$BACKUP_DIR/postgres.dump"

echo "[2/5] Respaldo de multimedia (uploads_data)..."
docker run --rm --network none -v "$UPLOADS_VOLUME:/data:ro" -v "$BACKUP_DIR:/backup" "$BACKUP_IMAGE" \
  sh -c 'tar -czf /backup/uploads.tar.gz -C /data .'
chmod 600 "$BACKUP_DIR/uploads.tar.gz"

echo "[3/5] Respaldo de archivos digitales privados (private_uploads_data)..."
docker run --rm --network none -v "$PRIVATE_VOLUME:/data:ro" -v "$BACKUP_DIR:/backup" "$BACKUP_IMAGE" \
  sh -c 'tar -czf /backup/private_uploads.tar.gz -C /data .'
chmod 600 "$BACKUP_DIR/private_uploads.tar.gz"

echo "[4/5] Generando manifiesto de integridad SHA-256..."
(
  cd "$BACKUP_DIR"
  sha256sum postgres.dump uploads.tar.gz private_uploads.tar.gz > SHA256SUMS
  chmod 600 SHA256SUMS
  cat > manifest.txt <<EOF
backup_type=full
timestamp_utc=$TIMESTAMP
app_version=$APP_VERSION
git_commit=$GIT_COMMIT
database=$POSTGRES_DB
database_user=$POSTGRES_USER
postgres_dump_format=custom
migrations_table_included=true
restore_configuration=docker-compose.yml + .env.* (secretos gestionados fuera del respaldo)
includes_postgres=true
includes_uploads=true
includes_private_uploads=true
encryption=at_rest-host-dependent
note=No incluye archivos .env ni secretos. Restaurar con restore-backup.sh en entorno aislado.
EOF
  chmod 600 manifest.txt
)

echo "[5/5] Aplicando retención de $RETENTION_DAYS días..."
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name 'full_*' -mtime +"$RETENTION_DAYS" -exec rm -rf {} +

echo "Respaldo completo creado: $BACKUP_DIR"
echo "Verifica integridad con: bash infrastructure/scripts/verify-backup.sh \"$BACKUP_DIR\""
