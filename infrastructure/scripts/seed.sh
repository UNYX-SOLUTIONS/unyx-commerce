#!/usr/bin/env bash
# Seed manual de contenido (solo desarrollo/staging; nunca producción ni instalación automática).
# Usa Node/tsx directo (sin pnpm/Corepack) y lectura segura de entorno.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$SCRIPT_DIR/_env.sh"
PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.staging}"
cd "$PROJECT_DIR"
if [ ! -f "$ENV_FILE" ]; then echo "ERROR: $ENV_FILE not found." >&2; exit 1; fi
load_env_file "$ENV_FILE"
if [ "${APP_ENV:-}" = "production" ]; then
  echo "ERROR: el seed de contenido no está permitido en producción." >&2
  exit 1
fi
echo "========================================"
echo "UNYX Commerce Database Seed (manual, staging/desarrollo)"
echo "========================================"
read -r -p "Continue? [y/N]: " CONFIRM
if [ "$CONFIRM" != "y" ] && [ "$CONFIRM" != "Y" ]; then
  echo "Seed cancelled."
  exit 0
fi
docker compose --env-file "$ENV_FILE" run --rm --no-deps backend \
  sh -c "cd apps/backend && node node_modules/tsx/dist/cli.mjs prisma/seed.ts"
echo "Seed completed successfully."
