#!/usr/bin/env bash
# Respaldo completo de UNYX Commerce: PostgreSQL + multimedia + archivos digitales privados
# + configuración de recuperación (Compose y archivo de entorno con permisos restrictivos).
# Uso en VPS (Docker):
#   PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
#     bash infrastructure/scripts/backup-full.sh
# Los respaldos se guardan fuera de los volúmenes de la aplicación con permisos 700/600.
# No imprime secretos por stdout; recovery/env-file queda protegido con 600 dentro de backup 700.

set -euo pipefail
umask 077
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$SCRIPT_DIR/_env.sh"

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
BACKUP_ROOT="${BACKUP_ROOT:-$PROJECT_DIR/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
BACKUP_IMAGE="${BACKUP_IMAGE:-alpine:3.20}"
BACKUP_PATH_FILE="${BACKUP_PATH_FILE:-}"
BACKUP_COMPLETE=false

cleanup_incomplete_backup() {
  local rc=$?
  if [ "$rc" -ne 0 ] && [ "$BACKUP_COMPLETE" != "true" ] && [ -n "${BACKUP_DIR:-}" ] && [ -d "$BACKUP_DIR" ]; then
    rm -rf "$BACKUP_DIR"
  fi
}

fail() { echo "ERROR: $*" >&2; exit 1; }

if [ ! -f "$ENV_FILE" ]; then
  fail "no existe $ENV_FILE"
fi
load_env_file "$ENV_FILE" || fail "no fue posible leer $ENV_FILE de forma segura"

INSTANCE_NAME="${INSTANCE_NAME:-unyx-commerce}"
DB_CONTAINER="${DB_CONTAINER:-$INSTANCE_NAME-db}"
BACKEND_CONTAINER="${BACKEND_CONTAINER:-$INSTANCE_NAME-backend}"
POSTGRES_VOLUME="${POSTGRES_VOLUME:-$INSTANCE_NAME-postgres-data}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-$INSTANCE_NAME-uploads-data}"
PRIVATE_VOLUME="${PRIVATE_VOLUME:-$INSTANCE_NAME-private-uploads-data}"

for value in POSTGRES_USER POSTGRES_DB; do
  actual="$(printenv "$value" 2>/dev/null || true)"
  [ -n "$actual" ] || fail "falta $value en $ENV_FILE"
done

command -v docker >/dev/null 2>&1 || fail "docker no está disponible"
docker ps --format '{{.Names}}' | grep -qx "$DB_CONTAINER" || fail "el contenedor $DB_CONTAINER no está en ejecución"
docker volume inspect "$POSTGRES_VOLUME" >/dev/null 2>&1 || fail "no existe el volumen PostgreSQL real $POSTGRES_VOLUME"
docker volume inspect "$UPLOADS_VOLUME" >/dev/null 2>&1 || fail "no existe el volumen de multimedia real $UPLOADS_VOLUME"
docker volume inspect "$PRIVATE_VOLUME" >/dev/null 2>&1 || fail "no existe el volumen privado real $PRIVATE_VOLUME"

# Confirmar que los contenedores en ejecución usan exactamente los volúmenes reales configurados.
db_mount="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$DB_CONTAINER" 2>/dev/null || true)"
if [ -n "$db_mount" ] && [ "$db_mount" != "$POSTGRES_VOLUME" ]; then
  fail "el contenedor $DB_CONTAINER usa el volumen $db_mount en lugar de $POSTGRES_VOLUME"
fi
if docker ps --format '{{.Names}}' | grep -qx "$BACKEND_CONTAINER"; then
  backend_uploads_mount="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data/uploads"}}{{.Name}}{{end}}{{end}}' "$BACKEND_CONTAINER" 2>/dev/null || true)"
  backend_private_mount="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data/private"}}{{.Name}}{{end}}{{end}}' "$BACKEND_CONTAINER" 2>/dev/null || true)"
  if [ -n "$backend_uploads_mount" ] && [ "$backend_uploads_mount" != "$UPLOADS_VOLUME" ]; then
    fail "el backend usa el volumen $backend_uploads_mount en lugar de $UPLOADS_VOLUME"
  fi
  if [ -n "$backend_private_mount" ] && [ "$backend_private_mount" != "$PRIVATE_VOLUME" ]; then
    fail "el backend usa el volumen $backend_private_mount en lugar de $PRIVATE_VOLUME"
  fi
fi

docker exec "$DB_CONTAINER" pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null \
  || fail "PostgreSQL no está listo (pg_isready)"

TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
APP_VERSION="${APP_VERSION:-unknown}"
GIT_COMMIT="$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
FINAL_BACKUP_DIR="$BACKUP_ROOT/full_$TIMESTAMP"
BACKUP_DIR="$BACKUP_ROOT/.full_$TIMESTAMP.inprogress"
[ -e "$FINAL_BACKUP_DIR" ] && fail "ya existe un respaldo con el mismo timestamp: $FINAL_BACKUP_DIR"
trap cleanup_incomplete_backup EXIT
mkdir -p "$BACKUP_ROOT" "$BACKUP_DIR"
chmod 700 "$BACKUP_ROOT" "$BACKUP_DIR"

