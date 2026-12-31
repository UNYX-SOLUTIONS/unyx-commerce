#!/usr/bin/env bash
# Wrapper de compatibilidad. Para instalación inicial usar install-vps.sh.
# Para actualizaciones usar update-git.sh (con respaldo, git pull --ff-only, build, migraciones y verificación).
# Uso:
#   PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
#     CONFIRM_UPDATE=APPLY bash infrastructure/scripts/deploy.sh

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.staging}"

if [ "${CONFIRM_UPDATE:-}" != "APPLY" ]; then
  echo "Uso seguro:"
  echo "  Instalación inicial: PROJECT_DIR=$PROJECT_DIR ENV_FILE=$ENV_FILE bash $SCRIPT_DIR/install-vps.sh"
  echo "  Actualización Git:   PROJECT_DIR=$PROJECT_DIR ENV_FILE=$ENV_FILE CONFIRM_UPDATE=APPLY bash $SCRIPT_DIR/update-git.sh"
  exit 1
fi
exec env PROJECT_DIR="$PROJECT_DIR" ENV_FILE="$ENV_FILE" CONFIRM_UPDATE=APPLY bash "$SCRIPT_DIR/update-git.sh"
