#!/usr/bin/env bash
# Instalación inicial idempotente de UNYX Commerce en un VPS con Docker + Traefik existente.
# NO modifica Traefik, DNS ni otros servicios. NO ejecuta seed de desarrollo en producción.
# Uso:
#   PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
#     bash infrastructure/scripts/install-vps.sh
# Requiere TTY para el bootstrap seguro del SUPER_ADMIN (prompt oculto).

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.staging}"

cd "$PROJECT_DIR"

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: no existe $ENV_FILE. Copia .env.staging.example a .env.staging, completa secretos y ejecuta de nuevo." >&2
  exit 1
fi

for bin in docker git curl openssl; do
  if ! command -v "$bin" >/dev/null 2>&1; then echo "ERROR: falta $bin en el host" >&2; exit 1; fi
done
docker compose version >/dev/null 2>&1 || { echo "ERROR: Docker Compose v2 no está disponible" >&2; exit 1; }

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

require_var() {
  local name="$1"
  if [ -z "${!name:-}" ]; then echo "ERROR: variable $name no definida en $ENV_FILE" >&2; exit 1; fi
}

for v in APP_ENV INSTANCE_NAME COMPOSE_PROJECT_NAME POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD JWT_SECRET PAYMENT_ENCRYPTION_KEY ADMIN_DOMAIN API_DOMAIN CORS_ORIGIN TRAEFIK_NETWORK; do require_var "$v"; done

if grep -Eq 'CHANGE_THIS|CHANGE_ME' "$ENV_FILE"; then
  echo "ERROR: $ENV_FILE aún contiene placeholders CHANGE_THIS/CHANGE_ME. Genera secretos reales (ver docs/INSTALACION_Y_ACTUALIZACIONES.md)." >&2
  exit 1
fi
if [ "${#JWT_SECRET}" -lt 32 ] || [ "${#PAYMENT_ENCRYPTION_KEY}" -lt 24 ]; then
  echo "ERROR: JWT_SECRET (>=32) y PAYMENT_ENCRYPTION_KEY (>=24) deben ser suficientemente largos." >&2
  exit 1
fi
if [ "${APP_ENV}" = "production" ]; then
  if [ "${PAYMENTS_SANDBOX_ENABLED:-false}" = "true" ] || [ "${NOTIFICATIONS_SANDBOX_ENABLED:-false}" = "true" ]; then
    echo "ERROR: producción no puede tener Sandbox/Mailpit habilitado." >&2
    exit 1
  fi
fi

TRAEFIK_NETWORK_NAME="${TRAEFIK_NETWORK:-traefik}"
if ! docker network inspect "$TRAEFIK_NETWORK_NAME" >/dev/null 2>&1; then
  echo "ERROR: la red externa de Traefik '$TRAEFIK_NETWORK_NAME' no existe. Verifica el nombre real con: docker network ls" >&2
  exit 1
fi

compose() { docker compose --env-file "$ENV_FILE" "$@"; }
INSTANCE="${INSTANCE_NAME:-unyx-commerce}"

echo "[1/8] Validando configuración de Docker Compose..."
compose config >/dev/null

echo "[2/8] Construyendo imágenes (${UNYX_COMMERCE_IMAGE_TAG:-latest})..."
compose build

echo "[3/8] Iniciando PostgreSQL dedicado (sin puertos públicos)..."
compose up -d postgres
for i in $(seq 1 60); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${INSTANCE}-db" 2>/dev/null || echo starting)"
  if [ "$status" = "healthy" ]; then break; fi
  if [ "$i" -eq 60 ]; then echo "ERROR: PostgreSQL no alcanzó estado healthy" >&2; exit 1; fi
  sleep 2
done

echo "[4/8] Aplicando migraciones Prisma (idempotente)..."
compose run --rm --no-deps backend pnpm --filter @unyx-commerce/backend prisma:deploy

echo "[5/8] Bootstrap seguro de SUPER_ADMIN (idempotente; no sobrescribe si ya existe)..."
if [ -t 0 ]; then
  compose run --rm --no-deps backend node apps/backend/dist/cli/bootstrap-admin.js --confirm
else
  echo "ERROR: se requiere terminal interactiva para el bootstrap seguro (prompt oculto de contraseña). Ejecuta el script en una sesión TTY." >&2
  exit 1
fi

if [ "${RUN_CONTENT_SEED:-false}" = "true" ]; then
  if [ "$APP_ENV" = "production" ]; then
    echo "ERROR: RUN_CONTENT_SEED no está permitido en producción." >&2
    exit 1
  fi
  echo "[5b/8] Ejecutando seed de contenido de staging/desarrollo (sin usuarios por defecto)..."
  compose run --rm --no-deps backend pnpm --filter @unyx-commerce/backend prisma:seed
fi

echo "[6/8] Iniciando backend, worker y frontend..."
compose up -d backend worker frontend

echo "[7/8] Verificando healthchecks..."
for i in $(seq 1 60); do
  healthy=0
  for service in "${INSTANCE}-db" "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$service" 2>/dev/null || echo starting)"
    if [ "$status" = "healthy" ]; then healthy=$((healthy+1)); fi
  done
  if [ "$healthy" -eq 4 ]; then break; fi
  if [ "$i" -eq 60 ]; then
    echo "ERROR: no todos los servicios alcanzaron healthy" >&2
    compose ps
    exit 1
  fi
  sleep 2
done
compose exec -T backend node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>{const b=await r.text(); if(!r.ok){console.error(b);process.exit(1)} console.log(b)}).catch(e=>{console.error(e);process.exit(1)})"

echo "[8/8] Registrando versión desplegada y estado..."
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
{
  echo "deployed_at_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "commit=$COMMIT"
  echo "branch=$BRANCH"
  echo "image_tag=${UNYX_COMMERCE_IMAGE_TAG:-latest}"
  echo "app_env=$APP_ENV"
  echo "instance=$INSTANCE"
} > .deployed-version
chmod 600 .deployed-version
compose ps

echo "--- Verificación pública (puede fallar si DNS/TLS aún no están autorizados) ---"
if curl -fsS --max-time 10 "https://${API_DOMAIN}/api/health/ready" >/dev/null 2>&1; then
  echo "OK: https://${API_DOMAIN}/api/health/ready"
else
  echo "ADVERTENCIA: no se pudo verificar https://${API_DOMAIN}/api/health/ready (DNS/TLS pendiente o Traefik sin ruta). Revisar sin modificar otros servicios."
fi
if curl -fsS --max-time 10 "https://${ADMIN_DOMAIN}/" >/dev/null 2>&1; then
  echo "OK: https://${ADMIN_DOMAIN}/"
else
  echo "ADVERTENCIA: no se pudo verificar https://${ADMIN_DOMAIN}/ (DNS/TLS pendiente)."
fi

echo "Instalación completada. Siguientes pasos: configurar UNYX Storage por sitio en Configuración → Almacenamiento y validar según docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md."