echo "[1/6] Respaldo lógico de PostgreSQL (formato custom)..."
docker exec "$DB_CONTAINER" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-privileges \
  > "$BACKUP_DIR/postgres.dump" || fail "pg_dump falló; respaldo incompleto"
if [ ! -s "$BACKUP_DIR/postgres.dump" ]; then
  rm -rf "$BACKUP_DIR"
  fail "el dump de PostgreSQL está vacío"
fi
chmod 600 "$BACKUP_DIR/postgres.dump"

echo "[2/6] Respaldo de multimedia (volumen real $UPLOADS_VOLUME)..."
docker run --rm --network none -v "$UPLOADS_VOLUME:/data:ro" -v "$BACKUP_DIR:/backup" "$BACKUP_IMAGE" \
  sh -c 'tar -czf /backup/uploads.tar.gz -C /data .' || fail "respaldo de multimedia falló"
[ -s "$BACKUP_DIR/uploads.tar.gz" ] || fail "archivo de multimedia vacío"
chmod 600 "$BACKUP_DIR/uploads.tar.gz"

echo "[3/6] Respaldo de archivos digitales privados (volumen real $PRIVATE_VOLUME)..."
docker run --rm --network none -v "$PRIVATE_VOLUME:/data:ro" -v "$BACKUP_DIR:/backup" "$BACKUP_IMAGE" \
  sh -c 'tar -czf /backup/private_uploads.tar.gz -C /data .' || fail "respaldo de archivos privados falló"
[ -s "$BACKUP_DIR/private_uploads.tar.gz" ] || fail "archivo privado vacío"
chmod 600 "$BACKUP_DIR/private_uploads.tar.gz"

echo "[4/6] Preservando configuración de recuperación (permisos restrictivos)..."
RECOVERY_DIR="$BACKUP_DIR/recovery"
mkdir -p "$RECOVERY_DIR"
chmod 700 "$RECOVERY_DIR"
if [ -f "$PROJECT_DIR/docker-compose.yml" ]; then
  cp "$PROJECT_DIR/docker-compose.yml" "$RECOVERY_DIR/docker-compose.yml"
  chmod 600 "$RECOVERY_DIR/docker-compose.yml"
fi
cp "$ENV_FILE" "$RECOVERY_DIR/env-file"
chmod 600 "$RECOVERY_DIR/env-file"
printf '%s\n' "$POSTGRES_VOLUME" "$UPLOADS_VOLUME" "$PRIVATE_VOLUME" > "$RECOVERY_DIR/volumes.txt"
chmod 600 "$RECOVERY_DIR/volumes.txt"

echo "[5/6] Generando manifiesto e integridad SHA-256..."
(
  cd "$BACKUP_DIR"
  sha256sum postgres.dump uploads.tar.gz private_uploads.tar.gz recovery/env-file recovery/volumes.txt > SHA256SUMS
  if [ -f recovery/docker-compose.yml ]; then
    sha256sum recovery/docker-compose.yml >> SHA256SUMS
  fi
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
includes_postgres=true
includes_uploads=true
includes_private_uploads=true
includes_recovery_config=true
postgres_volume=$POSTGRES_VOLUME
uploads_volume=$UPLOADS_VOLUME
private_uploads_volume=$PRIVATE_VOLUME
env_file_name=$(basename "$ENV_FILE")
env_file_mode=600
backup_dir_mode=700
encryption=at_rest-host-dependent
note=Incluye recovery/env-file con secretos protegido 600 dentro de backup 700; no imprimir ni exponer en logs. Restaurar con restore-backup.sh en entorno aislado.
EOF
  chmod 600 manifest.txt
)

echo "[6/6] Finalizando respaldo y aplicando retención de $RETENTION_DAYS días..."
mv "$BACKUP_DIR" "$FINAL_BACKUP_DIR"
BACKUP_DIR="$FINAL_BACKUP_DIR"
BACKUP_COMPLETE=true
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name 'full_*' -mtime +"$RETENTION_DAYS" -exec rm -rf {} +

if [ -n "$BACKUP_PATH_FILE" ]; then
  mkdir -p "$(dirname "$BACKUP_PATH_FILE")"
  printf '%s\n' "$BACKUP_DIR" > "$BACKUP_PATH_FILE"
  chmod 600 "$BACKUP_PATH_FILE"
fi

echo "Respaldo completo creado: $BACKUP_DIR"
echo "Verifica integridad con: bash infrastructure/scripts/verify-backup.sh \"$BACKUP_DIR\""
