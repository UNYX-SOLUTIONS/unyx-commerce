#!/usr/bin/env bash
# Validación previa de configuración VPS/local. No imprime valores de variables.
# Uso: bash infrastructure/scripts/validate-env.sh /ruta/.env.staging [vps|local]
# Exit != 0 con mensajes comprensibles si falta una variable, hay placeholders,
# secretos inválidos, valores incompatibles con Bash/Compose o combinaciones inseguras.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$SCRIPT_DIR/_env.sh"

ENV_FILE="${1:-}"
PROFILE="${2:-vps}"
if [ -z "$ENV_FILE" ] || [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: uso: validate-env.sh <archivo.env> [vps|local]" >&2
  exit 1
fi

if ! load_env_file "$ENV_FILE" >/dev/null; then
  echo "ERROR: el archivo $ENV_FILE no es compatible con la lectura segura/Bash" >&2
  exit 1
fi

errors=0
fail() { echo "ERROR: $1" >&2; errors=$((errors + 1)); }
require_var() { local name="$1" value; value="$(printenv "$name" 2>/dev/null || true)"; if [ -z "$value" ]; then fail "Falta variable requerida: $name"; fi; }
is_https() { [[ "$1" =~ ^https:// ]]; }

for v in APP_ENV NODE_ENV INSTANCE_NAME COMPOSE_PROJECT_NAME POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD JWT_SECRET PAYMENT_ENCRYPTION_KEY ADMIN_DOMAIN API_DOMAIN CORS_ORIGIN TRAEFIK_NETWORK TRAEFIK_ENTRYPOINT TRAEFIK_CERTRESOLVER STORAGE_PROVIDER VITE_API_URL VITE_APP_NAME; do
  require_var "$v"
done

case "${APP_ENV:-}" in development|staging|production) ;; *) fail "APP_ENV debe ser development, staging o production";; esac
case "${NODE_ENV:-}" in development|test|production) ;; *) fail "NODE_ENV debe ser development, test o production";; esac
case "${STORAGE_PROVIDER:-}" in local|s3|unyx) ;; *) fail "STORAGE_PROVIDER debe ser local, s3 o unyx";; esac
for limit_var in MAX_UPLOAD_MB MEDIA_MAX_UPLOAD_MB DIGITAL_MAX_UPLOAD_MB; do
  limit_value="$(printenv "$limit_var" 2>/dev/null || true)"
  if [ -n "$limit_value" ]; then
    if ! [[ "$limit_value" =~ ^[0-9]+$ ]] || [ "$limit_value" -lt 1 ] || [ "$limit_value" -gt 100 ]; then
      fail "$limit_var debe ser un entero entre 1 y 100 (MB)"
    fi
  fi
done
for timeout_var in UNYX_STORAGE_TIMEOUT_MS VITE_UPLOAD_TIMEOUT_MS VITE_DOWNLOAD_TIMEOUT_MS; do
  timeout_value="$(printenv "$timeout_var" 2>/dev/null || true)"
  if [ -n "$timeout_value" ]; then
    if ! [[ "$timeout_value" =~ ^[0-9]+$ ]] || [ "$timeout_value" -lt 1000 ]; then
      fail "$timeout_var debe ser un entero positivo en milisegundos (>=1000)"
    fi
  fi
done

if [ "${STORAGE_PROVIDER:-}" = "unyx" ]; then
  require_var UNYX_STORAGE_API_URL
  if ! [[ "${UNYX_STORAGE_API_URL:-}" =~ ^https?:// ]]; then fail "UNYX_STORAGE_API_URL debe ser una URL http(s) válida"; fi
  if [ "${APP_ENV:-}" = "production" ] && ! is_https "${UNYX_STORAGE_API_URL:-}"; then fail "UNYX_STORAGE_API_URL debe usar HTTPS en producción"; fi
fi
if [ "${STORAGE_PROVIDER:-}" = "local" ]; then
  # Almacenamiento local inicial no requiere API Key global de UNYX Storage.
  :
fi
if [ "${STORAGE_PROVIDER:-}" = "s3" ]; then
  for v in STORAGE_S3_ENDPOINT STORAGE_S3_BUCKET STORAGE_S3_ACCESS_KEY STORAGE_S3_SECRET_KEY; do require_var "$v"; done
fi

if [ "$PROFILE" = "vps" ]; then
  if grep -Eq 'CHANGE_THIS|CHANGE_ME' "$ENV_FILE"; then fail "$ENV_FILE contiene placeholders CHANGE_THIS/CHANGE_ME; genera/completa secretos reales"; fi
fi

if [ "${NODE_ENV:-}" = "production" ]; then
  jwt_len=0; if [ -n "${JWT_SECRET:-}" ]; then jwt_len=${#JWT_SECRET}; fi
  payment_key_len=0; if [ -n "${PAYMENT_ENCRYPTION_KEY:-}" ]; then payment_key_len=${#PAYMENT_ENCRYPTION_KEY}; fi
  if [ "$jwt_len" -lt 32 ]; then fail "JWT_SECRET debe tener al menos 32 caracteres en producción/staging"; fi
  if [ "$payment_key_len" -lt 24 ]; then fail "PAYMENT_ENCRYPTION_KEY debe tener al menos 24 caracteres en producción/staging"; fi
  if ! is_https "${CORS_ORIGIN:-}"; then fail "CORS_ORIGIN debe usar HTTPS cuando NODE_ENV=production"; fi
fi

if [ "${APP_ENV:-}" = "production" ]; then
  if [ "${PAYMENTS_SANDBOX_ENABLED:-false}" = "true" ]; then fail "PAYMENTS_SANDBOX_ENABLED debe ser false en producción"; fi
  if [ "${NOTIFICATIONS_SANDBOX_ENABLED:-false}" = "true" ]; then fail "NOTIFICATIONS_SANDBOX_ENABLED debe ser false en producción"; fi
  if [[ "${SMTP_ALLOWED_HOSTS:-}" =~ (mailpit|localhost|127\.0\.0\.1) ]]; then fail "SMTP_ALLOWED_HOSTS no puede incluir Mailpit/localhost en producción"; fi
  if [ -n "${STOREFRONT_ALLOWED_ORIGINS:-}" ] && ! is_https "${STOREFRONT_ALLOWED_ORIGINS}"; then fail "STOREFRONT_ALLOWED_ORIGINS debe usar HTTPS en producción"; fi
  case "${STOREFRONT_ALLOWED_ORIGINS:-}" in *localhost*|*127.0.0.1*) fail "STOREFRONT_ALLOWED_ORIGINS no puede incluir localhost en producción";; esac
fi

if [ "$errors" -gt 0 ]; then
  echo "Validación fallida: $errors problema(s) en $ENV_FILE (los valores no se muestran)." >&2
  exit 1
fi
echo "OK: $ENV_FILE válido para perfil $PROFILE (variables requeridas y reglas de seguridad verificadas; valores no mostrados)."
