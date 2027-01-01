#!/usr/bin/env bash
# =============================================================================
# Pruebas automatizadas de deploy.sh y migrate.sh con Docker/git/curl/flock simulados.
# No requieren Docker real ni tocan VPS/DNS/Traefik/volúmenes.
# Ejecutar: bash infrastructure/scripts/tests/deploy-scripts.test.sh
# En Windows: node infrastructure/scripts/tests/run-deploy-tests.mjs
# =============================================================================
set -euo pipefail

TEST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$TEST_DIR/../../.." && pwd)"
WORK_ROOT="$(mktemp -d)"
MOCKS_DIR="$WORK_ROOT/mocks"
mkdir -p "$MOCKS_DIR"
PASS_COUNT=0
FAIL_COUNT=0
CURRENT_TEST=""
TEST_FAILED=0
FAILED_TESTS=()

cleanup() { rm -rf "$WORK_ROOT"; }
trap cleanup EXIT

# ------------------------------- Mocks ---------------------------------------
cat > "$MOCKS_DIR/git" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
echo "git $*" >> "${MOCK_STATE_DIR}/git.log"
if [ "${1:-}" = "-C" ]; then shift 2; fi
case "${1:-}" in
  rev-parse)
    if [ "${2:-}" = "--short" ]; then echo "${MOCK_TARGET_COMMIT:-target123}"; else echo "${MOCK_BRANCH_OR_COMMIT:-main}"; fi ;;
  status) exit 0 ;;
  show)
    if [ "${MOCK_FAIL_OLD_COMPOSE:-0}" = "1" ]; then exit 1; fi
    cat "${MOCK_COMPOSE_SOURCE:-/dev/null}" ;;
  cat-file) exit 0 ;;
  *) exit 0 ;;
esac
MOCK
chmod +x "$MOCKS_DIR/git"

cat > "$MOCKS_DIR/flock" <<'MOCK'
#!/usr/bin/env bash
echo "flock $*" >> "${MOCK_STATE_DIR}/flock.log"
if [ "${MOCK_FLOCK_FAIL:-0}" = "1" ]; then exit 1; fi
exit 0
MOCK
chmod +x "$MOCKS_DIR/flock"

cat > "$MOCKS_DIR/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
echo "curl $*" >> "${MOCK_STATE_DIR}/curl.log"
if [ "${MOCK_FAIL_EXTERNAL:-0}" = "1" ]; then exit 22; fi
if [ "${MOCK_FAIL_EXTERNAL_API:-0}" = "1" ]; then
  case "$*" in *api.*) exit 22 ;; esac
fi
printf '{"ok":true}\n'
exit 0
MOCK
chmod +x "$MOCKS_DIR/curl"

cat > "$MOCKS_DIR/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
STATE="${MOCK_STATE_DIR}"
mkdir -p "$STATE"
echo "docker $*" >> "$STATE/docker.log"
log() { echo "$*" >> "$STATE/docker.log"; }
sanitize() { printf '%s' "$1" | tr '/:' '__' | tr -c 'A-Za-z0-9._-' '_'; }
health_file() { echo "$STATE/health_$1"; }
image_marker() { echo "$STATE/image_$(sanitize "$1")"; }

if [ "${1:-}" = "compose" ]; then
  shift
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --env-file) shift 2 ;;
      -f) shift 2 ;;
      --project-name|-p) shift 2 ;;
      *) break ;;
    esac
  done
  sub="${1:-}"; shift || true
  case "$sub" in
    version) echo "Docker Compose mock"; exit 0 ;;
    config) exit 0 ;;
    build)
      svc="${1:-}"
      log "build $svc tag=${UNYX_COMMERCE_IMAGE_TAG:-}"
      if [ "$svc" = "backend" ] && [ "${FAIL_BUILD_BACKEND:-0}" = "1" ]; then echo "mock build backend failed" >&2; exit 1; fi
      if [ "$svc" = "frontend" ] && [ "${FAIL_BUILD_FRONTEND:-0}" = "1" ]; then echo "mock build frontend failed" >&2; exit 1; fi
      touch "$(image_marker "unyx-commerce-${svc}:${UNYX_COMMERCE_IMAGE_TAG:-}")"
      exit 0 ;;
    run)
      joined="$*"
      if printf '%s' "$joined" | grep -q "migrate status"; then
        log "migrate-status"
        if [ -f "$STATE/migrate_deploy_done" ]; then echo "Database schema is up to date"; exit 0; fi
        if [ "${MIGRATE_CONN_ERROR:-0}" = "1" ]; then echo "P1001: Can't reach database server at postgres"; exit 1; fi
        if [ "${MIGRATE_DRIFT:-0}" = "1" ]; then echo "Drift detected in database schema"; exit 1; fi
        if [ "${MIGRATE_PENDING:-1}" = "1" ]; then
          echo "Following migrations have not yet been applied:"
          echo "20261231233000_phase9b_multitenant_provisioning"
          exit 1
        fi
        echo "Database schema is up to date"
        exit 0
      fi
      if printf '%s' "$joined" | grep -q "migrate deploy"; then
        log "migrate-deploy"
        if [ "${FAIL_MIGRATE_DEPLOY:-0}" = "1" ]; then echo "mock migrate deploy failed" >&2; exit 1; fi
        touch "$STATE/migrate_deploy_done"
        exit 0
      fi
      if printf '%s' "$joined" | grep -q "migrate reset\|db push\|prisma/seed\|prisma:seed"; then
        log "FORBIDDEN_MIGRATION_COMMAND"
        echo "forbidden command invoked" >&2
        exit 99
      fi
      exit 0 ;;
    up)
      log "up $* tag=${UNYX_COMMERCE_IMAGE_TAG:-}"
      if [ "${FAIL_UP:-0}" = "1" ]; then echo "mock compose up failed" >&2; exit 1; fi
      running="${UNYX_COMMERCE_IMAGE_TAG:-dev-latest}"
      printf '%s\n' "$running" > "$STATE/running_tag"
      old_tag="${MOCK_OLD_TAG:-dev-latest}"
      if [ "${NEW_UNHEALTHY:-0}" = "1" ] && [ "$running" != "$old_tag" ]; then
        printf 'unhealthy\n' > "$(health_file unyx-commerce-backend)"
        printf 'unhealthy\n' > "$(health_file unyx-commerce-worker)"
        printf 'unhealthy\n' > "$(health_file unyx-commerce-frontend)"
      else
        printf 'healthy\n' > "$(health_file unyx-commerce-backend)"
        printf 'healthy\n' > "$(health_file unyx-commerce-worker)"
        printf 'healthy\n' > "$(health_file unyx-commerce-frontend)"
      fi
      printf 'healthy\n' > "$(health_file unyx-commerce-db)"
      exit 0 ;;
    exec)
      joined="$*"
      log "exec $*"
      if printf '%s' "$joined" | grep -q "healthcheck.js"; then
        if [ "${FAIL_WORKER_HEALTH:-0}" = "1" ]; then echo "worker heartbeat unhealthy" >&2; exit 1; fi
        echo "worker heartbeat OK"
        exit 0
      fi
      if printf '%s' "$joined" | grep -q "api/health"; then
        if [ "${FAIL_INTERNAL_HEALTH:-0}" = "1" ]; then echo "internal health failed" >&2; exit 1; fi
        echo "/api/health OK"; echo "/api/health/ready OK"
        exit 0
      fi
      exit 0 ;;
    stop) log "stop $*"; exit 0 ;;
    ps) echo "mock compose ps"; exit 0 ;;
    logs) echo "mock logs"; exit 0 ;;
    *) exit 0 ;;
  esac
