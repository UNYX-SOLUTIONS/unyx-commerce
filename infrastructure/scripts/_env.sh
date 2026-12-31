# Lectura segura y compatible de archivos .env para scripts Bash.
# No ejecuta el contenido del archivo (sin source/eval): parsea KEY=VALUE,
# soporta comillas simples/dobles y exporta variables al entorno del script.
# Uso:
#   . "$(dirname "$0")/_env.sh"
#   load_env_file "/ruta/.env.staging"

load_env_file() {
  local env_file="$1"
  local line key value line_no=0
  if [ ! -f "$env_file" ]; then
    echo "ERROR: no existe el archivo de entorno: $env_file" >&2
    return 1
  fi
  while IFS= read -r line || [ -n "$line" ]; do
    line_no=$((line_no + 1))
    line="${line%$'\r'}"
    if [[ "$line" =~ ^[[:space:]]*$ ]]; then continue; fi
    if [[ "$line" =~ ^[[:space:]]*# ]]; then continue; fi
    if [[ ! "$line" =~ ^[[:space:]]*([A-Z][A-Z0-9_]*)=(.*)$ ]]; then
      echo "ERROR: $env_file línea $line_no: formato inválido; se esperaba CLAVE=valor (no se ejecuta el archivo)" >&2
      return 1
    fi
    key="${BASH_REMATCH[1]}"
    value="${BASH_REMATCH[2]}"
    if [ "${#value}" -ge 2 ] && [ "${value:0:1}" = '"' ] && [ "${value: -1}" = '"' ]; then
      value="${value:1:${#value}-2}"
      value="${value//\\\"/\"}"
      value="${value//\\\\/\\}"
    elif [ "${#value}" -ge 2 ] && [ "${value:0:1}" = "'" ] && [ "${value: -1}" = "'" ]; then
      value="${value:1:${#value}-2}"
    else
      if [[ "$value" =~ [[:space:]] ]] || [[ "$value" == *'('* ]] || [[ "$value" == *')'* ]] || [[ "$value" == *'$'* ]] || [[ "$value" == *'`'* ]] || [[ "$value" == *';'* ]] || [[ "$value" == *'&'* ]] || [[ "$value" == *'|'* ]] || [[ "$value" == *'<'* ]] || [[ "$value" == *'>'* ]] || [[ "$value" == *'"'* ]] || [[ "$value" == *"'"* ]]; then
        echo "ERROR: $env_file línea $line_no: $key contiene espacios o caracteres especiales sin comillas; usa comillas (ej. KEY=\"valor con espacios\")" >&2
        return 1
      fi
    fi
    export "$key=$value"
  done < "$env_file"
  return 0
}
