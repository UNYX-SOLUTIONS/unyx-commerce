#!/usr/bin/env bash
# Seed idempotente de UNYX Commerce: superadministrador, cliente demo Pao Barzallo.
# No importa datos reales de UNYX Workspace.

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="$PROJECT_DIR/.env.production"

cd "$PROJECT_DIR"

if [ ! -f "$ENV_FILE" ]; then
    echo "ERROR: $ENV_FILE not found."
    exit 1
fi

echo "========================================"
echo "UNYX Commerce Database Seed"
echo "========================================"

read -r -p "Continue? [y/N]: " CONFIRM
if [ "$CONFIRM" != "y" ] && [ "$CONFIRM" != "Y" ]; then
    echo "Seed cancelled."
    exit 0
fi

./infrastructure/scripts/backup-db.sh

docker compose --env-file "$ENV_FILE" run --rm backend \
    pnpm --filter @unyx-commerce/backend prisma:seed

echo "Seed completed successfully."
