#!/usr/bin/env bash
# =============================================================================
# UNYX Commerce — punto único de despliegue/actualización
# Uso habitual en el VPS:
#   cd /docker/unyx-commerce && git pull && bash deploy.sh
# Comandos:
#   bash deploy.sh                 Actualiza la versión actualmente presente en el repo (no hace git pull)
#   bash deploy.sh --check         Validaciones previas solo lectura (no modifica servicios)
#   bash deploy.sh --status        Muestra versión desplegada, contenedores, healthchecks y último respaldo
#   bash deploy.sh --help          Ayuda
# Opciones:
#   --env-file RUTA                Archivo de entorno explícito (por defecto .env.staging)
#   --environment NOMBRE, --env NOMBRE  Usa .env.NOMBRE en el proyecto
#   --confirm-production           Autorización explícita para APP_ENV=production
#                                  (o ALLOW_PRODUCTION_DEPLOY=APPLY)
# No ejecuta git pull, seed, bootstrap, migrate reset ni db push.
# No toca otros proyectos, Traefik global, DNS, UNYX Storage ni volúmenes.
# =============================================================================

set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS_DIR="$ROOT_DIR/infrastructure/scripts"
# shellcheck source=/dev/null
. "$SCRIPTS_DIR/_env.sh"

MODE="deploy"
ENV_FILE_ARG=""
ENV_NAME_ARG=""
CONFIRM_PRODUCTION=false
PROJECT_DIR="${PROJECT_DIR:-$ROOT_DIR}"
BACKUP_ROOT_DEFAULT_SET=false

usage() {
  cat <<'EOF'
UNYX COMMERCE — DEPLOY / UPDATE

Uso:
  cd /docker/unyx-commerce
  git pull
  bash deploy.sh

Comandos:
  bash deploy.sh                     Despliega/actualiza la versión del repositorio (sin git pull)
  bash deploy.sh --check             Validaciones previas sin modificar servicios
  bash deploy.sh --status            Estado desplegado, contenedores, healthchecks y último respaldo
  bash deploy.sh --help              Esta ayuda

Opciones:
  --env-file RUTA                    Archivo de entorno explícito
  --environment NOMBRE | --env NOMBRE  Selecciona .env.NOMBRE (por defecto .env.staging)
  --confirm-production               Autoriza despliegue con APP_ENV=production
                                     (alternativa: ALLOW_PRODUCTION_DEPLOY=APPLY)

Comportamiento:
  - No ejecuta git pull (lo hace el operador antes).
  - Respalda PostgreSQL, multimedia, privados y configuración de recuperación.
  - Preserva imágenes y Compose anteriores para rollback.
  - Construye backend y frontend secuencialmente; el worker reutiliza la imagen backend.
  - Aplica solo migraciones Prisma pendientes (sin seed/reset/push) y detiene backend/worker si hay pendientes.
  - Actualiza solo backend, worker y frontend; conserva PostgreSQL, volúmenes, redes y Traefik.
  - Verifica 4 contenedores healthy, API health/readiness, heartbeat worker y HTTPS frontend/API.
  - Registra versión solo tras verificaciones obligatorias; logs en logs/deploys.
  - Rollback automático solo si no se aplicaron migraciones nuevas y es seguro.

Variables útiles:
  PROJECT_DIR, ENV_FILE, BACKUP_ROOT, MIN_FREE_DISK_MB (2048), MIN_FREE_MEM_MB (512),
  HEALTH_TIMEOUT_SECONDS (120), DB_HEALTH_TIMEOUT_SECONDS (60), EXTERNAL_CHECK_RETRIES (3),
  BACKUP_REUSE_MINUTES (15), ALLOW_PRODUCTION_DEPLOY=APPLY, BACKUP_IMAGE, POSTGRES_IMAGE.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --check) MODE="check"; shift ;;
    --status) MODE="status"; shift ;;
    --confirm-production) CONFIRM_PRODUCTION=true; shift ;;
    --env-file)
      [ "$#" -ge 2 ] || { echo "ERROR: --env-file requiere una ruta" >&2; exit 2; }
      ENV_FILE_ARG="$2"; shift 2 ;;
    --env-file=*) ENV_FILE_ARG="${1#*=}"; shift ;;
    --environment|--env)
      [ "$#" -ge 2 ] || { echo "ERROR: $1 requiere un nombre" >&2; exit 2; }
      ENV_NAME_ARG="$2"; shift 2 ;;
    --environment=*|--env=*) ENV_NAME_ARG="${1#*=}"; shift ;;
    *) echo "ERROR: opción desconocida: $1" >&2; usage >&2; exit 2 ;;
  esac
done

# --- Resolución de rutas y archivo de entorno ---------------------------------
if [ -n "$ENV_FILE_ARG" ]; then
  ENV_FILE="$ENV_FILE_ARG"
elif [ -n "${ENV_FILE:-}" ]; then
  ENV_FILE="$ENV_FILE"
elif [ -n "$ENV_NAME_ARG" ]; then
  ENV_FILE="$PROJECT_DIR/.env.$ENV_NAME_ARG"
else
  ENV_FILE="$PROJECT_DIR/.env.staging"
