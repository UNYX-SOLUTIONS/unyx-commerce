#!/usr/bin/env bash
# Instalación inicial idempotente de UNYX Commerce en VPS con Docker + Traefik existente.
# Reanudable tras interrupciones: no borra volúmenes, no regenera secretos, no ejecuta seeds,
# no reconstruye imágenes existentes salvo FORCE_BUILD=true y no sobrescribe SUPER_ADMIN.
# Uso: PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
#        bash infrastructure/scripts/install-vps.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${PROJECT_DIR:-/docker/unyx-commerce}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.staging}"
. "$SCRIPT_DIR/_env.sh"

fail_stage() {
  local message="$1" recovery="$2"
  echo "" >&2
  echo "ERROR: $message" >&2
  echo "RECUPERACIÓN: $recovery" >&2
  exit 1
}

cd "$PROJECT_DIR" || { echo "ERROR: no existe PROJECT_DIR=$PROJECT_DIR" >&2; exit 1; }
if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: no existe $ENV_FILE. Copia .env.staging.example a .env.staging, completa secretos y ejecuta de nuevo." >&2
  exit 1
fi

for bin in docker git curl openssl; do
  command -v "$bin" >/dev/null 2>&1 || fail_stage "falta $bin en el host" "Instala/verifica $bin o ejecuta en el host autorizado."
done
docker compose version >/dev/null 2>&1 || fail_stage "Docker Compose v2 no está disponible" "Verifica 'docker compose version'."

echo "[0/9] Validando archivo de entorno sin ejecutarlo..."
bash "$SCRIPT_DIR/validate-env.sh" "$ENV_FILE" vps || fail_stage "configuración inválida en $ENV_FILE" "Corrige los errores mostrados (no se imprimen valores). Para generar secretos: bash $SCRIPT_DIR/generate-env-secrets.sh $ENV_FILE"
load_env_file "$ENV_FILE" || fail_stage "no fue posible leer $ENV_FILE de forma segura" "Revisa la sintaxis/quoting del archivo (valores con espacios entre comillas)."

INSTANCE="${INSTANCE_NAME:-unyx-commerce}"
TAG="${UNYX_COMMERCE_IMAGE_TAG:-latest}"
TRAEFIK_NETWORK_NAME="${TRAEFIK_NETWORK:-traefik}"
compose() { docker compose --env-file "$ENV_FILE" "$@"; }

docker network inspect "$TRAEFIK_NETWORK_NAME" >/dev/null 2>&1 || fail_stage "la red externa de Traefik '$TRAEFIK_NETWORK_NAME' no existe" "Verifica el nombre real con 'docker network ls' y ajusta TRAEFIK_NETWORK en $ENV_FILE. No crees un segundo Traefik."

echo "--- Detección de instalación existente (sin modificar nada) ---"
existing_containers="$(docker ps -a --format '{{.Names}}' | grep -E "^${INSTANCE}-(frontend|backend|worker|db)$" || true)"
existing_volumes="$(docker volume ls --format '{{.Name}}' | grep -E "^${INSTANCE}-(postgres-data|uploads-data|private-uploads-data)$" || true)"
if [ -n "$existing_containers" ] || [ -n "$existing_volumes" ]; then
  echo "Instalación parcial/existente detectada para prefijo ${INSTANCE}. Se conservarán contenedores/volúmenes existentes."
  [ -n "$existing_containers" ] && echo "Contenedores: $(echo "$existing_containers" | tr '\n' ' ')"
  [ -n "$existing_volumes" ] && echo "Volúmenes: $(echo "$existing_volumes" | tr '\n' ' ')"
else
  echo "Instalación nueva para prefijo ${INSTANCE}."
fi

echo "[1/9] Validando configuración Docker Compose..."
compose config >/dev/null || fail_stage "docker compose config falló" "Revisa variables/labels/red Traefik en $ENV_FILE; no se construyó nada."

echo "[2/9] Construyendo imágenes solo si faltan (tag ${TAG}; FORCE_BUILD=true para forzar)..."
if [ "${FORCE_BUILD:-false}" = "true" ] || ! docker image inspect "${INSTANCE}-frontend:${TAG}" >/dev/null 2>&1 || ! docker image inspect "${INSTANCE}-backend:${TAG}" >/dev/null 2>&1; then
  compose build || fail_stage "falló el build de imágenes" "Revisa la salida de build; corrige y reanuda con el mismo comando (no se borraron volúmenes)."
else
  echo "Imágenes ${INSTANCE}-frontend:${TAG} y ${INSTANCE}-backend:${TAG} ya existen; se omite rebuild (usa FORCE_BUILD=true si deseas reconstruir)."
fi

echo "[3/9] Iniciando PostgreSQL dedicado (sin puertos públicos)..."
compose up -d postgres || fail_stage "no fue posible iniciar PostgreSQL" "Revisa 'docker compose --env-file $ENV_FILE logs postgres'. No elimines volúmenes."
for i in $(seq 1 60); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${INSTANCE}-db" 2>/dev/null || echo starting)"
  if [ "$status" = "healthy" ]; then break; fi
  if [ "$i" -eq 60 ]; then fail_stage "PostgreSQL no alcanzó estado healthy" "Revisa logs de ${INSTANCE}-db y DATABASE_URL/POSTGRES_*; reanuda sin borrar el volumen."; fi
  sleep 2
