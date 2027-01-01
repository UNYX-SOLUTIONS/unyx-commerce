#!/usr/bin/env bash
# Aplica migraciones Prisma de forma controlada con selección determinista de imagen
# y validación de consistencia de tres fuentes (repositorio, imagen objetivo, PostgreSQL).
# - `prisma migrate status` devuelve código 1 cuando hay migraciones pendientes; NO es un error real.
# - Distingue pendientes de errores de conexión/divergencia/fallo.
# - Todas las operaciones usan explícitamente la imagen objetivo (no puede sobrescribirse al cargar .env).
# - Coordina detención temporal de backend/worker solo si hay pendientes.
# - No ejecuta seed, bootstrap, migrate reset ni db push.
# Uso standalone: ENV_FILE=/docker/unyx-commerce/.env.staging CONFIRM_MIGRATION=APPLY \
#                   [MIGRATION_IMAGE_TAG=rel-...] bash infrastructure/scripts/migrate.sh
# Uso desde deploy.sh: SKIP_BACKUP=true KEEP_SERVICES_STOPPED=true CONFIRM_MIGRATION=APPLY \
#                   MIGRATION_IMAGE_TAG=<tag-objetivo> ...

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
. "$SCRIPT_DIR/_env.sh"
# shellcheck source=/dev/null
. "$SCRIPT_DIR/_migrations.sh"

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
SKIP_BACKUP="${SKIP_BACKUP:-false}"
KEEP_SERVICES_STOPPED="${KEEP_SERVICES_STOPPED:-false}"
STOP_APP_SERVICES="${STOP_APP_SERVICES:-true}"
MIGRATION_RESULT_FILE="${MIGRATION_RESULT_FILE:-}"

# Captura explícita ANTES de load_env_file: el tag objetivo no puede ser sobrescrito
# por el UNYX_COMMERCE_IMAGE_TAG antiguo del archivo de entorno.
REQUESTED_IMAGE_TAG="${MIGRATION_IMAGE_TAG:-${UNYX_COMMERCE_IMAGE_TAG:-}}"
IMAGE_TAG=""
INSTANCE=""
IMAGE_REF=""
MIGRATION_TMP_DIR=""
RESULT_STATE=""
RESULT_REPO_COUNT=""
RESULT_IMAGE_COUNT=""
RESULT_APPLIED_COUNT=""
RESULT_PENDING_NAMES=""

cleanup() {
  if [ -n "$MIGRATION_TMP_DIR" ] && [ -d "$MIGRATION_TMP_DIR" ]; then
    rm -rf "$MIGRATION_TMP_DIR"
  fi
}
trap cleanup EXIT

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

write_migration_result() {
  local pending="$1" applied="$2" result="$3"
  if [ -n "$MIGRATION_RESULT_FILE" ]; then
    mkdir -p "$(dirname "$MIGRATION_RESULT_FILE")"
    {
      echo "PENDING_BEFORE=$pending"
      echo "APPLIED=$applied"
      echo "RESULT=$result"
      echo "STATE=${RESULT_STATE:-UNVERIFIED}"
      echo "TARGET_TAG=${IMAGE_TAG:-}"
      echo "EXPECTED_COUNT=${RESULT_REPO_COUNT:-}"
      echo "IMAGE_COUNT=${RESULT_IMAGE_COUNT:-}"
      echo "APPLIED_COUNT=${RESULT_APPLIED_COUNT:-}"
      echo "PENDING_AFTER=${4:-$pending}"
      echo "PENDING_NAMES=${RESULT_PENDING_NAMES:-}"
    } > "$MIGRATION_RESULT_FILE"
    chmod 600 "$MIGRATION_RESULT_FILE"
  fi
}

load_eval_values() {
  local file="$1"
  RESULT_STATE="$(sed -n 's/^STATE=//p' "$file" | tail -n 1)"
  RESULT_REPO_COUNT="$(sed -n 's/^REPO_COUNT=//p' "$file" | tail -n 1)"
  RESULT_IMAGE_COUNT="$(sed -n 's/^IMAGE_COUNT=//p' "$file" | tail -n 1)"
  RESULT_APPLIED_COUNT="$(sed -n 's/^APPLIED_COUNT=//p' "$file" | tail -n 1)"
  RESULT_PENDING_NAMES="$(sed -n 's/^PENDING_NAMES=//p' "$file" | tail -n 1)"
}