fi
case "$ENV_FILE" in
  /*) ;;
  *) ENV_FILE="$PROJECT_DIR/$ENV_FILE" ;;
esac

INSTANCE="unyx-commerce"
STATE_DIR="$PROJECT_DIR/.deploy"
LOCK_FILE="$STATE_DIR/deploy.lock"
INPROGRESS_FILE="$STATE_DIR/in-progress.env"
LAST_DEPLOY_FILE="$STATE_DIR/last-deploy.env"
RELEASES_DIR="$STATE_DIR/releases"
FAILURES_DIR="$STATE_DIR/failures"
LOG_DIR="${DEPLOY_LOG_DIR:-$PROJECT_DIR/logs/deploys}"
ENV_LABEL="UNKNOWN"
APP_ENV=""
TARGET_COMMIT=""
PREVIOUS_COMMIT=""
PREVIOUS_TAG=""
TARGET_TAG=""
PREVIOUS_COMPOSE_DIR=""
PREVIOUS_COMPOSE_FILE=""
RECOVERY_TAG=""
RECOVERY_BACKEND_TAG=""
RECOVERY_FRONTEND_TAG=""
OLD_BACKEND_IMAGE=""
OLD_FRONTEND_IMAGE=""
BACKUP_DIR=""
MIGRATIONS_APPLIED="no"
RESUME_FROM_STATE="false"
LATE_FINALIZE_RESUME="false"
RESUME_TARGET_TAG=""
RESUME_BACKUP_DIR=""
RESUME_PREVIOUS_COMMIT=""
RESUME_PREVIOUS_TAG=""
RESUME_PREVIOUS_COMPOSE_DIR=""
RESUME_MIGRATIONS_APPLIED=""
RESUME_RECOVERY_BACKEND_TAG=""
RESUME_RECOVERY_FRONTEND_TAG=""
RESUME_PREVIOUS_FAILED_STAGE=""
INPROGRESS_STAGE=""
LOG_FILE=""
RESULT_WRITTEN="false"
CURRENT_STAGE_NUM="00"
CURRENT_STAGE_TITLE=""
STAGE_ACTIVE="false"
DEPLOY_STARTED_AT=""
DEPLOY_START_EPOCH=0
EVIDENCE_DIR=""

# --- Utilidades ---------------------------------------------------------------
compose() { docker compose --env-file "$ENV_FILE" "$@"; }
compose_old() { UNYX_COMMERCE_IMAGE_TAG="$PREVIOUS_TAG" docker compose -f "$PREVIOUS_COMPOSE_FILE" --env-file "$ENV_FILE" "$@"; }

now_utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }
safe_id() { printf '%s' "$1" | tr -c 'A-Za-z0-9._-' '_'; }

finish_log() {
  local result="$1"
  [ "$RESULT_WRITTEN" = "true" ] && return 0
  RESULT_WRITTEN="true"
  local duration=0
  if [ -n "$DEPLOY_START_EPOCH" ] && [ "$DEPLOY_START_EPOCH" -gt 0 ]; then
    duration=$(( $(date +%s) - DEPLOY_START_EPOCH ))
  fi
  if [ -n "$LOG_FILE" ] && [ -f "$LOG_FILE" ]; then
    {
      echo ""
      echo "========================================"
      echo "RESULTADO: $result"
      echo "duration_seconds=$duration"
      echo "target_commit=${TARGET_COMMIT:-unknown}"
      echo "previous_commit=${PREVIOUS_COMMIT:-unknown}"
      echo "image_tag=${TARGET_TAG:-none}"
      echo "previous_image_tag=${PREVIOUS_TAG:-none}"
      echo "backup_dir=${BACKUP_DIR:-none}"
      echo "api_env=${APP_ENV:-unknown}"
      echo "finished_at_utc=$(now_utc)"
    } >> "$LOG_FILE"
    chmod 600 "$LOG_FILE" 2>/dev/null || true
    echo "Log de despliegue: $LOG_FILE (resultado: $result, duración: ${duration}s)" >> "$LOG_FILE" 2>/dev/null || true
    if [ -d "$LOG_DIR" ]; then
      printf '%s result=%s commit=%s tag=%s duration_s=%s backup=%s log=%s\n' \
        "$(now_utc)" "$result" "${TARGET_COMMIT:-unknown}" "${TARGET_TAG:-none}" "$duration" "${BACKUP_DIR:-none}" "$LOG_FILE" \
        >> "$LOG_DIR/history.log" 2>/dev/null || true
      chmod 600 "$LOG_DIR/history.log" 2>/dev/null || true
    fi
  fi
}

stage_begin() {
  CURRENT_STAGE_NUM="$1"
  CURRENT_STAGE_TITLE="$2"
  STAGE_ACTIVE="true"
  echo "[${CURRENT_STAGE_NUM}/10] ${CURRENT_STAGE_TITLE}"
}

stage_ok() {
  echo "[${CURRENT_STAGE_NUM}/10] ${CURRENT_STAGE_TITLE}      OK"
  STAGE_ACTIVE="false"
}

stage_failed_line() {
  if [ "$STAGE_ACTIVE" = "true" ]; then
    echo "[${CURRENT_STAGE_NUM}/10] ${CURRENT_STAGE_TITLE}      FAILED" >&2
    STAGE_ACTIVE="false"
  fi
}

capture_evidence() {
  [ "$MODE" = "deploy" ] || return 0
  [ -n "$EVIDENCE_DIR" ] && return 0
  EVIDENCE_DIR="$FAILURES_DIR/$(date -u +%Y%m%dT%H%M%SZ)_$(safe_id "${TARGET_TAG:-unknown}")"
  mkdir -p "$EVIDENCE_DIR" 2>/dev/null || return 0
  chmod 700 "$EVIDENCE_DIR" 2>/dev/null || true
  if command -v docker >/dev/null 2>&1; then
    compose ps > "$EVIDENCE_DIR/compose-ps.txt" 2>&1 || true
    : > "$EVIDENCE_DIR/container-status.txt"
    for cname in "${INSTANCE}-db" "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
      {
        echo "== $cname =="
        docker inspect --format 'image={{.Config.Image}} status={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cname" 2>&1 || true
      } >> "$EVIDENCE_DIR/container-status.txt" 2>/dev/null || true
    done
    chmod 600 "$EVIDENCE_DIR"/*.txt 2>/dev/null || true
  fi
}

fail_deploy() {
  local message="$1" recovery="${2:-}"
  stage_failed_line
  echo "" >&2
  echo "ERROR: $message" >&2
  if [ -n "$recovery" ]; then echo "RECUPERACIÓN: $recovery" >&2; fi
  if [ "$MODE" = "deploy" ] && [ -n "${TARGET_TAG:-}" ] && [ -n "${TARGET_COMMIT:-}" ]; then
    DEPLOY_STATE_STATUS="failed"
    if [ -z "${FAILED_STAGE:-}" ]; then FAILED_STAGE="stage_${CURRENT_STAGE_NUM:-00}"; fi
    state_write 2>/dev/null || true
  fi
  capture_evidence || true
  if [ -n "$EVIDENCE_DIR" ]; then
    echo "Evidencias del fallo: $EVIDENCE_DIR" >&2
  fi
  finish_log "failed"
  exit 1
}

state_write() {
  mkdir -p "$STATE_DIR"
  chmod 700 "$STATE_DIR" 2>/dev/null || true
  local tmp="$INPROGRESS_FILE.tmp.$$"
  {
    echo "STATUS=${DEPLOY_STATE_STATUS:-in_progress}"
    echo "SAVED_AT_UTC=$(now_utc)"
    echo "TARGET_COMMIT=${TARGET_COMMIT:-}"
    echo "TARGET_TAG=${TARGET_TAG:-}"
    echo "PREVIOUS_COMMIT=${PREVIOUS_COMMIT:-}"
    echo "PREVIOUS_TAG=${PREVIOUS_TAG:-}"
    echo "PREVIOUS_COMPOSE_DIR=${PREVIOUS_COMPOSE_DIR:-}"
    echo "BACKUP_DIR=${BACKUP_DIR:-}"
    echo "MIGRATIONS_APPLIED=${MIGRATIONS_APPLIED:-no}"
    echo "STAGE=${CURRENT_STAGE_NUM:-00}"
    echo "FAILED_STAGE=${FAILED_STAGE:-}"
    echo "RECOVERY_BACKEND_TAG=${RECOVERY_BACKEND_TAG:-}"
    echo "RECOVERY_FRONTEND_TAG=${RECOVERY_FRONTEND_TAG:-}"
    echo "STARTED_AT_UTC=${DEPLOY_STARTED_AT:-}"
  } > "$tmp"
  chmod 600 "$tmp" 2>/dev/null || true
  mv -f "$tmp" "$INPROGRESS_FILE"
}

state_get() {
  local key="$1"
  [ -f "$INPROGRESS_FILE" ] || return 0
  sed -n "s/^${key}=//p" "$INPROGRESS_FILE" | tail -n 1
}

write_env_tag() {
  local tag="$1"
  [ -n "$tag" ] || return 1
  local dir tmp
  dir="$(dirname "$ENV_FILE")"
  tmp="$(mktemp "$dir/.env-tag.XXXXXX")" || return 1
  chmod 600 "$tmp" 2>/dev/null || true
  awk -v tag="$tag" 'BEGIN{done=0} /^UNYX_COMMERCE_IMAGE_TAG=/{print "UNYX_COMMERCE_IMAGE_TAG=" tag; done=1; next} {print} END{if(!done) print "UNYX_COMMERCE_IMAGE_TAG=" tag}' "$ENV_FILE" > "$tmp"
  mv -f "$tmp" "$ENV_FILE"
  chmod 600 "$ENV_FILE" 2>/dev/null || true
}

infer_image_tag() {
  local image="$1"
  case "$image" in
    *:*) printf '%s' "${image##*:}" ;;
    *) printf '' ;;
  esac
}

container_health() {
  local cname="$1"
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cname" 2>/dev/null || echo "missing"
}

all_containers_healthy() {
  local c status
  for c in "${INSTANCE}-db" "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
    status="$(container_health "$c")"
    [ "$status" = "healthy" ] || return 1
  done
  return 0
}

target_images_running() {
  local tag="$1"
  [ -n "$tag" ] || return 1
  local backend_image worker_image frontend_image
  backend_image="$(docker inspect --format '{{.Config.Image}}' "${INSTANCE}-backend" 2>/dev/null || true)"
  worker_image="$(docker inspect --format '{{.Config.Image}}' "${INSTANCE}-worker" 2>/dev/null || true)"
  frontend_image="$(docker inspect --format '{{.Config.Image}}' "${INSTANCE}-frontend" 2>/dev/null || true)"
  [ "$backend_image" = "${INSTANCE}-backend:${tag}" ] || return 1
  [ "$worker_image" = "${INSTANCE}-backend:${tag}" ] || return 1
  [ "$frontend_image" = "${INSTANCE}-frontend:${tag}" ] || return 1
  return 0
}

wait_all_healthy() {
  local timeout="${1:-${HEALTH_TIMEOUT_SECONDS:-120}}"
  local poll="${HEALTH_POLL_SECONDS:-2}"
  local elapsed=0
  while [ "$elapsed" -le "$timeout" ]; do
    if all_containers_healthy; then return 0; fi
    sleep "$poll"
    elapsed=$((elapsed + poll))
  done
  echo "Estado de contenedores tras timeout:" >&2
  local c
  for c in "${INSTANCE}-db" "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
    echo "  $c: $(container_health "$c")" >&2
  done
  return 1
}

verify_internal_health() {
  local api_ok=1 worker_ok=1
  if compose exec -T backend node -e "Promise.all(['/api/health','/api/health/ready'].map(async p=>{const r=await fetch('http://127.0.0.1:3000'+p);const b=await r.text();if(!r.ok)throw new Error(p+' '+b);console.log(p+' OK')})).catch(e=>{console.error(e.message||e);process.exit(1)})"; then
    api_ok=0
  fi
  if compose exec -T worker node apps/backend/dist/worker/healthcheck.js; then
    worker_ok=0
  fi
  [ "$api_ok" -eq 0 ] && [ "$worker_ok" -eq 0 ]
}

verify_external_health() {
  local retries="${EXTERNAL_CHECK_RETRIES:-3}"
  local delay="${EXTERNAL_RETRY_SECONDS:-2}"
  local timeout="${EXTERNAL_CHECK_TIMEOUT_SECONDS:-15}"
  local api_url="https://${API_DOMAIN}/api/health/ready"
  local admin_url="https://${ADMIN_DOMAIN}/"
  local attempt api_ok=0 admin_ok=0
  attempt=1
  while [ "$attempt" -le "$retries" ]; do
    api_ok=0; admin_ok=0
    if curl -fsS --max-time "$timeout" "$api_url" >/dev/null 2>&1; then api_ok=1; fi
    if curl -fsS --max-time "$timeout" "$admin_url" >/dev/null 2>&1; then admin_ok=1; fi
    if [ "$api_ok" -eq 1 ] && [ "$admin_ok" -eq 1 ]; then
      echo "OK: $api_url"
      echo "OK: $admin_url"
      return 0
    fi
    if [ "$attempt" -lt "$retries" ]; then sleep "$delay"; fi
    attempt=$((attempt + 1))
  done
  echo "ERROR: verificación HTTPS externa falló (API_OK=$api_ok ADMIN_OK=$admin_ok)" >&2
  return 1
}

check_free_disk() {
  local min_mb="${MIN_FREE_DISK_MB:-2048}"
  local available_kb
  available_kb="$(df -Pk "$PROJECT_DIR" 2>/dev/null | awk 'NR==2 {print $4}')" || available_kb=""
  if [ -z "$available_kb" ]; then
    echo "ADVERTENCIA: no fue posible leer espacio libre de $PROJECT_DIR" >&2
    return 0
  fi
  local available_mb=$((available_kb / 1024))
  echo "Espacio libre en disco: ${available_mb} MB (mínimo ${min_mb} MB)"
  [ "$available_mb" -ge "$min_mb" ]
}

check_available_memory() {
  local min_mb="${MIN_FREE_MEM_MB:-512}"
  local available_kb=""
  if [ -r /proc/meminfo ]; then
    available_kb="$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo 2>/dev/null || true)"
  fi
  if [ -z "$available_kb" ]; then
    echo "ADVERTENCIA: no fue posible leer memoria disponible (/proc/meminfo)"
    return 0
  fi
  local available_mb=$((available_kb / 1024))
  echo "Memoria disponible: ${available_mb} MB (mínimo ${min_mb} MB)"
  [ "$available_mb" -ge "$min_mb" ]
}

latest_backup_dir() {
  local root="${BACKUP_ROOT:-$PROJECT_DIR/backups}"
  [ -d "$root" ] || return 0
  ls -1dt "$root"/full_* 2>/dev/null | head -n 1 || true
}

backup_volumes_match() {
  local dir="$1"
  [ -n "$dir" ] && [ -f "$dir/manifest.txt" ] && [ -f "$dir/recovery/volumes.txt" ] || return 1
  local expected_pg="${POSTGRES_VOLUME:-$INSTANCE-postgres-data}"
  local expected_up="${UPLOADS_VOLUME:-$INSTANCE-uploads-data}"
  local expected_pr="${PRIVATE_VOLUME:-$INSTANCE-private-uploads-data}"
  local actual_pg actual_up actual_pr vol
  actual_pg="$(sed -n 's/^postgres_volume=//p' "$dir/manifest.txt" | tail -n 1)"
  actual_up="$(sed -n 's/^uploads_volume=//p' "$dir/manifest.txt" | tail -n 1)"
  actual_pr="$(sed -n 's/^private_uploads_volume=//p' "$dir/manifest.txt" | tail -n 1)"
  [ "$actual_pg" = "$expected_pg" ] && [ "$actual_up" = "$expected_up" ] && [ "$actual_pr" = "$expected_pr" ] || return 1
  for vol in "$expected_pg" "$expected_up" "$expected_pr"; do
    grep -qx -- "$vol" "$dir/recovery/volumes.txt" 2>/dev/null || return 1
  done
  return 0
}

# --- Preflight solo lectura ---------------------------------------------------
preflight_checks() {
  local require_prod_auth="${1:-true}"
  local bin
  for bin in docker git curl; do
    command -v "$bin" >/dev/null 2>&1 || { echo "ERROR: falta comando requerido: $bin" >&2; return 1; }
  done
  docker info >/dev/null 2>&1 || { echo "ERROR: el daemon de Docker no está disponible" >&2; return 1; }
  docker compose version >/dev/null 2>&1 || { echo "ERROR: Docker Compose v2 no está disponible" >&2; return 1; }
  if [ "$MODE" = "deploy" ]; then
    command -v flock >/dev/null 2>&1 || { echo "ERROR: falta flock para evitar despliegues simultáneos" >&2; return 1; }
  fi
  [ -f "$ENV_FILE" ] || { echo "ERROR: no existe archivo de entorno $ENV_FILE" >&2; return 1; }

  bash "$SCRIPTS_DIR/validate-env.sh" "$ENV_FILE" vps || { echo "ERROR: variables de entorno inválidas en $ENV_FILE (no se muestran valores)" >&2; return 1; }
  load_env_file "$ENV_FILE" || { echo "ERROR: no fue posible leer $ENV_FILE de forma segura" >&2; return 1; }

  APP_ENV="${APP_ENV:-}"
  ENV_LABEL="$(printf '%s' "${APP_ENV:-unknown}" | tr '[:lower:]' '[:upper:]')"
  INSTANCE="${INSTANCE_NAME:-unyx-commerce}"
  BACKUP_ROOT="${BACKUP_ROOT:-$PROJECT_DIR/backups}"

  if [ "$APP_ENV" = "production" ] && [ "$require_prod_auth" = "true" ]; then
    if [ "$CONFIRM_PRODUCTION" != "true" ] && [ "${ALLOW_PRODUCTION_DEPLOY:-}" != "APPLY" ]; then
      echo "ERROR: APP_ENV=production requiere autorización explícita: --confirm-production o ALLOW_PRODUCTION_DEPLOY=APPLY" >&2
      return 1
    fi
  fi

  docker compose --env-file "$ENV_FILE" config >/dev/null || { echo "ERROR: docker compose config inválido" >&2; return 1; }

  [ -d "$PROJECT_DIR/.git" ] || { echo "ERROR: PROJECT_DIR=$PROJECT_DIR no es repositorio Git" >&2; return 1; }
  if [ -n "$(git -C "$PROJECT_DIR" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
    echo "ERROR: hay cambios locales sin commit en archivos versionados; haz commit/stash antes de desplegar." >&2
    return 1
  fi
  TARGET_COMMIT="$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null)" || { echo "ERROR: no fue posible obtener commit objetivo" >&2; return 1; }
  [ -n "$TARGET_COMMIT" ] || { echo "ERROR: commit objetivo vacío" >&2; return 1; }

  if [ -f "$PROJECT_DIR/.deployed-version" ]; then
    PREVIOUS_COMMIT="$(sed -n 's/^commit=//p' "$PROJECT_DIR/.deployed-version" | tail -n 1)"
    PREVIOUS_TAG="$(sed -n 's/^image_tag=//p' "$PROJECT_DIR/.deployed-version" | tail -n 1)"
  fi
  if [ -z "$PREVIOUS_COMMIT" ]; then
    local latest_backup_candidate manifest_commit
    latest_backup_candidate="$(latest_backup_dir)"
    if [ -n "$latest_backup_candidate" ] && [ -f "$latest_backup_candidate/manifest.txt" ]; then
      manifest_commit="$(sed -n 's/^git_commit=//p' "$latest_backup_candidate/manifest.txt" | tail -n 1)"
      if [ -n "$manifest_commit" ] && [ "$manifest_commit" != "unknown" ] && git -C "$PROJECT_DIR" cat-file -e "${manifest_commit}^{commit}" 2>/dev/null; then
        PREVIOUS_COMMIT="$manifest_commit"
        echo "Versión anterior detectada desde el último respaldo verificado: $PREVIOUS_COMMIT"
      fi
    fi
  fi
  local running_backend_image running_frontend_image
  running_backend_image="$(docker inspect --format '{{.Config.Image}}' "${INSTANCE}-backend" 2>/dev/null || true)"
  running_frontend_image="$(docker inspect --format '{{.Config.Image}}' "${INSTANCE}-frontend" 2>/dev/null || true)"
  if [ -z "$PREVIOUS_TAG" ] && [ -n "$running_backend_image" ]; then
    PREVIOUS_TAG="$(infer_image_tag "$running_backend_image")"
  fi
  if [ -z "$PREVIOUS_TAG" ]; then PREVIOUS_TAG="${UNYX_COMMERCE_IMAGE_TAG:-}"; fi
  OLD_BACKEND_IMAGE="${running_backend_image:-}"
  OLD_FRONTEND_IMAGE="${running_frontend_image:-}"
  PREVIOUS_COMPOSE_DIR="$RELEASES_DIR/prev-$(safe_id "${PREVIOUS_COMMIT:-unknown}")-$(safe_id "${PREVIOUS_TAG:-unknown}")"
  PREVIOUS_COMPOSE_FILE="$PREVIOUS_COMPOSE_DIR/docker-compose.yml"
  if [ -z "$PREVIOUS_COMMIT" ]; then
    PREVIOUS_COMMIT="unknown"
  fi

  check_free_disk || { echo "ERROR: espacio libre insuficiente (MIN_FREE_DISK_MB=${MIN_FREE_DISK_MB:-2048})" >&2; return 1; }
  check_available_memory || { echo "ERROR: memoria disponible insuficiente (MIN_FREE_MEM_MB=${MIN_FREE_MEM_MB:-512})" >&2; return 1; }

  local traefik_network="${TRAEFIK_NETWORK:-traefik}"
  docker network inspect "$traefik_network" >/dev/null 2>&1 || { echo "ERROR: red Traefik '$traefik_network' no existe" >&2; return 1; }
  echo "Red Traefik: $traefik_network OK"

  local postgres_volume="${POSTGRES_VOLUME:-$INSTANCE-postgres-data}"
  local uploads_volume="${UPLOADS_VOLUME:-$INSTANCE-uploads-data}"
  local private_volume="${PRIVATE_VOLUME:-$INSTANCE-private-uploads-data}"
  local vol
  for vol in "$postgres_volume" "$uploads_volume" "$private_volume"; do
    docker volume inspect "$vol" >/dev/null 2>&1 || { echo "ERROR: no existe volumen persistente real: $vol" >&2; return 1; }
  done
  echo "Volúmenes persistentes reales OK: $postgres_volume, $uploads_volume, $private_volume"

  local cname
  for cname in "${INSTANCE}-db" "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
    docker inspect "$cname" >/dev/null 2>&1 || { echo "ERROR: contenedor no encontrado: $cname. Para instalación inicial usa infrastructure/scripts/install-vps.sh" >&2; return 1; }
  done
  local db_status
  db_status="$(container_health "${INSTANCE}-db")"
  [ "$db_status" = "healthy" ] || { echo "ERROR: PostgreSQL ${INSTANCE}-db no está healthy (estado: $db_status)" >&2; return 1; }
  echo "PostgreSQL ${INSTANCE}-db healthy OK"
  return 0
}

# --- Estado / check -----------------------------------------------------------
run_status() {
  echo "UNYX COMMERCE — STATUS"
  echo "========================================"
  [ -f "$ENV_FILE" ] || { echo "ERROR: no existe $ENV_FILE" >&2; exit 1; }
  load_env_file "$ENV_FILE" || { echo "ERROR: no fue posible leer $ENV_FILE" >&2; exit 1; }
  APP_ENV="${APP_ENV:-unknown}"
  INSTANCE="${INSTANCE_NAME:-unyx-commerce}"
  echo "Entorno: $(printf '%s' "$APP_ENV" | tr '[:lower:]' '[:upper:]') ($ENV_FILE)"
  if [ -f "$PROJECT_DIR/.deployed-version" ]; then
    echo "--- Versión registrada ---"
    sed -E 's/^(api_env|app_env|instance)=.*/\1=<ok>/' "$PROJECT_DIR/.deployed-version"
  else
    echo "Versión registrada: ninguna (.deployed-version ausente)"
  fi
  if [ -f "$INPROGRESS_FILE" ]; then
    echo "--- Despliegue incompleto/pendiente ---"
    sed -E 's/^(SAVED_AT_UTC|STARTED_AT_UTC)=/\1=/' "$INPROGRESS_FILE"
  else
    echo "Despliegue en curso: no"
  fi
  echo "--- Contenedores ---"
  local c status image
  for c in "${INSTANCE}-db" "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
    if docker inspect "$c" >/dev/null 2>&1; then
      status="$(docker inspect --format '{{.State.Status}}' "$c" 2>/dev/null || echo unknown)"
      image="$(docker inspect --format '{{.Config.Image}}' "$c" 2>/dev/null || echo unknown)"
      echo "$c: status=$status health=$(container_health "$c") image=$image"
    else
      echo "$c: NO ENCONTRADO"
    fi
  done
  echo "--- Healthchecks ---"
  if all_containers_healthy; then echo "Contenedores (4/4): healthy"; else echo "Contenedores: NO todos healthy"; fi
  if verify_internal_health; then echo "Healthchecks internos (API health/ready + worker heartbeat): OK"; else echo "Healthchecks internos: FALLAN"; fi
  if verify_external_health; then echo "Verificación HTTPS externa: OK"; else echo "Verificación HTTPS externa: FALLA"; fi
  local latest_backup
  latest_backup="$(latest_backup_dir)"
  echo "--- Último respaldo ---"
  if [ -n "$latest_backup" ] && [ -f "$latest_backup/manifest.txt" ]; then
    local b_ts b_commit b_vols
    b_ts="$(sed -n 's/^timestamp_utc=//p' "$latest_backup/manifest.txt")"
    b_commit="$(sed -n 's/^git_commit=//p' "$latest_backup/manifest.txt")"
    echo "Ruta: $latest_backup"
    echo "Timestamp: ${b_ts:-unknown} · Commit: ${b_commit:-unknown}"
    if [ -s "$latest_backup/SHA256SUMS" ]; then echo "SHA256SUMS: presente"; else echo "SHA256SUMS: faltante"; fi
    b_vols="$(sed -n 's/^uploads_volume=//p' "$latest_backup/manifest.txt")"
    echo "Volumen multimedia respaldado: ${b_vols:-no registrado}"
  else
    echo "Sin respaldos locales en ${BACKUP_ROOT:-$PROJECT_DIR/backups}"
  fi
}

