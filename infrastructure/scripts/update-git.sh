#!/usr/bin/env bash
# Actualización controlada de UNYX Commerce mediante Git. No ejecuta bootstrap ni seed,
# no sobrescribe cambios locales versionados, no elimina volúmenes ni revierte migraciones.
# Uso: CONFIRM_UPDATE=APPLY PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
#        bash infrastructure/scripts/update-git.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.staging}"
BRANCH="${BRANCH:-}"
. "$SCRIPT_DIR/_env.sh"

fail_stage() {
  local message="$1" recovery="$2"
  echo "" >&2
  echo "ERROR: $message" >&2
  echo "RECUPERACIÓN: $recovery" >&2
  exit 1
}

if [ "${CONFIRM_UPDATE:-}" != "APPLY" ]; then
  echo "ERROR: actualización no confirmada. Ejecuta con CONFIRM_UPDATE=APPLY tras revisar el checklist y el respaldo." >&2
  exit 1
fi
if [ ! -f "$ENV_FILE" ]; then echo "ERROR: no existe $ENV_FILE" >&2; exit 1; fi
cd "$PROJECT_DIR" || fail_stage "no existe PROJECT_DIR=$PROJECT_DIR" "Verifica PROJECT_DIR."
if [ ! -d .git ]; then echo "ERROR: $PROJECT_DIR no es un repositorio Git" >&2; exit 1; fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "ERROR: hay cambios locales en archivos versionados; no se sobrescriben. Revisa 'git status' y conserva/integra los cambios locales antes de actualizar." >&2
  exit 1
fi

bash "$SCRIPT_DIR/validate-env.sh" "$ENV_FILE" vps || fail_stage "configuración inválida en $ENV_FILE" "Corrige los errores mostrados; no se modificó el código ni contenedores."
load_env_file "$ENV_FILE" || fail_stage "no fue posible leer $ENV_FILE" "Revisa comillas/sintaxis del archivo."

INSTANCE="${INSTANCE_NAME:-unyx-commerce}"
OLD_COMMIT="$(git rev-parse --short HEAD)"
OLD_TAG="${UNYX_COMMERCE_IMAGE_TAG:-}"
CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
TARGET_BRANCH="${BRANCH:-$CURRENT_BRANCH}"
compose() { docker compose --env-file "$ENV_FILE" "$@"; }

echo "[1/9] Respaldo completo previo (BD + multimedia + privados + manifiesto/checksums)..."
ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash "$SCRIPT_DIR/backup-full.sh" \
  || fail_stage "respaldo previo falló" "No continúes la actualización hasta resolver el respaldo."

echo "[2/9] Verificando rama y actualizando con git fetch/pull --ff-only (árbol limpio)..."
git fetch --prune origin || fail_stage "git fetch falló" "Revisa conectividad/credenciales Git; no se modificó el código."
git checkout "$TARGET_BRANCH" || fail_stage "no fue posible cambiar a rama $TARGET_BRANCH" "Revisa 'git status' y ramas locales."
git pull --ff-only origin "$TARGET_BRANCH" || fail_stage "git pull --ff-only falló (posible divergencia)" "No hagas merge/reset destructivo; resuelve manualmente conservando cambios locales y vuelve a intentar."
NEW_COMMIT="$(git rev-parse --short HEAD)"
echo "Commit anterior: $OLD_COMMIT · nuevo: $NEW_COMMIT"

echo "[3/9] Asignando nueva etiqueta de imagen para rollback..."
NEW_TAG="$(date -u +%Y%m%d%H%M%S)-${NEW_COMMIT}"
if grep -q '^UNYX_COMMERCE_IMAGE_TAG=' "$ENV_FILE"; then
  sed -i.bak "s/^UNYX_COMMERCE_IMAGE_TAG=.*/UNYX_COMMERCE_IMAGE_TAG=${NEW_TAG}/" "$ENV_FILE"
  rm -f "${ENV_FILE}.bak"
else
  printf '\nUNYX_COMMERCE_IMAGE_TAG=%s\n' "$NEW_TAG" >> "$ENV_FILE"