print_eval_details() {
  local file="$1"
  local key value
  migration_print_summary "$file"
  for key in REPO_COUNT IMAGE_COUNT IMAGE_AVAILABLE DB_AVAILABLE APPLIED_COUNT PENDING_COUNT PENDING_NAMES IMAGE_MISSING_NAMES IMAGE_EXTRA_NAMES IMAGE_CHECKSUM_MISMATCH DB_UNKNOWN_NAMES DB_CHECKSUM_MISMATCH DB_DUPLICATE_NAMES FAILED_NAMES ROLLED_BACK_NAMES ORDER_ISSUES; do
    value="$(sed -n "s/^${key}=//p" "$file" | tail -n 1)"
    if [ -n "$value" ]; then echo "  ${key}=${value}"; fi
  done
}

cd "$PROJECT_DIR" || fail "no existe PROJECT_DIR=$PROJECT_DIR"
[ -f "$ENV_FILE" ] || fail "$ENV_FILE not found"
[ "${CONFIRM_MIGRATION:-}" = "APPLY" ] || fail "migración no confirmada. Ejecuta con CONFIRM_MIGRATION=APPLY"

bash "$SCRIPT_DIR/validate-env.sh" "$ENV_FILE" vps || fail "configuración de entorno inválida"
load_env_file "$ENV_FILE" || fail "no fue posible leer $ENV_FILE de forma segura"

# Restaura el tag explícito solicitado por el operador/deploy.sh tras cargar el .env.
if [ -n "$REQUESTED_IMAGE_TAG" ]; then
  export MIGRATION_IMAGE_TAG="$REQUESTED_IMAGE_TAG"
  export UNYX_COMMERCE_IMAGE_TAG="$REQUESTED_IMAGE_TAG"
else
  REQUESTED_IMAGE_TAG="${UNYX_COMMERCE_IMAGE_TAG:-}"
fi
IMAGE_TAG="${MIGRATION_IMAGE_TAG:-${UNYX_COMMERCE_IMAGE_TAG:-}}"
INSTANCE="${INSTANCE_NAME:-unyx-commerce}"
IMAGE_REF="${INSTANCE}-backend:${IMAGE_TAG}"
PRISMA_CMD=(node apps/backend/node_modules/prisma/build/index.js)

# Todas las operaciones de migración pasan el tag explícito al entorno de Compose.
compose() { UNYX_COMMERCE_IMAGE_TAG="$IMAGE_TAG" docker compose --env-file "$ENV_FILE" "$@"; }

echo "========================================"
echo "UNYX Commerce Prisma Migration"
echo "========================================"
echo "Imagen objetivo de migraciones: ${IMAGE_REF:-<sin tag>}"
echo "Proyecto: $PROJECT_DIR"

if [ -z "$IMAGE_TAG" ]; then
  RESULT_STATE="UNVERIFIED"
  write_migration_result "unknown" "no" "image_tag_missing"
  fail "no hay tag de imagen objetivo; define MIGRATION_IMAGE_TAG o UNYX_COMMERCE_IMAGE_TAG"
fi

if ! migration_validate_target_image "$INSTANCE" "$IMAGE_TAG" "$ENV_FILE"; then
  RESULT_STATE="IMAGE_MISMATCH"
  write_migration_result "unknown" "no" "image_validation_failed"
  fail "la imagen objetivo/efectiva no es válida para migrar; no se ejecutó ninguna migración"
fi

if [ "$SKIP_BACKUP" != "true" ]; then
  echo "[1/4] Respaldo completo previo..."
  ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash "$SCRIPT_DIR/backup-full.sh" \
    || fail "respaldo previo falló; no se ejecutan migraciones"
else
  echo "[1/4] Respaldo omitido (gestionado por deploy.sh con verificación previa)."
fi

# Ejecuta migrate status capturando salida y código. Prisma devuelve 1 si hay pendientes.
STATUS_OUT=""
STATUS_RC=0
classify_status() {
  STATUS_OUT=""
  STATUS_RC=0
  STATUS_OUT="$(compose run --rm --no-deps backend "${PRISMA_CMD[@]}" migrate status --schema apps/backend/prisma/schema.prisma 2>&1)" || STATUS_RC=$?
  printf '%s\n' "$STATUS_OUT"
  if [ "$STATUS_RC" -eq 0 ]; then
    if printf '%s' "$STATUS_OUT" | grep -qiE 'not yet been applied|migrations have not yet been applied'; then
      return 10
    fi
    return 0
  fi
  if printf '%s' "$STATUS_OUT" | grep -qiE 'Following migrations have not yet been applied|migration\(s\) have not yet been applied|not yet been applied'; then
    return 10
  fi
  if printf '%s' "$STATUS_OUT" | grep -qiE 'P1001|P1000|P1002|P1017|Can.t reach database server|Connection refused|ECONNREFUSED|timeout expired'; then
    echo "ERROR: no se pudo conectar a PostgreSQL durante migrate status." >&2
    return 20
  fi
  if printf '%s' "$STATUS_OUT" | grep -qiE 'drift detected|diverg|failed migration|migration.*failed|P3009|P3018|schema.*modified|migration history'; then
    echo "ERROR: divergencia o migración fallida detectada por Prisma; no se ejecuta deploy." >&2
    return 21
  fi
  echo "ERROR: prisma migrate status falló con código $STATUS_RC (no es una migración pendiente reconocida)." >&2
  return 22
}