fi

if [ "${1:-}" = "inspect" ]; then
  shift
  fmt=""
  if [ "${1:-}" = "--format" ]; then fmt="${2:-}"; shift 2; fi
  target="${1:-}"
  log "inspect target=$target fmt=$fmt"
  if [ "${MOCK_MISSING_CONTAINER:-0}" = "1" ]; then exit 1; fi
  case "$fmt" in
    *"/var/lib/postgresql/data"*) echo "unyx-commerce-postgres-data"; exit 0 ;;
    *"/data/uploads"*) echo "unyx-commerce-uploads-data"; exit 0 ;;
    *"/data/private"*) echo "unyx-commerce-private-uploads-data"; exit 0 ;;
    *".Config.Image"*)
      running="$(cat "$STATE/running_tag" 2>/dev/null || echo dev-latest)"
      case "$target" in
        *backend|*worker) echo "unyx-commerce-backend:${running}" ;;
        *frontend) echo "unyx-commerce-frontend:${running}" ;;
        *) echo "postgres:16-alpine" ;;
      esac
      exit 0 ;;
    *".State.Health"*)
      if [ -f "$(health_file "$target")" ]; then cat "$(health_file "$target")"; else echo "healthy"; fi
      exit 0 ;;
    *".State.Status"*) echo "running"; exit 0 ;;
    *) echo "{}"; exit 0 ;;
  esac
fi

if [ "${1:-}" = "image" ] && [ "${2:-}" = "inspect" ]; then
  image="${3:-}"
  log "image inspect $image"
  if [ -f "$(image_marker "$image")" ]; then exit 0; fi
  case "$image" in
    *":dev-latest"|*":${MOCK_OLD_TAG:-dev-latest}"|*":oldtag") exit 0 ;;
    *) exit 1 ;;
  esac
fi

if [ "${1:-}" = "tag" ]; then
  src="${2:-}"; dst="${3:-}"
  log "tag $src -> $dst"
  if [ -f "$(image_marker "$src")" ]; then touch "$(image_marker "$dst")"; exit 0; fi
  case "$src" in
    *":dev-latest"|*":${MOCK_OLD_TAG:-dev-latest}"|*":oldtag") touch "$(image_marker "$dst")"; exit 0 ;;
    *) exit 1 ;;
  esac
fi

if [ "${1:-}" = "volume" ] && [ "${2:-}" = "inspect" ]; then
  vol="${3:-}"
  log "volume inspect $vol"
  if [ "${MOCK_MISSING_VOLUME:-0}" = "1" ]; then exit 1; fi
  exit 0
fi

if [ "${1:-}" = "network" ] && [ "${2:-}" = "inspect" ]; then
  log "network inspect ${3:-}"
  if [ "${MOCK_MISSING_NETWORK:-0}" = "1" ]; then exit 1; fi
  exit 0
fi

if [ "${1:-}" = "ps" ]; then
  log "ps $*"
  printf '%s\n' unyx-commerce-db unyx-commerce-backend unyx-commerce-worker unyx-commerce-frontend
  exit 0
fi

if [ "${1:-}" = "exec" ]; then
  joined="$*"
  log "exec $joined"
  if printf '%s' "$joined" | grep -q "pg_dump"; then
    if [ "${FAIL_BACKUP_DUMP:-0}" = "1" ]; then echo "pg_dump failed" >&2; exit 1; fi
    printf 'PGDMP_MOCK_CATALOG_DATA\n'
    exit 0
  fi
  if printf '%s' "$joined" | grep -q "pg_isready"; then exit 0; fi
  exit 0
fi