run_check() {
  echo "UNYX COMMERCE — CHECK (solo lectura, sin modificar servicios)"
  echo "========================================"
  if [ ! -f "$ENV_FILE" ]; then echo "ERROR: no existe $ENV_FILE" >&2; exit 1; fi
  if ! preflight_checks false; then echo "CHECK: FAILED"; exit 1; fi
  echo "Entorno: $ENV_LABEL ($ENV_FILE)"
  echo "Commit actual del repositorio (objetivo): $TARGET_COMMIT"
  echo "Versión registrada actualmente: ${PREVIOUS_COMMIT:-unknown} (tag: ${PREVIOUS_TAG:-unknown})"
  if [ "$TARGET_COMMIT" = "$PREVIOUS_COMMIT" ]; then
    echo "Cambios pendientes: ninguno (mismo commit registrado)"
  else
    echo "Cambios pendientes: $PREVIOUS_COMMIT -> $TARGET_COMMIT"
  fi
  local latest_backup
  latest_backup="$(latest_backup_dir)"
  echo "Último respaldo: ${latest_backup:-ninguno}"
  if [ "$PREVIOUS_COMMIT" = "$TARGET_COMMIT" ] && all_containers_healthy && verify_internal_health; then
    echo "Estado: versión objetivo ya desplegada y saludable"
  else
    echo "Estado: despliegue pendiente o requiere verificación"
  fi
  echo "CHECK: OK (sin modificaciones)"
}

