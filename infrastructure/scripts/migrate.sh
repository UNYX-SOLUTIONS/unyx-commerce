#!/usr/bin/env bash
# Aplica migraciones de forma controlada con respaldo previo y verificación de estado.
# Uso: ENV_FILE=/docker/unyx-commerce/.env.production CONFIRM_MIGRATION=APPLY \
#        bash infrastructure/scripts/migrate.sh

set -euo pipefail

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

echo "========================================"
echo "UNYX Commerce Prisma Migration"
echo "========================================"

echo "[1/4] Respaldo completo previo..."
ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash ./infrastructure/scripts/backup-full.sh

echo "[2/4] Estado actual de migraciones..."
docker compose --env-file "$ENV_FILE" run --rm backend \
  pnpm --filter @unyx-commerce/backend exec prisma migrate status --schema prisma/schema.prisma

echo "[3/4] Aplicando migraciones pendientes..."
docker compose --env-file "$ENV_FILE" run --rm backend \
  pnpm --filter @unyx-commerce/backend prisma:deploy

echo "[4/4] Verificando estado posterior..."
docker compose --env-file "$ENV_FILE" run --rm backend \
  pnpm --filter @unyx-commerce/backend exec prisma migrate status --schema prisma/schema.prisma

echo "Migraciones aplicadas correctamente."