if [ "${1:-}" = "run" ]; then
  joined="$*"
  log "run $joined"
  if printf '%s' "$joined" | grep -q "pg_restore --list"; then
    if [ "${FAIL_VERIFY_CATALOG:-0}" = "1" ]; then echo "pg_restore catalog error" >&2; exit 1; fi
    exit 0
  fi
  if printf '%s' "$joined" | grep -q "tar -tzf"; then
    if [ "${FAIL_VERIFY_TAR:-0}" = "1" ]; then echo "tar verify error" >&2; exit 1; fi
    exit 0
  fi
  if printf '%s' "$joined" | grep -q "tar -czf"; then
    if [ "${FAIL_BACKUP_TAR:-0}" = "1" ]; then echo "tar backup failed" >&2; exit 1; fi
    host_dir=""
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "-v" ]; then
        case "$arg" in
          *":/backup") host_dir="${arg%:/backup}" ;;
        esac
      fi
      prev="$arg"
    done
    [ -n "$host_dir" ] || host_dir="${BACKUP_DIR:-}"
    if [ -n "$host_dir" ]; then
      mkdir -p "$host_dir" 2>/dev/null || true
      if printf '%s' "$joined" | grep -q "uploads.tar.gz"; then printf 'mock uploads tar\n' > "$host_dir/uploads.tar.gz"; fi
      if printf '%s' "$joined" | grep -q "private_uploads.tar.gz"; then printf 'mock private tar\n' > "$host_dir/private_uploads.tar.gz"; fi
    fi
    exit 0
  fi
  exit 0
fi

if [ "${1:-}" = "stop" ]; then log "stop $*"; exit 0; fi
if [ "${1:-}" = "logs" ]; then echo "mock container logs"; exit 0; fi
if [ "${1:-}" = "--version" ]; then echo "Docker mock 27.0"; exit 0; fi
exit 0
MOCK
chmod +x "$MOCKS_DIR/docker"

# ------------------------------- Helpers -------------------------------------
write_env() {
  local file="$1" app_env="${2:-staging}"
  cat > "$file" <<EOF
COMPOSE_PROJECT_NAME=unyx-commerce
INSTANCE_NAME=unyx-commerce
UNYX_COMMERCE_IMAGE_TAG=dev-latest
APP_ENV=${app_env}
APP_VERSION=0.1.0-test
NODE_ENV=production
TZ=America/Guayaquil
LOG_LEVEL=info
ADMIN_DOMAIN=dev.commerce.unyxsolutions.com
API_DOMAIN=api.dev.commerce.unyxsolutions.com
CORS_ORIGIN=https://dev.commerce.unyxsolutions.com
STOREFRONT_PUBLIC_URL=https://dev.commerce.unyxsolutions.com
TRAEFIK_NETWORK=traefik
TRAEFIK_ENTRYPOINT=websecure
TRAEFIK_CERTRESOLVER=letsencrypt
POSTGRES_DB=unyx_commerce_staging
POSTGRES_USER=unyx_commerce_staging
POSTGRES_PASSWORD=TestDbPassword_Secure2026
JWT_SECRET=test-jwt-secret-0123456789abcdef0123456789abcdef
PAYMENT_ENCRYPTION_KEY=test-payment-key-0123456789abcdef0123456789
STORAGE_PROVIDER=local
PAYMENTS_SANDBOX_ENABLED=false
NOTIFICATIONS_SANDBOX_ENABLED=false
SMTP_ALLOWED_HOSTS=smtp.example.invalid
VITE_API_URL=/api
VITE_APP_NAME="UNYX Commerce Test"
EOF
  chmod 600 "$file"
}

setup_case() {
  TEST_ROOT="$(mktemp -d "$WORK_ROOT/case.XXXXXX")"
  export TEST_CASE_ROOT="$TEST_ROOT"
  export PROJECT_DIR="$TEST_ROOT/project"
  mkdir -p "$PROJECT_DIR/.git" "$PROJECT_DIR/logs" "$PROJECT_DIR/infrastructure"
  cp "$REPO_ROOT/docker-compose.yml" "$PROJECT_DIR/docker-compose.yml"
  export ENV_FILE="$PROJECT_DIR/.env.staging"
  export BACKUP_ROOT="$PROJECT_DIR/backups"
  export DEPLOY_LOG_DIR="$PROJECT_DIR/logs/deploys"
  write_env "$ENV_FILE" "staging"
  cat > "$PROJECT_DIR/.deployed-version" <<EOF
deployed_at_utc=2026-12-30T00:00:00Z
commit=old456
branch=main
image_tag=dev-latest
app_env=staging
instance=unyx-commerce
EOF
  export MOCK_STATE_DIR="$TEST_ROOT/state"
  mkdir -p "$MOCK_STATE_DIR"
  export PATH="$MOCKS_DIR:$PATH"
  export MOCK_COMPOSE_SOURCE="$REPO_ROOT/docker-compose.yml"
  export MOCK_TARGET_COMMIT="target123"
  export MOCK_OLD_TAG="dev-latest"
  export MIN_FREE_DISK_MB=0 MIN_FREE_MEM_MB=0
  export HEALTH_TIMEOUT_SECONDS=0 HEALTH_POLL_SECONDS=1 DB_HEALTH_TIMEOUT_SECONDS=0
  export EXTERNAL_CHECK_RETRIES=1 EXTERNAL_RETRY_SECONDS=0 EXTERNAL_CHECK_TIMEOUT_SECONDS=2
  export ROLLBACK_HEALTH_TIMEOUT_SECONDS=0
  unset MOCK_FLOCK_FAIL FAIL_BUILD_BACKEND FAIL_BUILD_FRONTEND FAIL_UP FAIL_MIGRATE_DEPLOY MIGRATE_CONN_ERROR MIGRATE_DRIFT NEW_UNHEALTHY FAIL_BACKUP_DUMP FAIL_BACKUP_TAR FAIL_VERIFY_CATALOG FAIL_VERIFY_TAR FAIL_INTERNAL_HEALTH FAIL_WORKER_HEALTH MOCK_FAIL_EXTERNAL MOCK_MISSING_NETWORK MOCK_MISSING_VOLUME MOCK_MISSING_CONTAINER MOCK_FAIL_OLD_COMPOSE || true
  export MIGRATE_PENDING=1
  printf 'healthy\n' > "$MOCK_STATE_DIR/health_unyx-commerce-db"
  printf 'healthy\n' > "$MOCK_STATE_DIR/health_unyx-commerce-backend"
  printf 'healthy\n' > "$MOCK_STATE_DIR/health_unyx-commerce-worker"
  printf 'healthy\n' > "$MOCK_STATE_DIR/health_unyx-commerce-frontend"
  printf 'dev-latest\n' > "$MOCK_STATE_DIR/running_tag"
}