# --- Rollback seguro ----------------------------------------------------------
attempt_automatic_rollback() {
  local reason="$1"
  if [ "$MIGRATIONS_APPLIED" = "yes" ] || [ "$MIGRATIONS_APPLIED" = "unknown" ]; then
    echo "RECUPERACIÓN: no se hace rollback automático porque se aplicaron migraciones o su estado es indeterminado." >&2
    echo "  - Corrige la causa y vuelve a ejecutar 'bash deploy.sh' (idempotente) o revisa logs." >&2
    echo "  - Si necesitas restaurar datos, verifica el backup y usa restore-backup.sh en entorno aislado; no uses migrate reset." >&2
    return 1
  fi
  if [ -z "$PREVIOUS_TAG" ] || [ ! -f "$PREVIOUS_COMPOSE_FILE" ]; then
    echo "RECUPERACIÓN: no hay configuración/imagen previa completa para rollback automático; revisa logs y el respaldo $BACKUP_DIR." >&2
    return 1
  fi
  if ! docker image inspect "${INSTANCE}-backend:${PREVIOUS_TAG}" >/dev/null 2>&1; then
    if [ -n "$RECOVERY_BACKEND_TAG" ] && docker image inspect "${INSTANCE}-backend:${RECOVERY_BACKEND_TAG}" >/dev/null 2>&1; then
      docker tag "${INSTANCE}-backend:${RECOVERY_BACKEND_TAG}" "${INSTANCE}-backend:${PREVIOUS_TAG}" || return 1
    else
      echo "RECUPERACIÓN: imagen previa backend no disponible (${INSTANCE}-backend:${PREVIOUS_TAG}); rollback manual requerido." >&2
      return 1
    fi
  fi
  if ! docker image inspect "${INSTANCE}-frontend:${PREVIOUS_TAG}" >/dev/null 2>&1; then
    if [ -n "$RECOVERY_FRONTEND_TAG" ] && docker image inspect "${INSTANCE}-frontend:${RECOVERY_FRONTEND_TAG}" >/dev/null 2>&1; then
      docker tag "${INSTANCE}-frontend:${RECOVERY_FRONTEND_TAG}" "${INSTANCE}-frontend:${PREVIOUS_TAG}" || return 1
    else
      echo "RECUPERACIÓN: imagen previa frontend no disponible (${INSTANCE}-frontend:${PREVIOUS_TAG}); rollback manual requerido." >&2
      return 1
    fi
  fi
  echo "Rollback automático: no hubo migraciones nuevas; restaurando versión anterior ($PREVIOUS_TAG) con Compose preservado..."
  if compose_old up -d --no-deps backend worker frontend; then
    if wait_all_healthy "${ROLLBACK_HEALTH_TIMEOUT_SECONDS:-90}" && verify_internal_health; then
      write_env_tag "$PREVIOUS_TAG" || true
      rm -f "$INPROGRESS_FILE"
      {
        echo "STATUS=rolled_back"
        echo "ROLLED_BACK_AT_UTC=$(now_utc)"
        echo "FAILED_TARGET_COMMIT=${TARGET_COMMIT:-unknown}"
        echo "RESTORED_COMMIT=${PREVIOUS_COMMIT:-unknown}"
        echo "RESTORED_TAG=${PREVIOUS_TAG:-unknown}"
        echo "BACKUP_DIR=${BACKUP_DIR:-}"
      } > "$LAST_DEPLOY_FILE"
      chmod 600 "$LAST_DEPLOY_FILE" 2>/dev/null || true
      echo "Rollback automático completado: versión anterior restaurada y healthy. El despliegue nuevo NO quedó registrado; puedes corregir y volver a ejecutar 'bash deploy.sh'." >&2
      return 0
    fi
  fi
  echo "RECUPERACIÓN: el rollback automático no superó healthchecks. Revisa 'bash deploy.sh --status' y logs de contenedores." >&2
  return 1
}