done

echo "[4/9] Aplicando migraciones Prisma (idempotente; Node directo, sin pnpm/Corepack)..."
compose run --rm --no-deps backend node apps/backend/node_modules/prisma/build/index.js migrate deploy --schema apps/backend/prisma/schema.prisma \
  || fail_stage "fallaron las migraciones Prisma" "Revisa logs; no uses migrate reset. Corrige y reanuda el instalador; el respaldo/rollback está documentado."

echo "[5/9] Verificando/bootstrap de SUPER_ADMIN (sin sobrescribir existente)..."
super_status="$(compose run --rm --no-deps backend node apps/backend/dist/cli/bootstrap-admin.js --check 2>/dev/null | tail -n 1 || true)"
if [ "$super_status" = "SUPERADMIN_EXISTS=yes" ]; then
  echo "SUPER_ADMIN existente detectado; no se ejecuta bootstrap ni se modifican credenciales."
else
  if [ ! -t 0 ] || [ ! -t 1 ]; then
    fail_stage "bootstrap de SUPER_ADMIN requiere terminal interactiva (TTY)" "Ejecuta el instalador en sesión SSH interactiva o crea el administrador con: docker compose --env-file $ENV_FILE run --rm --no-deps -it backend node apps/backend/dist/cli/bootstrap-admin.js --confirm; luego reanuda este instalador."
  fi
  compose run --rm --no-deps -it backend node apps/backend/dist/cli/bootstrap-admin.js --confirm \
    || fail_stage "bootstrap de SUPER_ADMIN falló o fue cancelado" "Corrige el error (contraseña mín. 12 con mayúscula/minúscula/número, confirmación exacta) y reanuda el instalador; también puedes ejecutar bootstrap-admin.js --confirm o reset-admin-password.js --confirm. No se iniciaron servicios de aplicación."
fi

echo "[6/9] Iniciando backend, worker y frontend (sin ejecutar seed)..."
compose up -d backend worker frontend || fail_stage "no fue posible iniciar backend/worker/frontend" "Revisa logs de cada servicio con 'docker compose --env-file $ENV_FILE logs <servicio>'."

echo "[7/9] Verificando healthchecks de los 4 contenedores y worker..."
for i in $(seq 1 60); do
  healthy=0
  for service in "${INSTANCE}-db" "${INSTANCE}-backend" "${INSTANCE}-worker" "${INSTANCE}-frontend"; do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$service" 2>/dev/null || echo starting)"
    if [ "$status" = "healthy" ]; then healthy=$((healthy+1)); fi
  done
  if [ "$healthy" -eq 4 ]; then break; fi
  if [ "$i" -eq 60 ]; then compose ps; fail_stage "no todos los servicios alcanzaron healthy" "Revisa logs (especialmente worker/backend) y corrige la configuración; reanuda el instalador (es idempotente)."; fi
  sleep 2
done
compose exec -T backend node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>{const b=await r.text(); if(!r.ok){console.error(b);process.exit(1)} console.log(b)}).catch(e=>{console.error(e);process.exit(1)})" \
  || fail_stage "healthcheck interno /api/health/ready falló" "Revisa logs del backend y base de datos; reanuda sin borrar volúmenes."
compose exec -T worker node apps/backend/dist/worker/healthcheck.js \
  || fail_stage "worker no superó healthcheck de heartbeat" "Revisa logs del worker (variables comunes/CORS, DB, storage); corrige y reanuda."

echo "[8/9] Registrando versión desplegada (solo tras verificaciones internas)..."
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
{
  echo "deployed_at_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "commit=$COMMIT"
  echo "branch=$BRANCH"
  echo "image_tag=${TAG}"
  echo "app_env=${APP_ENV:-unknown}"
  echo "instance=${INSTANCE}"
} > .deployed-version
chmod 600 .deployed-version
compose ps

echo "[9/9] Verificación externa (DNS/TLS/ Traefik). Un fallo aquí es externo, no invalida los healthchecks internos:"
if curl -fsS --max-time 10 "https://${API_DOMAIN}/api/health/ready" >/dev/null 2>&1; then
  echo "OK: https://${API_DOMAIN}/api/health/ready"
else
  echo "ADVERTENCIA EXTERNA: https://${API_DOMAIN}/api/health/ready no respondió. Verifica DNS/TLS/router Traefik sin modificar Traefik ni DNS desde este script."
fi
if curl -fsS --max-time 10 "https://${ADMIN_DOMAIN}/" >/dev/null 2>&1; then
  echo "OK: https://${ADMIN_DOMAIN}/"
else
  echo "ADVERTENCIA EXTERNA: https://${ADMIN_DOMAIN}/ no respondió. Verifica DNS/TLS/router Traefik."
fi

echo "Instalación completada (sin seed). Siguiente paso: iniciar sesión como SUPER_ADMIN y configurar UNYX Storage por sitio en Configuración → Almacenamiento si se autoriza un proyecto de pruebas."
