#!/usr/bin/env bash
# Genera secretos fuertes en un archivo .env local del VPS sin imprimirlos en pantalla.
# Uso: ENV_FILE=/docker/unyx-commerce/.env.staging bash infrastructure/scripts/generate-env-secrets.sh
# No guarda secretos en Git; el archivo debe tener permisos 600.

set -euo pipefail

ENV_FILE="${1:-${ENV_FILE:-}}"
if [ -z "$ENV_FILE" ] || [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: indica un ENV_FILE existente (copia primero .env.staging.example)" >&2
  exit 1
fi
chmod 600 "$ENV_FILE"

gen_hex() { openssl rand -hex "$1"; }

replace_secret() {
  local name="$1" value="$2"
  if grep -q "^${name}=" "$ENV_FILE"; then
    sed -i.bak "s|^${name}=.*|${name}=${value}|" "$ENV_FILE"
  else
    printf '\n%s=%s\n' "$name" "$value" >> "$ENV_FILE"
  fi
}

if grep -q '^POSTGRES_PASSWORD=CHANGE_THIS' "$ENV_FILE"; then replace_secret POSTGRES_PASSWORD "$(gen_hex 32)"; echo "Actualizado: POSTGRES_PASSWORD"; fi
if grep -q '^JWT_SECRET=CHANGE_THIS' "$ENV_FILE"; then replace_secret JWT_SECRET "$(gen_hex 48)"; echo "Actualizado: JWT_SECRET"; fi
if grep -q '^PAYMENT_ENCRYPTION_KEY=CHANGE_THIS' "$ENV_FILE"; then replace_secret PAYMENT_ENCRYPTION_KEY "$(gen_hex 48)"; echo "Actualizado: PAYMENT_ENCRYPTION_KEY"; fi

rm -f "${ENV_FILE}.bak"
chmod 600 "$ENV_FILE"
echo "Secretos generados/actualizados en $ENV_FILE (no se muestran valores). Revisa y completa SMTP/dominios/API Keys por sitio antes de desplegar."