handle_startup_failure() {
  local reason="$1"
  capture_evidence || true
  FAILED_STAGE="services"
  DEPLOY_STATE_STATUS="failed"
  state_write
  echo "" >&2
  echo "ERROR: $reason" >&2
  if attempt_automatic_rollback "$reason"; then
    finish_log "failed"
    exit 1
  fi
  echo "RECUPERACIÓN MANUAL:" >&2
  echo "  1. 'bash deploy.sh --status' para revisar contenedores y healthchecks." >&2
  echo "  2. 'docker compose --env-file $ENV_FILE logs --tail=100 backend worker frontend' (revisar logs)." >&2
  echo "  3. Si no hubo migraciones nuevas: fijar UNYX_COMMERCE_IMAGE_TAG=${PREVIOUS_TAG:-<tag-anterior>} en $ENV_FILE y usar Compose preservado en ${PREVIOUS_COMPOSE_DIR:-<dir>}." >&2
  echo "  4. Si hubo migraciones: no revertir automáticamente; corregir y reintentar 'bash deploy.sh' o restaurar respaldo en entorno aislado." >&2
  finish_log "failed"
  exit 1
}

# --- Etapas de despliegue -----------------------------------------------------
stage_preflight() {
  stage_begin "01" "Validaciones previas"
  preflight_checks true || fail_deploy "validaciones previas fallaron" "Corrige los errores mostrados; no se modificaron servicios ni datos."
  echo "Entorno: $ENV_LABEL · Commit objetivo: $TARGET_COMMIT · Versión anterior: ${PREVIOUS_COMMIT:-unknown} (${PREVIOUS_TAG:-sin tag})"
  stage_ok
}

