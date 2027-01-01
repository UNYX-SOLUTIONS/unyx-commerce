#!/usr/bin/env bash
# Aplica migraciones Prisma de forma controlada con manejo correcto de migraciones pendientes.
# - `prisma migrate status` devuelve código 1 cuando hay migraciones pendientes; NO es un error real.
# - Distingue pendientes de errores de conexión/divergencia/fallo.
# - Coordina detención temporal de backend/worker solo si hay pendientes.
# - No ejecuta seed, bootstrap, migrate reset ni db push.
# Uso standalone: ENV_FILE=/docker/unyx-commerce/.env.staging CONFIRM_MIGRATION=APPLY \
#                   bash infrastructure/scripts/migrate.sh
# Uso desde deploy.sh: SKIP_BACKUP=true KEEP_SERVICES_STOPPED=true CONFIRM_MIGRATION=APPLY ...

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$SCRIPT_DIR/_env.sh"

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
SKIP_BACKUP="${SKIP_BACKUP:-false}"
KEEP_SERVICES_STOPPED="${KEEP_SERVICES_STOPPED:-false}"
STOP_APP_SERVICES="${STOP_APP_SERVICES:-true}"
MIGRATION_RESULT_FILE="${MIGRATION_RESULT_FILE:-}"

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
    } > "$MIGRATION_RESULT_FILE"
    chmod 600 "$MIGRATION_RESULT_FILE"
  fi
}

cd "$PROJECT_DIR" || fail "no existe PROJECT_DIR=$PROJECT_DIR"
[ -f "$ENV_FILE" ] || fail "$ENV_FILE not found"
[ "${CONFIRM_MIGRATION:-}" = "APPLY" ] || fail "migración no confirmada. Ejecuta con CONFIRM_MIGRATION=APPLY"

bash "$SCRIPT_DIR/validate-env.sh" "$ENV_FILE" vps || fail "configuración de entorno inválida"
load_env_file "$ENV_FILE" || fail "no fue posible leer $ENV_FILE de forma segura"

INSTANCE="${INSTANCE_NAME:-unyx-commerce}"
compose() { docker compose --env-file "$ENV_FILE" "$@"; }
PRISMA_CMD=(node apps/backend/node_modules/prisma/build/index.js)

echo "========================================"
echo "UNYX Commerce Prisma Migration"
echo "========================================"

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

echo "[2/4] Estado actual de migraciones..."
set +e
classify_status
CLASSIFY_RC=$?
set -e
case "$CLASSIFY_RC" in
  0)
    echo "Schema actualizado: no hay migraciones pendientes."
    echo "Migraciones: 0 pendientes."
    write_migration_result "no" "no" "up_to_date"
    exit 0
    ;; 
  10)
    echo "Migraciones pendientes detectadas (código de status 1 esperado por Prisma)."
    ;;
  20)
    fail "error de conexión a PostgreSQL durante migrate status; no se modificó el esquema"
    ;;
  21)
    fail "divergencia/migración fallida detectada; requiere revisión manual antes de continuar"
    ;;
  *)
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

echo "[3/4] Aplicando migraciones pendientes..."
if ! compose run --rm --no-deps backend "${PRISMA_CMD[@]}" migrate deploy --schema apps/backend/prisma/schema.prisma; then
  write_migration_result "yes" "unknown" "deploy_failed"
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
  write_migration_result "yes" "yes" "post_status_failed"
  echo "ERROR: estado posterior inválido tras migrate deploy (código $POST_RC)." >&2
  exit 1
fi

write_migration_result "yes" "yes" "applied"
restore_services_if_needed
echo "Migraciones aplicadas correctamente (sin seed ni reset)."
