#!/usr/bin/env bash
# Despliegue controlado de UNYX Commerce en el VPS.
# Uso: PROJECT_DIR=/docker/unyx-commerce bash infrastructure/scripts/deploy.sh

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="$PROJECT_DIR/.env.production"

cd "$PROJECT_DIR"

if [ ! -f "$ENV_FILE" ]; then
    echo "ERROR: $ENV_FILE not found."
    exit 1
fi

set -a
source "$ENV_FILE"
set +a

echo "========================================"
echo "UNYX Commerce Deployment"
echo "========================================"

echo ""
echo "[1/7] Creating full backup (database + media + private files)..."

ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash ./infrastructure/scripts/backup-full.sh

echo ""
echo "[2/7] Pulling latest code..."

git pull --ff-only origin main

echo ""
echo "[3/7] Validating Docker Compose..."

docker compose --env-file "$ENV_FILE" config > /dev/null

echo "Docker Compose configuration is valid."

echo ""
echo "[4/7] Building application images..."

docker compose --env-file "$ENV_FILE" build

echo ""
echo "[5/7] Starting database service..."

docker compose --env-file "$ENV_FILE" up -d postgres

echo ""
echo "Waiting for PostgreSQL..."

until docker exec unyx-commerce-db \
    pg_isready \
    -U "$POSTGRES_USER" \
    -d "$POSTGRES_DB" \
    > /dev/null 2>&1
do
    echo "PostgreSQL is not ready yet..."
    sleep 2
done

echo "PostgreSQL is ready."

echo ""
echo "[6/7] Applying Prisma migrations (controlled)..."

CONFIRM_MIGRATION=APPLY ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash ./infrastructure/scripts/migrate.sh

echo ""
echo "[7/7] Starting application..."

docker compose --env-file "$ENV_FILE" up -d backend worker frontend

sleep 5

docker compose --env-file "$ENV_FILE" ps

echo ""
echo "Checking API..."

if curl -fsS "http://127.0.0.1:${COMMERCE_HTTP_PORT:-8090}/api/health" > /dev/null; then
    echo "API: OK"
else
    echo "WARNING: API health check failed."
    echo "Check logs with: docker logs unyx-commerce-backend"
fi

echo ""
echo "========================================"
echo "Deployment completed"
echo "========================================"