stage_backup() {
  stage_begin "02" "Respaldo completo"
  local rejected_backup=""
  if [ "$RESUME_FROM_STATE" = "true" ] && [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
    if [ "$RESUME_PREVIOUS_FAILED_STAGE" != "verify_backup" ] \
      && bash "$SCRIPTS_DIR/verify-backup.sh" "$BACKUP_DIR" >/dev/null 2>&1 \
      && backup_volumes_match "$BACKUP_DIR"; then
      echo "Reanudando: reutilizando respaldo existente verificado $BACKUP_DIR"
      stage_ok
      return 0
    fi
    rejected_backup="$BACKUP_DIR"
    echo "El respaldo previo de la reanudación no superó la verificación; se generará uno nuevo."
    BACKUP_DIR=""
  fi
  local latest latest_commit latest_epoch now_epoch window_seconds reuse=false
  latest="$(latest_backup_dir)"
  window_seconds=$(( ${BACKUP_REUSE_MINUTES:-15} * 60 ))
  if [ -n "$latest" ] && [ "$latest" != "$rejected_backup" ] && [ -f "$latest/manifest.txt" ]; then
    latest_commit="$(sed -n 's/^git_commit=//p' "$latest/manifest.txt" | tail -n 1)"
    latest_epoch="$(stat -c %Y "$latest" 2>/dev/null || echo 0)"
    now_epoch="$(date +%s)"
    if [ "$latest_commit" = "$TARGET_COMMIT" ] && [ "$latest_epoch" -gt 0 ] && [ $((now_epoch - latest_epoch)) -le "$window_seconds" ]; then
      if bash "$SCRIPTS_DIR/verify-backup.sh" "$latest" >/dev/null 2>&1 && backup_volumes_match "$latest"; then
        BACKUP_DIR="$latest"
        reuse=true
        echo "Respaldo reciente verificado para el mismo commit reutilizado (evita duplicado): $BACKUP_DIR"
      fi
    fi
  fi
  if [ "$reuse" != "true" ]; then
    local path_file="$STATE_DIR/backup-path.txt"
    rm -f "$path_file"
    ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" BACKUP_ROOT="$BACKUP_ROOT" BACKUP_PATH_FILE="$path_file" \
      bash "$SCRIPTS_DIR/backup-full.sh" || { FAILED_STAGE="backup"; fail_deploy "respaldo completo falló" "No continúes. Revisa espacio libre, contenedor PostgreSQL y volúmenes; no se modificaron servicios de aplicación."; }
    BACKUP_DIR="$(cat "$path_file" 2>/dev/null || true)"
    rm -f "$path_file"
    [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ] || { FAILED_STAGE="backup"; fail_deploy "no se obtuvo ruta del respaldo" "Revisa la salida de backup-full.sh; no se modificaron servicios."; }
    echo "Respaldo creado: $BACKUP_DIR"
  fi
  DEPLOY_STATE_STATUS="in_progress"
  state_write
  stage_ok
}

stage_verify_backup() {
  stage_begin "03" "Verificación de respaldo"
  [ -n "$BACKUP_DIR" ] || { FAILED_STAGE="verify_backup"; fail_deploy "no hay respaldo que verificar" "Ejecuta backup-full.sh y verify-backup.sh manualmente."; }
  bash "$SCRIPTS_DIR/verify-backup.sh" "$BACKUP_DIR" || { FAILED_STAGE="verify_backup"; fail_deploy "verificación de respaldo falló" "No continúes. Conserva la evidencia y genera un respaldo íntegro; no se modificaron servicios."; }
  local expected_pg="${POSTGRES_VOLUME:-$INSTANCE-postgres-data}"
  local expected_up="${UPLOADS_VOLUME:-$INSTANCE-uploads-data}"
  local expected_pr="${PRIVATE_VOLUME:-$INSTANCE-private-uploads-data}"
  local manifest="$BACKUP_DIR/manifest.txt"
  local actual_pg actual_up actual_pr
  actual_pg="$(sed -n 's/^postgres_volume=//p' "$manifest" | tail -n 1)"
  actual_up="$(sed -n 's/^uploads_volume=//p' "$manifest" | tail -n 1)"
  actual_pr="$(sed -n 's/^private_uploads_volume=//p' "$manifest" | tail -n 1)"
  if [ "$actual_pg" != "$expected_pg" ] || [ "$actual_up" != "$expected_up" ] || [ "$actual_pr" != "$expected_pr" ]; then
    FAILED_STAGE="verify_backup"
    fail_deploy "el respaldo no corresponde a los volúmenes persistentes reales configurados" "No continúes. Verifica POSTGRES_VOLUME/UPLOADS_VOLUME/PRIVATE_VOLUME y genera un respaldo de los volúmenes reales."
  fi
  local vol_file="$BACKUP_DIR/recovery/volumes.txt" vol
  for vol in "$expected_pg" "$expected_up" "$expected_pr"; do
    grep -qx -- "$vol" "$vol_file" 2>/dev/null || {
      FAILED_STAGE="verify_backup"
      fail_deploy "recovery/volumes.txt no contiene el volumen real $vol" "No continúes. Regenera el respaldo con los volúmenes persistentes reales."
    }
  done
  echo "Volúmenes respaldados confirmados: $expected_pg, $expected_up, $expected_pr"
  stage_ok
}

stage_preserve_images() {
  stage_begin "04" "Preservación de imágenes"
  state_write
  RECOVERY_TAG="rollback-$(safe_id "${TARGET_COMMIT}")-$(date -u +%Y%m%dT%H%M%SZ)"
  local backend_img="${OLD_BACKEND_IMAGE:-${INSTANCE}-backend:${PREVIOUS_TAG:-latest}}"
  local frontend_img="${OLD_FRONTEND_IMAGE:-${INSTANCE}-frontend:${PREVIOUS_TAG:-latest}}"
  docker image inspect "$backend_img" >/dev/null 2>&1 || { FAILED_STAGE="preserve"; fail_deploy "imagen backend actual no encontrada ($backend_img)" "No se modificaron servicios; revisa imágenes actuales con --status."; }
  docker image inspect "$frontend_img" >/dev/null 2>&1 || { FAILED_STAGE="preserve"; fail_deploy "imagen frontend actual no encontrada ($frontend_img)" "No se modificaron servicios; revisa imágenes actuales con --status."; }
  docker tag "$backend_img" "${INSTANCE}-backend:${RECOVERY_TAG}" || { FAILED_STAGE="preserve"; fail_deploy "no fue posible preservar imagen backend" "No se modificaron servicios; revisa espacio en Docker."; }
  docker tag "$frontend_img" "${INSTANCE}-frontend:${RECOVERY_TAG}" || { FAILED_STAGE="preserve"; fail_deploy "no fue posible preservar imagen frontend" "No se modificaron servicios; revisa espacio en Docker."; }
  RECOVERY_BACKEND_TAG="$RECOVERY_TAG"
  RECOVERY_FRONTEND_TAG="$RECOVERY_TAG"
  echo "Imágenes preservadas: backend=$backend_img frontend=$frontend_img -> tag recuperación ${RECOVERY_TAG}"

  mkdir -p "$PREVIOUS_COMPOSE_DIR"
  chmod 700 "$RELEASES_DIR" "$PREVIOUS_COMPOSE_DIR" 2>/dev/null || true
  local preserved=false
  if [ "$PREVIOUS_COMMIT" != "unknown" ] && git -C "$PROJECT_DIR" cat-file -e "${PREVIOUS_COMMIT}^{commit}" 2>/dev/null; then
    if git -C "$PROJECT_DIR" show "${PREVIOUS_COMMIT}:docker-compose.yml" > "$PREVIOUS_COMPOSE_FILE" 2>/dev/null && [ -s "$PREVIOUS_COMPOSE_FILE" ]; then
      preserved=true
    fi
  fi
  if [ "$preserved" != "true" ] && [ -f "$PROJECT_DIR/docker-compose.yml" ]; then
    cp "$PROJECT_DIR/docker-compose.yml" "$PREVIOUS_COMPOSE_FILE"
    preserved=true
  fi
  chmod 600 "$PREVIOUS_COMPOSE_FILE" 2>/dev/null || true
  {
    echo "previous_commit=$PREVIOUS_COMMIT"
    echo "previous_tag=$PREVIOUS_TAG"
    echo "saved_at_utc=$(now_utc)"
    echo "backend_image=$backend_img"
    echo "frontend_image=$frontend_img"
    echo "recovery_tag=$RECOVERY_TAG"
  } > "$PREVIOUS_COMPOSE_DIR/metadata.env"
  chmod 600 "$PREVIOUS_COMPOSE_DIR/metadata.env"
  echo "Compose de versión anterior preservado: $PREVIOUS_COMPOSE_FILE"
  state_write
  stage_ok
}

stage_build_backend() {
  stage_begin "05" "Build backend"
  state_write
  export UNYX_COMMERCE_IMAGE_TAG="$TARGET_TAG"
  compose build backend || {
    FAILED_STAGE="build_backend"; DEPLOY_STATE_STATUS="failed"; state_write
    fail_deploy "build backend falló" "Servicios anteriores siguen activos. Corrige el build y vuelve a ejecutar 'bash deploy.sh' (reanudará con el respaldo verificado) o mantén la versión actual."
  }
  stage_ok
}

stage_build_frontend() {
  stage_begin "06" "Build frontend"
  state_write
  export UNYX_COMMERCE_IMAGE_TAG="$TARGET_TAG"
  compose build frontend || {
    FAILED_STAGE="build_frontend"; DEPLOY_STATE_STATUS="failed"; state_write
    fail_deploy "build frontend falló" "Servicios anteriores siguen activos. Corrige el build y vuelve a ejecutar 'bash deploy.sh' (reanudará con el respaldo verificado)."
  }
  stage_ok
}

stage_migrations() {
  stage_begin "07" "Migraciones Prisma"
  state_write
  local db_wait="${DB_HEALTH_TIMEOUT_SECONDS:-60}" elapsed=0
  while [ "$elapsed" -le "$db_wait" ]; do
    [ "$(container_health "${INSTANCE}-db")" = "healthy" ] && break
    sleep "${HEALTH_POLL_SECONDS:-2}"
    elapsed=$((elapsed + ${HEALTH_POLL_SECONDS:-2}))
  done
  [ "$(container_health "${INSTANCE}-db")" = "healthy" ] || fail_deploy "PostgreSQL no está healthy para migrar" "Revisa ${INSTANCE}-db; no elimines volúmenes ni uses migrate reset."

  local migration_result="$STATE_DIR/migration-result.env"
  rm -f "$migration_result"
  export UNYX_COMMERCE_IMAGE_TAG="$TARGET_TAG"
  if ! CONFIRM_MIGRATION=APPLY SKIP_BACKUP=true KEEP_SERVICES_STOPPED=true STOP_APP_SERVICES=true \
       MIGRATION_RESULT_FILE="$migration_result" ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" \
       bash "$SCRIPTS_DIR/migrate.sh"; then
    MIGRATIONS_APPLIED="unknown"
    if [ -f "$migration_result" ]; then
      MIGRATIONS_APPLIED="$(sed -n 's/^APPLIED=//p' "$migration_result" | tail -n 1)"
      [ -n "$MIGRATIONS_APPLIED" ] || MIGRATIONS_APPLIED="unknown"
    fi
    FAILED_STAGE="migrations"; DEPLOY_STATE_STATUS="failed"; state_write
    capture_evidence || true
    fail_deploy "migraciones Prisma fallaron (estado: $MIGRATIONS_APPLIED)" "No se revirtieron migraciones. Backend/worker pueden quedar detenidos. Revisa el log, corrige y reintenta con 'bash deploy.sh' o restaura el respaldo en entorno aislado; no uses migrate reset."
  fi
  if [ -f "$migration_result" ]; then
    MIGRATIONS_APPLIED="$(sed -n 's/^APPLIED=//p' "$migration_result" | tail -n 1)"
    [ -n "$MIGRATIONS_APPLIED" ] || MIGRATIONS_APPLIED="no"
  else
    MIGRATIONS_APPLIED="no"
  fi
  echo "Migraciones: APPLIED=$MIGRATIONS_APPLIED (sin seed, sin reset, sin db push)"
  state_write
  stage_ok
}

stage_services() {
  stage_begin "08" "Actualización servicios"
  state_write
  export UNYX_COMMERCE_IMAGE_TAG="$TARGET_TAG"
  if ! compose up -d --no-deps backend worker frontend; then
    handle_startup_failure "no fue posible actualizar backend/worker/frontend"
  fi
  state_write
  stage_ok
}

stage_healthchecks() {
  stage_begin "09" "Healthchecks"
  state_write
  if ! wait_all_healthy "${HEALTH_TIMEOUT_SECONDS:-120}"; then
    handle_startup_failure "servicios no alcanzaron healthy en el tiempo configurado"
  fi
  echo "Contenedores (4/4) healthy OK"
  if ! verify_internal_health; then
    handle_startup_failure "healthchecks internos (API health/readiness o heartbeat worker) fallaron"
  fi
  echo "API health/readiness y worker heartbeat OK"
  stage_ok
}

stage_external() {
  stage_begin "10" "Verificación externa"
  state_write
  if ! verify_external_health; then
    handle_startup_failure "verificación HTTPS externa de frontend/API falló"
  fi
  stage_ok
}

finalize_success() {
  write_env_tag "$TARGET_TAG" || fail_deploy "no fue posible actualizar UNYX_COMMERCE_IMAGE_TAG en $ENV_FILE" "Servicios nuevos están healthy; actualiza el tag manualmente o revisa permisos del archivo de entorno."
  local tmp="$PROJECT_DIR/.deployed-version.tmp.$$"
  {
    echo "deployed_at_utc=$(now_utc)"
    echo "commit=$TARGET_COMMIT"
    echo "previous_commit=$PREVIOUS_COMMIT"
    echo "branch=$(git -C "$PROJECT_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
    echo "image_tag=$TARGET_TAG"
    echo "previous_image_tag=$PREVIOUS_TAG"
    echo "backup_dir=$BACKUP_DIR"
    echo "previous_compose_dir=$PREVIOUS_COMPOSE_DIR"
    echo "recovery_tag=$RECOVERY_TAG"
    echo "migrations_applied=$MIGRATIONS_APPLIED"
    echo "app_env=${APP_ENV:-unknown}"
    echo "instance=$INSTANCE"
    echo "deploy_log=$LOG_FILE"
  } > "$tmp"
  chmod 600 "$tmp" 2>/dev/null || true
  mv -f "$tmp" "$PROJECT_DIR/.deployed-version"
  chmod 600 "$PROJECT_DIR/.deployed-version" 2>/dev/null || true
  cp "$INPROGRESS_FILE" "$LAST_DEPLOY_FILE" 2>/dev/null || true
  if [ -f "$LAST_DEPLOY_FILE" ]; then
    sed -i "s/^STATUS=.*/STATUS=success/" "$LAST_DEPLOY_FILE" 2>/dev/null || true
    chmod 600 "$LAST_DEPLOY_FILE" 2>/dev/null || true
  fi
  rm -f "$INPROGRESS_FILE" "$STATE_DIR/migration-result.env"
  compose ps || true
  echo ""
  echo "DEPLOY COMPLETADO"
  echo "========================================"
  echo "Commit: $TARGET_COMMIT · Tag: $TARGET_TAG"
  echo "Versión anterior preservada: commit=${PREVIOUS_COMMIT:-unknown} tag=${PREVIOUS_TAG:-unknown} compose=$PREVIOUS_COMPOSE_FILE"
  echo "Respaldo: $BACKUP_DIR"
  echo "Log: $LOG_FILE"
}

# --- Flujo principal ----------------------------------------------------------
main_deploy() {
  DEPLOY_STARTED_AT="$(now_utc)"
  DEPLOY_START_EPOCH="$(date +%s)"
  mkdir -p "$STATE_DIR" "$LOG_DIR"
  chmod 700 "$STATE_DIR" "$LOG_DIR" 2>/dev/null || true
  local pre_commit
  pre_commit="$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
  LOG_FILE="$LOG_DIR/deploy_$(date -u +%Y%m%dT%H%M%SZ)_$(safe_id "$pre_commit").log"
  : > "$LOG_FILE"
  chmod 600 "$LOG_FILE" 2>/dev/null || true
  exec > >(tee -a "$LOG_FILE") 2>&1

  echo "UNYX COMMERCE — DEPLOY"
  echo "========================================"
  echo "Inicio UTC: $DEPLOY_STARTED_AT"
  echo "Proyecto: $PROJECT_DIR"
  echo "Archivo de entorno: $ENV_FILE"

  if ! command -v flock >/dev/null 2>&1; then
    fail_deploy "falta flock para bloquear despliegues simultáneos" "Instala util-linux (flock) en el host."
  fi
  exec 9>"$LOCK_FILE"
  chmod 600 "$LOCK_FILE" 2>/dev/null || true
  if ! flock -n 9; then
    fail_deploy "ya existe otro despliegue en ejecución (lock $LOCK_FILE)" "Espera a que termine el despliegue en curso; revisa 'bash deploy.sh --status'."
  fi

  # Estado incompleto previo: decidir reanudación segura o bloqueo.
  if [ -f "$INPROGRESS_FILE" ]; then
    local s_commit s_status s_stage s_failed s_tag s_backup s_migr s_prev_commit s_prev_tag s_prev_compose
    local s_recovery_backend s_recovery_frontend
    s_commit="$(state_get TARGET_COMMIT)"
    s_status="$(state_get STATUS)"
    s_stage="$(state_get STAGE)"
    s_failed="$(state_get FAILED_STAGE)"
    s_tag="$(state_get TARGET_TAG)"
    s_backup="$(state_get BACKUP_DIR)"
    s_migr="$(state_get MIGRATIONS_APPLIED)"
    s_prev_commit="$(state_get PREVIOUS_COMMIT)"
    s_prev_tag="$(state_get PREVIOUS_TAG)"
    s_prev_compose="$(state_get PREVIOUS_COMPOSE_DIR)"
    s_recovery_backend="$(state_get RECOVERY_BACKEND_TAG)"
    s_recovery_frontend="$(state_get RECOVERY_FRONTEND_TAG)"
    local current_commit
    current_commit="$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
    if [ "$current_commit" != "$s_commit" ]; then
      fail_deploy "existe un despliegue incompleto del commit ${s_commit:-unknown} y el repo está en ${current_commit}" "Ejecuta 'bash deploy.sh --status'; resuelve el despliegue incompleto o restaura la versión anterior antes de desplegar otro commit."
    fi
    local s_stage_num
    s_stage_num=$((10#${s_stage:-0}))
    if [ "$s_status" = "in_progress" ] && [ "$s_stage_num" -ge 7 ]; then
      # Si el proceso se interrumpió cuando la versión objetivo ya estaba arriba y saludable,
      # se completa el registro sin recrear contenedores ni tocar datos.
      load_env_file "$ENV_FILE" >/dev/null 2>&1 || true
      INSTANCE="${INSTANCE_NAME:-unyx-commerce}"
      if target_images_running "$s_tag" && all_containers_healthy && verify_internal_health && verify_external_health; then
        RESUME_FROM_STATE="true"
        LATE_FINALIZE_RESUME="true"
        RESUME_TARGET_TAG="$s_tag"
        RESUME_BACKUP_DIR="$s_backup"
        RESUME_PREVIOUS_COMMIT="$s_prev_commit"
        RESUME_PREVIOUS_TAG="$s_prev_tag"
        RESUME_PREVIOUS_COMPOSE_DIR="$s_prev_compose"
        RESUME_MIGRATIONS_APPLIED="${s_migr:-unknown}"
        RESUME_RECOVERY_BACKEND_TAG="$s_recovery_backend"
        RESUME_RECOVERY_FRONTEND_TAG="$s_recovery_frontend"
        echo "Despliegue incompleto detectado en etapa ${s_stage}, pero la versión objetivo ya está desplegada y saludable; se completará el registro de forma segura."
      else
        fail_deploy "existe un despliegue incompleto en etapa ${s_stage} que requiere recuperación" "Ejecuta 'bash deploy.sh --status'; si hay migraciones aplicadas no reinicies a ciegas. Sigue las instrucciones de recuperación del log."
      fi
    else
      case "${s_failed:-}" in
        ""|backup|verify_backup|preserve|build_backend|build_frontend)
          if [ "$s_status" = "failed" ] && [ "$s_stage_num" -ge 7 ]; then
            fail_deploy "el despliegue anterior falló en etapa ${s_stage}; no se reanuda automáticamente por seguridad" "Revisa 'bash deploy.sh --status', el log y las evidencias; corrige la causa y aplica recuperación o reintento seguro."
          fi
          RESUME_FROM_STATE="true"
          RESUME_TARGET_TAG="$s_tag"
          RESUME_BACKUP_DIR="$s_backup"
          RESUME_PREVIOUS_COMMIT="$s_prev_commit"
          RESUME_PREVIOUS_TAG="$s_prev_tag"
          RESUME_PREVIOUS_COMPOSE_DIR="$s_prev_compose"
          RESUME_MIGRATIONS_APPLIED="${s_migr:-no}"
          RESUME_RECOVERY_BACKEND_TAG="$s_recovery_backend"
          RESUME_RECOVERY_FRONTEND_TAG="$s_recovery_frontend"
          RESUME_PREVIOUS_FAILED_STAGE="${s_failed:-}"
          echo "Despliegue incompleto detectado en etapa temprana (${s_stage:-?}); se reanudará de forma segura con tag ${s_tag:-nuevo}."
          ;;
        *)
          fail_deploy "el despliegue anterior falló en '${s_failed}' (etapa ${s_stage:-?})" "Ejecuta 'bash deploy.sh --status'; revisa el log/evidencias; no se reanuda automáticamente después de migraciones/arranque."
          ;;
      esac
    fi
  fi

  stage_preflight

  if [ "$RESUME_FROM_STATE" = "true" ]; then
    [ -n "$RESUME_TARGET_TAG" ] && TARGET_TAG="$RESUME_TARGET_TAG"
    [ -n "$RESUME_BACKUP_DIR" ] && BACKUP_DIR="$RESUME_BACKUP_DIR"
    [ -n "$RESUME_PREVIOUS_COMMIT" ] && PREVIOUS_COMMIT="$RESUME_PREVIOUS_COMMIT"
    [ -n "$RESUME_PREVIOUS_TAG" ] && PREVIOUS_TAG="$RESUME_PREVIOUS_TAG"
    if [ -n "$RESUME_PREVIOUS_COMPOSE_DIR" ]; then
      PREVIOUS_COMPOSE_DIR="$RESUME_PREVIOUS_COMPOSE_DIR"
      PREVIOUS_COMPOSE_FILE="$PREVIOUS_COMPOSE_DIR/docker-compose.yml"
    fi
    [ -n "$RESUME_MIGRATIONS_APPLIED" ] && MIGRATIONS_APPLIED="$RESUME_MIGRATIONS_APPLIED"
    [ -n "$RESUME_RECOVERY_BACKEND_TAG" ] && RECOVERY_BACKEND_TAG="$RESUME_RECOVERY_BACKEND_TAG"
    [ -n "$RESUME_RECOVERY_FRONTEND_TAG" ] && RECOVERY_FRONTEND_TAG="$RESUME_RECOVERY_FRONTEND_TAG"
    FAILED_STAGE=""
  fi

  echo ""
  echo "UNYX COMMERCE — DEPLOY"
  echo "========================================"
  echo "Entorno: $ENV_LABEL"
  echo "Versión anterior: ${PREVIOUS_COMMIT:-unknown} (tag: ${PREVIOUS_TAG:-unknown})"
  echo "Nueva versión: $TARGET_COMMIT"
  echo ""

  if [ "$LATE_FINALIZE_RESUME" = "true" ]; then
    [ -n "$RECOVERY_TAG" ] || RECOVERY_TAG="$RECOVERY_BACKEND_TAG"
    echo "Reanudación segura: la versión objetivo ya está desplegada y healthy; se registra sin recrear servicios."
    finalize_success
    finish_log "success_resume"
    exit 0
  fi

  # Si el commit objetivo ya está desplegado, comprobar salud y salir sin cambios.
  if [ "$RESUME_FROM_STATE" != "true" ] && [ "$TARGET_COMMIT" = "$PREVIOUS_COMMIT" ] && all_containers_healthy; then
    if verify_internal_health && verify_external_health; then
      echo "No hay cambios pendientes: la versión $TARGET_COMMIT ya está desplegada, healthy y verificada."
      finish_log "success_noop"
      exit 0
    fi
    fail_deploy "la versión $TARGET_COMMIT ya está desplegada pero falló la verificación de salud" "Revisa 'bash deploy.sh --status' y logs; no se recrearon servicios para no empeorar el estado."
  fi
  if [ "$RESUME_FROM_STATE" != "true" ] && [ "$TARGET_COMMIT" = "$PREVIOUS_COMMIT" ]; then
    fail_deploy "la versión $TARGET_COMMIT figura desplegada pero no todos los contenedores están healthy" "Ejecuta 'bash deploy.sh --status' y revisa logs de contenedores; no se modificó nada."
  fi

  if [ "$RESUME_FROM_STATE" != "true" ]; then
    TARGET_TAG="rel-$(safe_id "$TARGET_COMMIT")-$(date -u +%Y%m%dT%H%M%SZ)"
    FAILED_STAGE=""
  fi
  [ -n "$TARGET_TAG" ] || TARGET_TAG="rel-$(safe_id "$TARGET_COMMIT")-$(date -u +%Y%m%dT%H%M%SZ)"

  DEPLOY_STATE_STATUS="in_progress"
  CURRENT_STAGE_NUM="01"
  state_write

  stage_backup
  stage_verify_backup
  stage_preserve_images
  stage_build_backend
  stage_build_frontend
  stage_migrations
  stage_services
  stage_healthchecks
  stage_external
  finalize_success
  finish_log "success"
  exit 0
}

on_exit() {
  local rc=$?
  trap - EXIT
  if [ "$MODE" = "deploy" ] && [ "$RESULT_WRITTEN" != "true" ]; then
    capture_evidence || true
    finish_log "failed"
    if [ "$rc" -ne 0 ]; then
      echo "ERROR: despliegue interrumpido inesperadamente (código $rc, etapa ${CURRENT_STAGE_NUM:-00})." >&2
    fi
  fi
  exit "$rc"
}
trap on_exit EXIT

case "$MODE" in
  deploy) main_deploy ;;
  check) run_check ;;
  status) run_status ;;
  *) echo "ERROR: modo inválido" >&2; exit 2 ;;
esac