fi
chmod 600 "$ENV_FILE"
export UNYX_COMMERCE_IMAGE_TAG="$NEW_TAG"

echo "[4/9] Validando Compose y construyendo imágenes (${NEW_TAG})..."
compose config >/dev/null || fail_stage "Compose inválido tras actualización" "Revisa docker-compose.yml/env; puedes volver al commit anterior."
compose build || fail_stage "build de imágenes falló" "Corrige el build; puedes volver al commit anterior con rollback documentado."

echo "[5/9] Asegurando PostgreSQL y aplicando migraciones controladas..."
compose up -d postgres
for i in $(seq 1 60); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${INSTANCE}-db" 2>/dev/null || echo starting)"
  if [ "$status" = "healthy" ]; then break; fi
  if [ "$i" -eq 60 ]; then fail_stage "PostgreSQL no está healthy" "Revisa logs de ${INSTANCE}-db; no borres el volumen."; fi
  sleep 2
done
CONFIRM_MIGRATION=APPLY ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash "$SCRIPT_DIR/migrate.sh" \
  || fail_stage "migraciones fallaron" "No uses migrate reset. Revisa logs; si el esquema es incompatible restaura el respaldo en entorno aislado según docs/INSTALACION_Y_ACTUALIZACIONES.md."

echo "[6/9] Actualizando contenedores (sin down -v, sin tocar bootstrap/seed)..."
compose up -d backend worker frontend || fail_stage "no fue posible actualizar contenedores" "Revisa logs; rollback de imagen disponible con tag ${OLD_TAG}."

echo "[7/9] Verificando salud de los 4 contenedores y worker..."
for i in $(seq 1 60); do
  healthy=0
  for service in "${INSTANCE}-db" "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$service" 2>/dev/null || echo starting)"
    if [ "$status" = "healthy" ]; then healthy=$((healthy+1)); fi
  done
  if [ "$healthy" -eq 4 ]; then break; fi
  if [ "$i" -eq 60 ]; then compose ps; fail_stage "servicios no healthy tras actualización" "Rollback de aplicación: fijar UNYX_COMMERCE_IMAGE_TAG=${OLD_TAG} en $ENV_FILE y 'docker compose --env-file $ENV_FILE up -d --no-build'. Revisar logs."; fi
  sleep 2
done
compose exec -T backend node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>{const b=await r.text(); if(!r.ok){console.error(b);process.exit(1)} console.log(b)}).catch(e=>{console.error(e);process.exit(1)})" \
  || fail_stage "healthcheck interno falló" "Rollback de aplicación disponible con tag ${OLD_TAG}."
compose exec -T worker node apps/backend/dist/worker/healthcheck.js \
  || fail_stage "worker heartbeat healthcheck falló" "Revisa logs del worker; rollback de aplicación disponible con tag ${OLD_TAG}."

echo "[8/9] Registrando versión desplegada..."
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

echo "[9/9] Verificación externa (DNS/TLS pueden requerir revisión manual; no bloquea healthchecks internos)..."
if curl -fsS --max-time 10 "https://${API_DOMAIN}/api/health/ready" >/dev/null 2>&1; then echo "OK: https://${API_DOMAIN}/api/health/ready"; else echo "ADVERTENCIA EXTERNA: no se pudo verificar https://${API_DOMAIN}/api/health/ready"; fi
if curl -fsS --max-time 10 "https://${ADMIN_DOMAIN}/" >/dev/null 2>&1; then echo "OK: https://${ADMIN_DOMAIN}/"; else echo "ADVERTENCIA EXTERNA: no se pudo verificar https://${ADMIN_DOMAIN}/"; fi

echo "Actualización completada. No se ejecutó bootstrap ni seed. Rollback de aplicación: fijar UNYX_COMMERCE_IMAGE_TAG=${OLD_TAG} en $ENV_FILE y ejecutar 'docker compose --env-file $ENV_FILE up -d --no-build'. Las migraciones NO se revierten automáticamente."