export_test_flags() {
  export MOCK_FLOCK_FAIL FAIL_BUILD_BACKEND FAIL_BUILD_FRONTEND FAIL_UP
  export FAIL_MIGRATE_DEPLOY MIGRATE_CONN_ERROR MIGRATE_DRIFT MIGRATE_PENDING
  export NEW_UNHEALTHY FAIL_BACKUP_DUMP FAIL_BACKUP_TAR FAIL_VERIFY_CATALOG FAIL_VERIFY_TAR
  export FAIL_INTERNAL_HEALTH FAIL_WORKER_HEALTH MOCK_FAIL_EXTERNAL MOCK_FAIL_EXTERNAL_API
  export MOCK_MISSING_NETWORK MOCK_MISSING_VOLUME MOCK_MISSING_CONTAINER MOCK_FAIL_OLD_COMPOSE
  export ALLOW_PRODUCTION_DEPLOY
}

run_cmd() {
  export_test_flags
  set +e
  CMD_OUTPUT="$(bash "$REPO_ROOT/deploy.sh" "$@" 2>&1)"
  CMD_RC=$?
  set -e
}

run_migrate() {
  export_test_flags
  set +e
  CMD_OUTPUT="$(CONFIRM_MIGRATION=APPLY SKIP_BACKUP=true KEEP_SERVICES_STOPPED=true STOP_APP_SERVICES=true MIGRATION_RESULT_FILE="$TEST_ROOT/migration-result.env" ENV_FILE="$ENV_FILE" PROJECT_DIR="$PROJECT_DIR" bash "$REPO_ROOT/infrastructure/scripts/migrate.sh" 2>&1)"
  CMD_RC=$?
  set -e
}

assert_contains() {
  local haystack="$1" needle="$2" msg="${3:-}"
  if ! printf '%s' "$haystack" | grep -Fq -- "$needle"; then
    echo "ASSERT FAILED: expected output to contain: $needle ($msg)" >&2
    echo "--- output ---" >&2
    printf '%s\n' "$haystack" >&2
    echo "--------------" >&2
    TEST_FAILED=1
    return 1
  fi
}

assert_not_contains() {
  local haystack="$1" needle="$2" msg="${3:-}"
  if printf '%s' "$haystack" | grep -Fq -- "$needle"; then
    echo "ASSERT FAILED: output must NOT contain: $needle ($msg)" >&2
    TEST_FAILED=1
    return 1
  fi
}

assert_eq() {
  local actual="$1" expected="$2" msg="${3:-}"
  if [ "$actual" != "$expected" ]; then
    echo "ASSERT FAILED: $msg expected '$expected' got '$actual'" >&2
    TEST_FAILED=1
    return 1
  fi
}

assert_true() {
  local msg="$1"; shift
  if ! "$@"; then echo "ASSERT FAILED: $msg" >&2; TEST_FAILED=1; return 1; fi
}

backup_count() {
  find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name 'full_*' 2>/dev/null | wc -l | tr -d ' '
}

run_test() {
  CURRENT_TEST="$1"
  if [ -n "${TEST_FILTER:-}" ] && [[ "$CURRENT_TEST" != *"$TEST_FILTER"* ]]; then
    return 0
  fi
  echo "TEST: $CURRENT_TEST"
  TEST_FAILED=0
  local fn_rc=0
  "$CURRENT_TEST" || fn_rc=$?
  if [ "$fn_rc" -eq 0 ] && [ "$TEST_FAILED" -eq 0 ]; then
    PASS_COUNT=$((PASS_COUNT + 1))
    echo "  PASS"
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILED_TESTS+=("$CURRENT_TEST")
    echo "  FAIL"
  fi
}

# ------------------------------- Tests ---------------------------------------
test_help() {
  setup_case
  run_cmd --help
  assert_eq "$CMD_RC" "0" "help exit"
  assert_contains "$CMD_OUTPUT" "UNYX COMMERCE — DEPLOY / UPDATE"
  assert_contains "$CMD_OUTPUT" "--check"
  assert_contains "$CMD_OUTPUT" "--status"
}

test_check_no_modify() {
  setup_case
  run_cmd --check
  assert_eq "$CMD_RC" "0" "check exit"
  assert_contains "$CMD_OUTPUT" "CHECK: OK"
  assert_contains "$CMD_OUTPUT" "target123"
  assert_eq "$(backup_count)" "0" "check must not create backups"
  if grep -qE "^docker compose (build|up)|^docker compose run|^docker tag|^docker stop" "$MOCK_STATE_DIR/docker.log" 2>/dev/null; then
    echo "check modified docker state" >&2; return 1
  fi
  assert_true "check must not create state dir" test ! -d "$PROJECT_DIR/.deploy"
}

