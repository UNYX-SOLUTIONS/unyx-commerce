#!/usr/bin/env bash
# Compatibilidad: delega en backup-full.sh (PostgreSQL + multimedia + privados + manifiesto).
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
exec env PROJECT_DIR="$PROJECT_DIR" ENV_FILE="$ENV_FILE" bash "$SCRIPT_DIR/backup-full.sh"
