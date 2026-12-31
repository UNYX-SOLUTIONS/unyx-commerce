#!/usr/bin/env bash
# Preflight SOLO LECTURA para el VPS de UNYX Solutions.
# No crea, modifica ni elimina contenedores, redes, volúmenes, DNS o Traefik.
# Uso: ENV_FILE=/docker/unyx-commerce/.env.staging bash infrastructure/scripts/preflight-vps.sh

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$SCRIPT_DIR/_env.sh"

PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.staging}"

echo "=== UNYX Commerce VPS preflight (solo lectura) ==="
echo "Fecha: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "Host: $(hostname)"

for bin in docker git curl openssl; do
  if command -v "$bin" >/dev/null 2>&1; then echo "OK: $bin"; else echo "FALTA: $bin" >&2; fi
done
if command -v docker >/dev/null 2>&1; then
  docker --version || true
  docker compose version || true
  echo "--- Contexto Docker ---"
  docker context show 2>/dev/null || true
  echo "--- Contenedores activos ---"
  docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}' || true
  echo "--- Traefik ---"
  docker ps --format '{{.Names}}\t{{.Image}}' | grep -i traefik || echo "ADVERTENCIA: no se detectó contenedor Traefik"
  echo "--- Redes ---"
  docker network ls || true
  echo "--- Volúmenes ---"
  docker volume ls || true
fi

echo "--- Recursos del host ---"
if command -v free >/dev/null 2>&1; then free -h; else echo "free no disponible"; fi
if command -v df >/dev/null 2>&1; then df -h / /var/lib/docker 2>/dev/null || df -h; fi
if command -v nproc >/dev/null 2>&1; then echo "CPUs: $(nproc)"; fi
if command -v uptime >/dev/null 2>&1; then uptime; fi

if [ -f "$ENV_FILE" ]; then
  if ! load_env_file "$ENV_FILE"; then echo "ERROR: no fue posible parsear $ENV_FILE de forma segura" >&2; exit 1; fi
  echo "--- Configuración de entorno (sin secretos) ---"
  echo "ENV_FILE=$ENV_FILE"
  echo "APP_ENV=${APP_ENV:-}"
  echo "INSTANCE_NAME=${INSTANCE_NAME:-unyx-commerce}"
  echo "COMPOSE_PROJECT_NAME=${COMPOSE_PROJECT_NAME:-unyx-commerce}"
  echo "ADMIN_DOMAIN=${ADMIN_DOMAIN:-}"
  echo "API_DOMAIN=${API_DOMAIN:-}"
  echo "STOREFRONT_DOMAIN=${STOREFRONT_DOMAIN:-}"
  echo "TRAEFIK_NETWORK=${TRAEFIK_NETWORK:-traefik}"
  echo "TRAEFIK_ENTRYPOINT=${TRAEFIK_ENTRYPOINT:-websecure}"
  echo "TRAEFIK_CERTRESOLVER=${TRAEFIK_CERTRESOLVER:-letsencrypt}"
  echo "STORAGE_PROVIDER=${STORAGE_PROVIDER:-local}"
  echo "UNYX_STORAGE_API_URL=${UNYX_STORAGE_API_URL:-}"
  TRAEFIK_NETWORK_NAME="${TRAEFIK_NETWORK:-traefik}"
  INSTANCE_PREFIX="${INSTANCE_NAME:-unyx-commerce}"
  if command -v docker >/dev/null 2>&1; then
    if docker network inspect "$TRAEFIK_NETWORK_NAME" >/dev/null 2>&1; then echo "OK: red Traefik existe ($TRAEFIK_NETWORK_NAME)"; else echo "ERROR: red Traefik no existe ($TRAEFIK_NETWORK_NAME); verificar nombre real antes de desplegar"; fi
    echo "--- Posibles colisiones de nombres ---"
    docker ps -a --format '{{.Names}}' | grep -E "^${INSTANCE_PREFIX}-(frontend|backend|worker|db)$" || echo "Sin colisiones con prefijo $INSTANCE_PREFIX"
    docker volume ls --format '{{.Name}}' | grep -E "^${INSTANCE_PREFIX}-(postgres-data|uploads-data|private-uploads-data)$" || echo "Sin volúmenes previos con prefijo $INSTANCE_PREFIX"
    docker network ls --format '{{.Name}}' | grep -E "^${INSTANCE_PREFIX}-(front|back)$" || echo "Sin redes previas con prefijo $INSTANCE_PREFIX"
  fi
  echo "--- DNS (solo consulta; no modifica) ---"
  for host in "$ADMIN_DOMAIN" "$API_DOMAIN"; do
    if [ -n "$host" ]; then
      if command -v getent >/dev/null 2>&1; then getent hosts "$host" || echo "ADVERTENCIA: $host no resuelve"; else echo "getent no disponible para $host"; fi
    fi
  done
else
  echo "ADVERTENCIA: no existe $ENV_FILE; copiar plantilla .env.staging.example antes del preflight completo"
fi
echo "=== Fin preflight (solo lectura) ==="