test_deploy_success_and_pending_migrations() {
  setup_case
  MIGRATE_PENDING=1
  run_cmd
  assert_eq "$CMD_RC" "0" "deploy exit"
  assert_contains "$CMD_OUTPUT" "UNYX COMMERCE — DEPLOY"
  assert_contains "$CMD_OUTPUT" "[01/10] Validaciones previas"
  assert_contains "$CMD_OUTPUT" "[05/10] Build backend"
  assert_contains "$CMD_OUTPUT" "[07/10] Migraciones Prisma"
  assert_contains "$CMD_OUTPUT" "[10/10] Verificación externa"
  assert_contains "$CMD_OUTPUT" "DEPLOY COMPLETADO"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=target123"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "migrations_applied=yes"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "image_tag=rel-target123-"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "backup_dir=$BACKUP_ROOT/full_"
  assert_contains "$(cat "$ENV_FILE")" "UNYX_COMMERCE_IMAGE_TAG=rel-target123-"
  assert_eq "$(backup_count)" "1" "one backup"
  assert_true "recovery env preserved" test -s "$(latest_backup_dir_path)/recovery/env-file"
  assert_true "previous compose preserved" test -s "$PROJECT_DIR/.deploy/releases/prev-old456-dev-latest/docker-compose.yml"
  assert_true "state cleared on success" test ! -f "$PROJECT_DIR/.deploy/in-progress.env"
  local ilog
  ilog="$(cat "$MOCK_STATE_DIR/docker.log")"
  assert_contains "$ilog" "stop unyx-commerce-backend"
  assert_contains "$ilog" "stop unyx-commerce-worker"
  assert_contains "$ilog" "migrate-deploy"
  assert_contains "$ilog" "tag unyx-commerce-backend:dev-latest -> unyx-commerce-backend:rollback-"
  assert_not_contains "$ilog" "migrate reset"
  assert_not_contains "$ilog" "prisma:seed"
  assert_not_contains "$ilog" "FORBIDDEN_MIGRATION_COMMAND"
  assert_true "log file exists with result" grep -q "RESULTADO: success" "$PROJECT_DIR"/logs/deploys/deploy_*.log
  assert_true "log duration logged" grep -q "duration_seconds=" "$PROJECT_DIR"/logs/deploys/deploy_*.log
  assert_true "result history" grep -q "result=success" "$PROJECT_DIR/logs/deploys/history.log"
}

latest_backup_dir_path() {
  find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name 'full_*' | sort | tail -n 1
}

test_noop_repeat_deploy() {
  setup_case
  MIGRATE_PENDING=0
  run_cmd
  assert_eq "$CMD_RC" "0" "first deploy"
  local before_backups before_dock
  before_backups="$(backup_count)"
  before_dock="$(wc -l < "$MOCK_STATE_DIR/docker.log")"
  run_cmd
  assert_eq "$CMD_RC" "0" "repeat exit"
  assert_contains "$CMD_OUTPUT" "No hay cambios pendientes"
  assert_eq "$(backup_count)" "$before_backups" "no duplicate backup"
  local after_dock
  after_dock="$(tail -n +$((before_dock + 1)) "$MOCK_STATE_DIR/docker.log")"
  assert_not_contains "$after_dock" "build backend" "repeat must not build"
  assert_not_contains "$after_dock" "up " "repeat must not up"
  assert_true "noop result logged" grep -q "result=success_noop" "$PROJECT_DIR/logs/deploys/history.log"
}

test_invalid_backup_stops_before_changes() {
  setup_case
  FAIL_BACKUP_DUMP=1
  run_cmd
  assert_true "deploy must fail" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "respaldo completo falló"
  assert_eq "$(cat "$PROJECT_DIR/.deployed-version" | sed -n 's/^commit=//p')" "old456" "deployed version unchanged"
  assert_contains "$(cat "$ENV_FILE")" "UNYX_COMMERCE_IMAGE_TAG=dev-latest"
  assert_true "docker build not called" bash -c "! grep -q 'build ' '$MOCK_STATE_DIR/docker.log'"
  assert_true "docker up not called" bash -c "! grep -q '^docker compose up' '$MOCK_STATE_DIR/docker.log'"
  assert_true "state recorded failed stage" grep -q "FAILED_STAGE=backup" "$PROJECT_DIR/.deploy/in-progress.env"
}

test_backup_verification_failure_stops() {
  setup_case
  FAIL_VERIFY_CATALOG=1
  run_cmd
  assert_true "deploy must fail" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "verificación de respaldo falló"
  assert_true "no build after failed verification" bash -c "! grep -q 'build ' '$MOCK_STATE_DIR/docker.log'"
  assert_true "state failed verify" grep -q "FAILED_STAGE=verify_backup" "$PROJECT_DIR/.deploy/in-progress.env"
}

test_verify_failure_retry_generates_new_backup() {
  setup_case
  FAIL_VERIFY_CATALOG=1
  run_cmd
  assert_true "first deploy fails verification" test "$CMD_RC" -ne 0
  assert_eq "$(backup_count)" "1" "first backup created"
  unset FAIL_VERIFY_CATALOG
  MIGRATE_PENDING=0
  run_cmd
  assert_eq "$CMD_RC" "0" "retry after verification failure succeeds"
  assert_contains "$CMD_OUTPUT" "no superó la verificación; se generará uno nuevo"
  assert_eq "$(backup_count)" "2" "new backup generated instead of reusing failed one"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=target123"
}

