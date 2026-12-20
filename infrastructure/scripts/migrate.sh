#!/usr/bin/env bash
# Aplica migraciones pendientes de UNYX Commerce (base independiente).

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="$PROJECT_DIR/.env.production"

cd "$PROJECT_DIR"

if [ ! -f "$ENV_FILE" ]; then
    echo "ERROR: $ENV_FILE not found."
    exit 1
fi

echo "========================================"
echo "UNYX Commerce Prisma Migration"
echo "========================================"

./infrastructure/scripts/backup-db.sh

docker compose --env-file "$ENV_FILE" run --rm backend \
    pnpm --filter @unyx-commerce/backend prisma:deploy

docker compose --env-file "$ENV_FILE" run --rm backend \
    pnpm --filter @unyx-commerce/backend exec prisma migrate status --schema prisma/schema.prisma

echo ""
echo "Migration completed."