echo "[2/4] Validando consistencia de migraciones (repositorio, imagen objetivo y PostgreSQL)..."
MIGRATION_TMP_DIR="$(mktemp -d)"
REPO_FILE="$MIGRATION_TMP_DIR/repo_migrations.txt"
IMAGE_FILE="$MIGRATION_TMP_DIR/image_migrations.txt"
DB_FILE="$MIGRATION_TMP_DIR/db_migrations_before.txt"
DB_AFTER_FILE="$MIGRATION_TMP_DIR/db_migrations_after.txt"
EVAL_BEFORE="$MIGRATION_TMP_DIR/eval_before.env"
EVAL_AFTER="$MIGRATION_TMP_DIR/eval_after.env"

if ! migration_repo_inventory "$PROJECT_DIR/apps/backend/prisma/migrations" > "$REPO_FILE" || [ ! -s "$REPO_FILE" ]; then
  RESULT_STATE="UNVERIFIED"
  write_migration_result "unknown" "no" "repo_inventory_failed"
  fail "no fue posible leer las migraciones del repositorio objetivo"
fi
if ! migration_image_inventory "$IMAGE_REF" > "$IMAGE_FILE" || [ ! -s "$IMAGE_FILE" ]; then
  RESULT_STATE="UNVERIFIED"
  write_migration_result "unknown" "no" "image_inventory_failed"
  fail "no fue posible inspeccionar las migraciones incluidas en la imagen objetivo $IMAGE_REF"
fi
if ! migration_db_inventory "${INSTANCE}-db" > "$DB_FILE"; then
  RESULT_STATE="UNVERIFIED"
  write_migration_result "unknown" "no" "db_unreachable"
  fail "no fue posible conectar/leer PostgreSQL para validar el historial de migraciones; no se modificó el esquema"
fi

migration_evaluate "$REPO_FILE" "$IMAGE_FILE" "yes" "$DB_FILE" "yes" > "$EVAL_BEFORE"
load_eval_values "$EVAL_BEFORE"
PRE_STATE="$RESULT_STATE"
print_eval_details "$EVAL_BEFORE"
case "$PRE_STATE" in
  PENDING_MIGRATIONS)
    echo "Migraciones pendientes detectadas (repositorio e imagen coinciden; PostgreSQL está detrás)."
    ;;
  CONSISTENT)
    echo "Repositorio, imagen objetivo y PostgreSQL son consistentes."
    ;;
  IMAGE_MISMATCH)
    write_migration_result "unknown" "no" "image_mismatch" "no"
    fail "IMAGE_MISMATCH: las migraciones del repositorio objetivo no coinciden con las incluidas en la imagen $IMAGE_REF; se aborta antes de migrar"
    ;;
  MIGRATION_FAILED)
    write_migration_result "unknown" "no" "migration_failed_history" "no"
    fail "MIGRATION_FAILED: el historial de PostgreSQL contiene migraciones fallidas o revertidas; requiere revisión manual sin migrate reset"
    ;;
  SCHEMA_INCONSISTENT)
    write_migration_result "unknown" "no" "schema_inconsistent_before" "no"
    fail "SCHEMA_INCONSISTENT: el historial de PostgreSQL diverge del repositorio/imagen (checksums, nombres o inconsistencias); se aborta sin modificar el esquema"
    ;;
  *)
    write_migration_result "unknown" "no" "unverified_before" "no"
    fail "UNVERIFIED: no fue posible determinar un estado de migraciones válido; no se aplicó nada"
    ;;
esac