test_migrate_pending_exit1_handled() {
  setup_case
  MIGRATE_PENDING=1
  run_migrate
  assert_eq "$CMD_RC" "0" "migrate pending should succeed"
  assert_contains "$CMD_OUTPUT" "Migraciones pendientes detectadas"
  assert_contains "$CMD_OUTPUT" "Migraciones aplicadas correctamente"
  assert_contains "$(cat "$MOCK_STATE_DIR/docker.log")" "migrate-status"
  assert_contains "$(cat "$MOCK_STATE_DIR/docker.log")" "migrate-deploy"
  assert_contains "$(cat "$TEST_ROOT/migration-result.env")" "APPLIED=yes"
  assert_contains "$(cat "$MOCK_STATE_DIR/docker.log")" "stop unyx-commerce-backend"
}

test_migrate_connection_error_not_treated_as_pending() {
  setup_case
  MIGRATE_CONN_ERROR=1
  run_migrate
  assert_true "migrate must fail on connection error" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "conexión a PostgreSQL"
  assert_true "must not run deploy" bash -c "! grep -q 'migrate-deploy' '$MOCK_STATE_DIR/docker.log'"
  assert_true "must not stop backend" bash -c "! grep -q 'stop unyx-commerce' '$MOCK_STATE_DIR/docker.log'"
}

test_migrate_drift_fails() {
  setup_case
  MIGRATE_DRIFT=1
  run_migrate
  assert_true "migrate must fail on drift" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "divergencia"
  assert_true "must not deploy" bash -c "! grep -q 'migrate-deploy' '$MOCK_STATE_DIR/docker.log'"
}

test_migrate_deploy_failure_keeps_services_stopped() {
  setup_case
  MIGRATE_PENDING=1
  FAIL_MIGRATE_DEPLOY=1
  run_migrate
  assert_true "migrate deploy failure exits nonzero" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "migrate deploy falló"
  assert_true "stopped backend" grep -q "stop unyx-commerce-backend" "$MOCK_STATE_DIR/docker.log"
  assert_true "no restart in deploy mode" bash -c "! grep -q '^docker compose up' '$MOCK_STATE_DIR/docker.log'"
  assert_contains "$(cat "$TEST_ROOT/migration-result.env")" "APPLIED=unknown"
}

test_build_failure_preserves_old_and_resumes() {
  setup_case
  FAIL_BUILD_FRONTEND=1
  run_cmd
  assert_true "build failure exits nonzero" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "build frontend falló"
  assert_eq "$(sed -n 's/^commit=//p' "$PROJECT_DIR/.deployed-version")" "old456" "old version intact"
  assert_contains "$(cat "$ENV_FILE")" "UNYX_COMMERCE_IMAGE_TAG=dev-latest"
  assert_true "no compose up on build failure" bash -c "! grep -q '^docker compose up' '$MOCK_STATE_DIR/docker.log'"
  assert_true "state failed build_frontend" grep -q "FAILED_STAGE=build_frontend" "$PROJECT_DIR/.deploy/in-progress.env"
  local tag_before
  tag_before="$(sed -n 's/^TARGET_TAG=//p' "$PROJECT_DIR/.deploy/in-progress.env")"
  assert_contains "$tag_before" "rel-target123-"
  assert_eq "$(backup_count)" "1" "backup kept for resume"

  unset FAIL_BUILD_FRONTEND
  MIGRATE_PENDING=0
  run_cmd
  assert_eq "$CMD_RC" "0" "resumed deploy should succeed"
  assert_contains "$CMD_OUTPUT" "reanudará"
  assert_eq "$(backup_count)" "1" "resume must reuse backup"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=target123"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "image_tag=$tag_before"
  assert_true "in-progress cleared" test ! -f "$PROJECT_DIR/.deploy/in-progress.env"
}

test_duplicate_backup_reused_without_state() {
  setup_case
  FAIL_BUILD_BACKEND=1
  run_cmd
  assert_true "first fails build" test "$CMD_RC" -ne 0
  assert_eq "$(backup_count)" "1" "one backup"
  rm -f "$PROJECT_DIR/.deploy/in-progress.env"
  unset FAIL_BUILD_BACKEND
  MIGRATE_PENDING=0
  run_cmd
  assert_eq "$CMD_RC" "0" "retry deploy"
  assert_contains "$CMD_OUTPUT" "reutilizado"
  assert_eq "$(backup_count)" "1" "backup reused no duplicate"
}

test_unhealthy_no_migrations_triggers_rollback() {
  setup_case
  NEW_UNHEALTHY=1
  MIGRATE_PENDING=0
  run_cmd
  assert_true "deploy must fail unhealthy" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "Rollback automático completado"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=old456"
  assert_contains "$(cat "$ENV_FILE")" "UNYX_COMMERCE_IMAGE_TAG=dev-latest"
  assert_true "in-progress removed after successful rollback" test ! -f "$PROJECT_DIR/.deploy/in-progress.env"
  assert_true "rolled_back recorded" grep -q "STATUS=rolled_back" "$PROJECT_DIR/.deploy/last-deploy.env"
  assert_contains "$(cat "$MOCK_STATE_DIR/docker.log")" "tag unyx-commerce-backend:dev-latest -> unyx-commerce-backend:rollback-"
}

