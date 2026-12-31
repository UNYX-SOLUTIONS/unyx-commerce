#!/usr/bin/env bash
# Aplica migraciones de forma controlada con respaldo previo y verificación de estado.
# Usa Node directo dentro del contenedor (sin pnpm/Corepack/descargas en runtime).
# Uso: ENV_FILE=/docker/unyx-commerce/.env.staging CONFIRM_MIGRATION=APPLY \
#        bash infrastructure/scripts/migrate.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"

cd "$PROJECT_DIR"

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: $ENV_FILE not found." >&2
  exit 1
fi

if [ "${CONFIRM_MIGRATION:-}" != "APPLY" ]; then
  echo "ERROR: migración no confirmada. Ejecuta con CONFIRM_MIGRATION=APPLY tras revisar el respaldo." >&2
  exit 1
fi

bash "$SCRIPT_DIR/validate-env.sh" "$ENV_FILE" vps

echo "========================================"
echo "UNYX Commerce Prisma Migration"
echo "========================================"

echo "[1/4] Respaldo completo previo..."
ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash "$SCRIPT_DIR/backup-full.sh"

echo "[2/4] Estado actual de migraciones..."
docker compose --env-file "$ENV_FILE" run --rm --no-deps backend \
  node apps/backend/node_modules/prisma/build/index.js migrate status --schema apps/backend/prisma/schema.prisma

echo "[3/4] Aplicando migraciones pendientes..."
docker compose --env-file "$ENV_FILE" run --rm --no-deps backend \
  node apps/backend/node_modules/prisma/build/index.js migrate deploy --schema apps/backend/prisma/schema.prisma

echo "[4/4] Verificando estado posterior..."
docker compose --env-file "$ENV_FILE" run --rm --no-deps backend \
  node apps/backend/node_modules/prisma/build/index.js migrate status --schema apps/backend/prisma/schema.prisma

echo "Migraciones aplicadas correctamente."