echo "[2/4] Ejecutando prisma migrate status sobre la imagen objetivo..."
set +e
classify_status
CLASSIFY_RC=$?
set -e
case "$CLASSIFY_RC" in
  0)
    if [ "$PRE_STATE" = "PENDING_MIGRATIONS" ]; then
      write_migration_result "yes" "no" "status_inconsistent" "yes"
      fail "inconsistencia detectada: el inventario indica migraciones pendientes pero prisma migrate status las considera aplicadas"
    fi
    echo "Schema actualizado: no hay migraciones pendientes."
    echo "Migraciones: ${RESULT_APPLIED_COUNT:-0}/${RESULT_REPO_COUNT:-0} aplicadas; 0 pendientes."
    write_migration_result "no" "no" "up_to_date" "no"
    exit 0
    ;;
  10)
    if [ "$PRE_STATE" = "CONSISTENT" ]; then
      write_migration_result "no" "no" "status_inconsistent" "yes"
      fail "inconsistencia detectada: el inventario no muestra pendientes pero prisma migrate status informó migraciones pendientes"
    fi
    echo "Migraciones pendientes confirmadas por prisma migrate status (código 1 esperado por Prisma)."
    ;;
  20)
    write_migration_result "yes" "no" "connection_error" "yes"
    fail "error de conexión a PostgreSQL durante migrate status; no se modificó el esquema"
    ;;
  21)
    write_migration_result "unknown" "no" "divergent_history" "no"
    fail "divergencia/migración fallida detectada; requiere revisión manual antes de continuar"
    ;;
  *)
    write_migration_result "unknown" "no" "status_error" "unknown"
    fail "migrate status devolvió un error no reconocido; no se aplicó nada"
    ;;
esac

STOPPED_SERVICES=""
stop_app_services() {
  [ "$STOP_APP_SERVICES" = "true" ] || return 0
  for cname in "${INSTANCE}-backend" "${INSTANCE}-worker"; do
    if docker ps --format '{{.Names}}' | grep -qx "$cname"; then
      docker stop "$cname" >/dev/null || return 1
      STOPPED_SERVICES="$STOPPED_SERVICES $cname"
    fi
  done
}

restore_services_if_needed() {
  if [ "$KEEP_SERVICES_STOPPED" != "true" ] && [ -n "$STOPPED_SERVICES" ]; then
    echo "Reiniciando servicios detenidos temporalmente para migración (modo standalone)..."
    compose up -d backend worker || echo "ADVERTENCIA: no fue posible reiniciar backend/worker; revisa logs." >&2
  fi
}

echo "[3/4] Deteniendo temporalmente backend y worker por migraciones pendientes..."
stop_app_services || fail "no fue posible detener backend/worker para migrar"

echo "[3/4] Aplicando migraciones pendientes con la imagen objetivo ($IMAGE_REF)..."
if ! compose run --rm --no-deps backend "${PRISMA_CMD[@]}" migrate deploy --schema apps/backend/prisma/schema.prisma; then
  write_migration_result "yes" "unknown" "deploy_failed" "unknown"
  echo "ERROR: prisma migrate deploy falló. Las migraciones NO se revierten automáticamente." >&2
  echo "RECUPERACIÓN: backend/worker permanecen detenidos si estaban activos; revisa logs y aplica corrección manual. No uses migrate reset." >&2
  exit 1
fi

echo "[4/4] Verificando estado posterior..."
set +e
classify_status
POST_RC=$?
set -e
if [ "$POST_RC" -ne 0 ]; then
  write_migration_result "yes" "unknown" "post_status_failed" "unknown"
  echo "ERROR: prisma migrate status posterior inválido (código $POST_RC) sobre la imagen objetivo." >&2
  exit 1
fi

if ! migration_db_inventory "${INSTANCE}-db" > "$DB_AFTER_FILE"; then
  write_migration_result "yes" "unknown" "post_db_unreachable" "unknown"
  fail "no fue posible releer PostgreSQL para verificar las migraciones aplicadas"
fi
migration_evaluate "$REPO_FILE" "$IMAGE_FILE" "yes" "$DB_AFTER_FILE" "yes" > "$EVAL_AFTER"
load_eval_values "$EVAL_AFTER"
POST_STATE="$RESULT_STATE"
if [ "$POST_STATE" != "CONSISTENT" ]; then
  print_eval_details "$EVAL_AFTER"
  write_migration_result "yes" "unknown" "post_verification_inconsistent" "unknown"
  fail "verificación posterior inconsistente (estado $POST_STATE): repositorio, imagen y PostgreSQL no coinciden; el despliegue no se registra como exitoso"
fi
if [ "${RESULT_PENDING_NAMES:-}" != "" ]; then
  write_migration_result "yes" "unknown" "post_pending_remaining" "yes"
  fail "quedan migraciones pendientes tras migrate deploy: $RESULT_PENDING_NAMES"
fi

echo "Verificación posterior consistente: ${RESULT_APPLIED_COUNT:-?}/${RESULT_REPO_COUNT:-?} migraciones aplicadas, 0 pendientes, imagen y repositorio coinciden."
write_migration_result "yes" "yes" "applied" "no"
restore_services_if_needed
echo "Migraciones aplicadas correctamente (sin seed ni reset)."