test_unhealthy_after_migrations_no_auto_rollback() {
  setup_case
  NEW_UNHEALTHY=1
  MIGRATE_PENDING=1
  run_cmd
  assert_true "deploy must fail" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "no se hace rollback automático"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=old456"
  assert_true "failed state preserved" grep -q "FAILED_STAGE=services" "$PROJECT_DIR/.deploy/in-progress.env"
  assert_contains "$(cat "$PROJECT_DIR/.deploy/in-progress.env")" "MIGRATIONS_APPLIED=yes"
  local before_dock
  before_dock="$(wc -l < "$MOCK_STATE_DIR/docker.log")"
  run_cmd
  assert_true "next deploy blocks without auto continue" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "no se reanuda automáticamente"
  local after_dock blocked_log
  after_dock="$(wc -l < "$MOCK_STATE_DIR/docker.log")"
  blocked_log="$(tail -n +$((before_dock + 1)) "$MOCK_STATE_DIR/docker.log")"
  assert_not_contains "$blocked_log" "build " "blocked retry must not build"
  assert_not_contains "$blocked_log" "compose up" "blocked retry must not up"
  assert_not_contains "$blocked_log" "migrate-" "blocked retry must not migrate"
  assert_eq "$(wc -l < "$MOCK_STATE_DIR/docker.log")" "$after_dock" "dock log stable after assertions"
}

test_external_https_failure_triggers_rollback_when_safe() {
  setup_case
  MOCK_FAIL_EXTERNAL=1
  MIGRATE_PENDING=0
  run_cmd
  assert_true "external failure fails deploy" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "verificación HTTPS externa"
  assert_contains "$CMD_OUTPUT" "Rollback automático completado"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=old456"
}

test_production_requires_explicit_authorization() {
  setup_case
  write_env "$ENV_FILE" "production"
  run_cmd
  assert_true "production without auth must fail" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "APP_ENV=production requiere autorización explícita"
  assert_true "no docker up" bash -c "! grep -q '^docker compose up' '$MOCK_STATE_DIR/docker.log'"
  run_cmd --confirm-production
  assert_eq "$CMD_RC" "0" "production with explicit confirmation succeeds"
}

test_flock_blocks_simultaneous_deploy() {
  setup_case
  MOCK_FLOCK_FAIL=1
  run_cmd
  assert_true "lock failure exits nonzero" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "otro despliegue en ejecución"
  assert_eq "$(backup_count)" "0" "no backup when locked"
  assert_true "no build when locked" bash -c "! grep -q 'build ' '$MOCK_STATE_DIR/docker.log'"
}

test_status_output() {
  setup_case
  MIGRATE_PENDING=0
  run_cmd
  assert_eq "$CMD_RC" "0" "deploy"
  run_cmd --status
  assert_eq "$CMD_RC" "0" "status exit"
  assert_contains "$CMD_OUTPUT" "UNYX COMMERCE — STATUS"
  assert_contains "$CMD_OUTPUT" "commit=target123"
  assert_contains "$CMD_OUTPUT" "Contenedores (4/4): healthy"
  assert_contains "$CMD_OUTPUT" "Healthchecks internos"
  assert_contains "$CMD_OUTPUT" "Último respaldo"
  assert_contains "$CMD_OUTPUT" "SHA256SUMS: presente"
}

test_explicit_environment_file() {
  setup_case
  cp "$ENV_FILE" "$PROJECT_DIR/.env.other"
  write_env "$PROJECT_DIR/.env.other" "staging"
  run_cmd --status --env-file "$PROJECT_DIR/.env.other"
  assert_eq "$CMD_RC" "0" "status explicit env"
  assert_contains "$CMD_OUTPUT" ".env.other"
}

test_backup_tar_failure_stops_and_cleans_incomplete() {
  setup_case
  FAIL_BACKUP_TAR=1
  run_cmd
  assert_true "deploy must fail on tar failure" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "respaldo completo falló"
  assert_eq "$(backup_count)" "0" "no full_* backup left behind"
  assert_true "no incomplete backup dir left" bash -c "! ls -d '$BACKUP_ROOT'/.full_*.inprogress 2>/dev/null | grep -q ."
  assert_true "no build after backup failure" bash -c "! grep -q 'build ' '$MOCK_STATE_DIR/docker.log'"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=old456"
}

test_rollback_restores_preserved_compose() {
  setup_case
  NEW_UNHEALTHY=1
  MIGRATE_PENDING=0
  run_cmd
  assert_true "rollback deploy fails overall" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "Rollback automático completado"
  local dlog
  dlog="$(cat "$MOCK_STATE_DIR/docker.log")"
  assert_contains "$dlog" "-f $PROJECT_DIR/.deploy/releases/prev-old456-dev-latest/docker-compose.yml"
  assert_contains "$dlog" "up -d --no-deps backend worker frontend tag=dev-latest"
}

