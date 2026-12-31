#!/usr/bin/env bash
# Actualización controlada de UNYX Commerce mediante Git (sin sobrescribir cambios locales).
# Uso:
#   CONFIRM_UPDATE=APPLY PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
#     bash infrastructure/scripts/update-git.sh
# No elimina volúmenes ni ejecuta prune global. No revierte migraciones automáticamente.

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.staging}"
BRANCH="${BRANCH:-}"

if [ "${CONFIRM_UPDATE:-}" != "APPLY" ]; then
  echo "ERROR: actualización no confirmada. Ejecuta con CONFIRM_UPDATE=APPLY tras revisar el checklist y el respaldo." >&2
  exit 1
fi
if [ ! -f "$ENV_FILE" ]; then echo "ERROR: no existe $ENV_FILE" >&2; exit 1; fi

cd "$PROJECT_DIR"
if [ ! -d .git ]; then echo "ERROR: $PROJECT_DIR no es un repositorio Git" >&2; exit 1; fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "ERROR: hay cambios locales en archivos versionados; no se sobrescriben. Revisa 'git status' antes de actualizar." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

INSTANCE="${INSTANCE_NAME:-unyx-commerce}"
OLD_COMMIT="$(git rev-parse --short HEAD)"
OLD_TAG="${UNYX_COMMERCE_IMAGE_TAG:-}"
CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
TARGET_BRANCH="${BRANCH:-$CURRENT_BRANCH}"

compose() { docker compose --env-file "$ENV_FILE" "$@"; }

echo "[1/8] Respaldo completo previo (BD + multimedia + privados)..."
ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash ./infrastructure/scripts/backup-full.sh

echo "[2/8] Verificando rama y actualizando con git fetch/pull --ff-only..."
git fetch --prune origin
git checkout "$TARGET_BRANCH"
git pull --ff-only origin "$TARGET_BRANCH"
NEW_COMMIT="$(git rev-parse --short HEAD)"
echo "Commit anterior: $OLD_COMMIT · nuevo: $NEW_COMMIT"

echo "[3/8] Asignando etiqueta de imagen al nuevo release..."
NEW_TAG="$(date -u +%Y%m%d%H%M%S)-${NEW_COMMIT}"
if grep -q '^UNYX_COMMERCE_IMAGE_TAG=' "$ENV_FILE"; then
  sed -i.bak "s/^UNYX_COMMERCE_IMAGE_TAG=.*/UNYX_COMMERCE_IMAGE_TAG=${NEW_TAG}/" "$ENV_FILE"
  rm -f "${ENV_FILE}.bak"
else
  echo "UNYX_COMMERCE_IMAGE_TAG=${NEW_TAG}" >> "$ENV_FILE"
fi
chmod 600 "$ENV_FILE"
UNYX_COMMERCE_IMAGE_TAG="$NEW_TAG"

echo "[4/8] Validando Compose y construyendo imágenes (${NEW_TAG})..."
compose config >/dev/null
compose build

echo "[5/8] Asegurando PostgreSQL y aplicando migraciones controladas..."
compose up -d postgres
for i in $(seq 1 60); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${INSTANCE}-db" 2>/dev/null || echo starting)"
  if [ "$status" = "healthy" ]; then break; fi
  if [ "$i" -eq 60 ]; then echo "ERROR: PostgreSQL no está healthy" >&2; exit 1; fi
  sleep 2
done
CONFIRM_MIGRATION=APPLY ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash ./infrastructure/scripts/migrate.sh

echo "[6/8] Actualizando contenedores (sin volúmenes down -v)..."
compose up -d backend worker frontend

echo "[7/8] Verificando salud..."
for i in $(seq 1 60); do
  healthy=0
  for service in "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$service" 2>/dev/null || echo starting)"
    if [ "$status" = "healthy" ]; then healthy=$((healthy+1)); fi
  done
  if [ "$healthy" -eq 3 ]; then break; fi
  if [ "$i" -eq 60 ]; then echo "ERROR: servicios no healthy tras actualización" >&2; compose ps; exit 1; fi
  sleep 2
done

echo "[8/8] Registrando versión desplegada..."
{
  echo "deployed_at_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "commit=$NEW_COMMIT"
  echo "previous_commit=$OLD_COMMIT"
  echo "branch=$TARGET_BRANCH"
  echo "image_tag=$NEW_TAG"
  echo "previous_image_tag=$OLD_TAG"
  echo "app_env=${APP_ENV:-unknown}"
  echo "instance=$INSTANCE"
} > .deployed-version
chmod 600 .deployed-version
compose ps
echo "Actualización completada. Rollback de aplicación: fijar UNYX_COMMERCE_IMAGE_TAG=${OLD_TAG} en $ENV_FILE y ejecutar 'docker compose --env-file $ENV_FILE up -d --no-build'. Las migraciones NO se revierten automáticamente; ver docs/INSTALACION_Y_ACTUALIZACIONES.md."