test_interrupted_after_services_finalizes_without_rebuild() {
  setup_case
  MIGRATE_PENDING=0
  mkdir -p "$PROJECT_DIR/.deploy"
  cat > "$PROJECT_DIR/.deploy/in-progress.env" <<EOF
STATUS=in_progress
SAVED_AT_UTC=2027-01-01T00:00:00Z
TARGET_COMMIT=target123
TARGET_TAG=rel-target123-interrupted
PREVIOUS_COMMIT=old456
PREVIOUS_TAG=dev-latest
PREVIOUS_COMPOSE_DIR=$PROJECT_DIR/.deploy/releases/prev-old456-dev-latest
BACKUP_DIR=$BACKUP_ROOT/full_20270101T000000Z
MIGRATIONS_APPLIED=yes
STAGE=10
FAILED_STAGE=
RECOVERY_BACKEND_TAG=rollback-target123-test
RECOVERY_FRONTEND_TAG=rollback-target123-test
STARTED_AT_UTC=2027-01-01T00:00:00Z
EOF
  printf 'rel-target123-interrupted\n' > "$MOCK_STATE_DIR/running_tag"
  run_cmd
  assert_eq "$CMD_RC" "0" "late resume finalize exit"
  assert_contains "$CMD_OUTPUT" "se completará el registro de forma segura"
  assert_contains "$CMD_OUTPUT" "DEPLOY COMPLETADO"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=target123"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "image_tag=rel-target123-interrupted"
  assert_contains "$(cat "$ENV_FILE")" "UNYX_COMMERCE_IMAGE_TAG=rel-target123-interrupted"
  assert_true "in-progress cleared after late resume" test ! -f "$PROJECT_DIR/.deploy/in-progress.env"
  assert_true "no build during late finalize" bash -c "! grep -q 'build ' '$MOCK_STATE_DIR/docker.log'"
  assert_true "no compose up during late finalize" bash -c "! grep -q 'compose up' '$MOCK_STATE_DIR/docker.log'"
  assert_true "no migrate during late finalize" bash -c "! grep -q 'migrate-' '$MOCK_STATE_DIR/docker.log'"
  assert_true "resume result logged" grep -q "result=success_resume" "$PROJECT_DIR/logs/deploys/history.log"
}

test_interrupted_during_migrations_blocks_safely() {
  setup_case
  mkdir -p "$PROJECT_DIR/.deploy"
  cat > "$PROJECT_DIR/.deploy/in-progress.env" <<EOF
STATUS=in_progress
SAVED_AT_UTC=2027-01-01T00:00:00Z
TARGET_COMMIT=target123
TARGET_TAG=rel-target123-interrupted
PREVIOUS_COMMIT=old456
PREVIOUS_TAG=dev-latest
PREVIOUS_COMPOSE_DIR=$PROJECT_DIR/.deploy/releases/prev-old456-dev-latest
BACKUP_DIR=$BACKUP_ROOT/full_20270101T000000Z
MIGRATIONS_APPLIED=no
STAGE=07
FAILED_STAGE=
RECOVERY_BACKEND_TAG=rollback-target123-test
RECOVERY_FRONTEND_TAG=rollback-target123-test
EOF
  run_cmd
  assert_true "unsafe late resume blocks" test "$CMD_RC" -ne 0
  assert_contains "$CMD_OUTPUT" "requiere recuperación"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=old456"
  assert_true "no build on blocked resume" bash -c "! grep -q 'build ' '$MOCK_STATE_DIR/docker.log'"
  assert_true "no compose up on blocked resume" bash -c "! grep -q 'compose up' '$MOCK_STATE_DIR/docker.log'"
  assert_true "no migrate deploy on blocked resume" bash -c "! grep -q 'migrate-deploy' '$MOCK_STATE_DIR/docker.log'"
}

test_previous_commit_detected_from_last_backup_manifest() {
  setup_case
  rm -f "$PROJECT_DIR/.deployed-version"
  mkdir -p "$BACKUP_ROOT/full_20270101T000000Z"
  cat > "$BACKUP_ROOT/full_20270101T000000Z/manifest.txt" <<EOF
backup_type=full
timestamp_utc=20270101T000000Z
git_commit=old456
postgres_volume=unyx-commerce-postgres-data
uploads_volume=unyx-commerce-uploads-data
private_uploads_volume=unyx-commerce-private-uploads-data
EOF
  run_cmd --check
  assert_eq "$CMD_RC" "0" "check with manifest fallback"
  assert_contains "$CMD_OUTPUT" "Versión registrada actualmente: old456"
  assert_contains "$CMD_OUTPUT" "Cambios pendientes: old456 -> target123"
}

test_production_authorization_via_environment() {
  setup_case
  write_env "$ENV_FILE" "production"
  ALLOW_PRODUCTION_DEPLOY=APPLY
  MIGRATE_PENDING=0
  run_cmd
  assert_eq "$CMD_RC" "0" "production with env authorization succeeds"
  assert_contains "$(cat "$PROJECT_DIR/.deployed-version")" "commit=target123"
}

# ------------------------------- Runner --------------------------------------
run_test test_help
run_test test_check_no_modify
run_test test_deploy_success_and_pending_migrations
run_test test_noop_repeat_deploy
run_test test_invalid_backup_stops_before_changes
run_test test_backup_verification_failure_stops
run_test test_verify_failure_retry_generates_new_backup
run_test test_migrate_pending_exit1_handled
run_test test_migrate_connection_error_not_treated_as_pending
run_test test_migrate_drift_fails
run_test test_migrate_deploy_failure_keeps_services_stopped
run_test test_build_failure_preserves_old_and_resumes
run_test test_duplicate_backup_reused_without_state
run_test test_unhealthy_no_migrations_triggers_rollback
run_test test_unhealthy_after_migrations_no_auto_rollback
run_test test_external_https_failure_triggers_rollback_when_safe
run_test test_production_requires_explicit_authorization
run_test test_flock_blocks_simultaneous_deploy
run_test test_status_output
run_test test_explicit_environment_file
run_test test_backup_tar_failure_stops_and_cleans_incomplete
run_test test_rollback_restores_preserved_compose
run_test test_interrupted_after_services_finalizes_without_rebuild
run_test test_interrupted_during_migrations_blocks_safely
run_test test_previous_commit_detected_from_last_backup_manifest
run_test test_production_authorization_via_environment

echo ""
echo "Deploy script tests: $PASS_COUNT passed, $FAIL_COUNT failed"
if [ "$FAIL_COUNT" -gt 0 ]; then
  printf 'Failed: %s\n' "${FAILED_TESTS[@]}" >&2
  exit 1
fi
