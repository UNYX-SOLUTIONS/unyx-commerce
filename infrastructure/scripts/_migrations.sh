# Utilidades de validación determinista de imagen y consistencia de migraciones Prisma.
# Sin efectos secundarios sobre servicios/base de datos: solo lectura e inventario.
# Requiere bash 4+, docker, sha256sum.

# Inventario de migraciones del repositorio objetivo: name|sha256(migration.sql)
migration_repo_inventory() {
  local migrations_dir="$1"
  [ -d "$migrations_dir" ] || return 1
  local dir name checksum
  for dir in "$migrations_dir"/*; do
    [ -d "$dir" ] || continue
    [ -f "$dir/migration.sql" ] || continue
    name="$(basename "$dir")"
    checksum="$(sha256sum "$dir/migration.sql" | awk '{print $1}')"
    printf '%s|%s\n' "$name" "$checksum"
  done | LC_ALL=C sort -t'|' -k1,1
}

# Inventario de migraciones incluidas dentro de una imagen backend concreta.
# Usa la imagen explícita (no Compose) y Node del propio contenedor; no toca la BD.
migration_image_inventory() {
  local image_ref="$1"
  local js='const fs=require("fs"),path=require("path"),crypto=require("crypto");const dir="/workspace/apps/backend/prisma/migrations";if(!fs.existsSync(dir)){process.exit(2)}const out=[];for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(!e.isDirectory())continue;const f=path.join(dir,e.name,"migration.sql");if(!fs.existsSync(f))continue;const h=crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");out.push(e.name+"|"+h)}out.sort();if(out.length)process.stdout.write(out.join("\n")+"\n");'
  docker run --rm --entrypoint node "$image_ref" -e "$js"
}

# Ejecuta una consulta SQL de solo lectura dentro del contenedor PostgreSQL.
# La contraseña se obtiene del entorno del propio contenedor (no viaja en argumentos).
migration_db_psql() {
  local container="$1" sql="$2"
  docker exec "$container" sh -c 'cd /tmp; PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -At -F "|" -c "$1"' sh "$sql"
}

# Inventario de _prisma_migrations: name|checksum|finished_at|rolled_back_at|applied_steps_count
# Si la tabla no existe (BD nueva) devuelve vacío con éxito.
migration_db_inventory() {
  local container="$1"
  local exists_sql="SELECT CASE WHEN to_regclass('public._prisma_migrations') IS NULL THEN 'NO_TABLE' ELSE 'TABLE' END;"
  local exists_out
  if ! exists_out="$(migration_db_psql "$container" "$exists_sql" 2>&1)"; then
    echo "ERROR: no fue posible consultar PostgreSQL (${container}) para leer el historial de migraciones" >&2
    return 1
  fi
  if printf '%s' "$exists_out" | grep -q '^NO_TABLE'; then
    return 0
  fi
  if ! printf '%s' "$exists_out" | grep -q '^TABLE'; then
    echo "ERROR: respuesta inesperada al comprobar _prisma_migrations en PostgreSQL" >&2
    return 1
  fi
  local rows_sql="SELECT migration_name, COALESCE(checksum, ''), COALESCE(finished_at::text, ''), COALESCE(rolled_back_at::text, ''), COALESCE(applied_steps_count, 0)::text FROM public._prisma_migrations ORDER BY migration_name;"
  local rows_out
  if ! rows_out="$(migration_db_psql "$container" "$rows_sql" 2>&1)"; then
    echo "ERROR: no fue posible leer _prisma_migrations en PostgreSQL" >&2
    return 1
  fi
  printf '%s\n' "$rows_out" | sed '/^[[:space:]]*$/d'
}

# Compara tres fuentes (repo, imagen, BD) y emite propiedades KEY=VALUE.
# Uso: migration_evaluate <repo_file> <image_file> <image_available yes/no> <db_file> <db_available yes/no>
migration_evaluate() {
  local repo_file="$1" image_file="$2" image_available="$3" db_file="$4" db_available="$5"
  local -A repo_chk=() image_chk=() applied_chk=() applied_seen=() failed_seen=() rolled_seen=() db_row_count=()
  local -a repo_names=() image_names=() pending_names=() image_missing=() image_extra=() image_checksum=()
  local -a failed_names=() rolled_names=() db_unknown=() db_checksum=() db_duplicates=() order_issues=()

  local line name chk finished rolled steps
  if [ -f "$repo_file" ]; then
    while IFS='|' read -r name chk || [ -n "${name:-}" ]; do
      name="${name%$'\r'}"; chk="${chk%$'\r'}"
      [ -n "$name" ] || continue
      repo_names+=("$name")
      repo_chk["$name"]="$chk"
    done < "$repo_file"
  fi

  if [ "$image_available" = "yes" ] && [ -f "$image_file" ]; then
    while IFS='|' read -r name chk || [ -n "${name:-}" ]; do
      name="${name%$'\r'}"; chk="${chk%$'\r'}"
      [ -n "$name" ] || continue
      image_names+=("$name")
      image_chk["$name"]="$chk"
    done < "$image_file"
  fi

  if [ "$db_available" = "yes" ] && [ -f "$db_file" ]; then
    while IFS='|' read -r name chk finished rolled steps || [ -n "${name:-}" ]; do
      name="${name%$'\r'}"; chk="${chk%$'\r'}"; finished="${finished%$'\r'}"; rolled="${rolled%$'\r'}"; steps="${steps%$'\r'}"
      [ -n "$name" ] || continue
      db_row_count["$name"]=$(( ${db_row_count["$name"]:-0} + 1 ))
      if [ -n "$rolled" ]; then
        rolled_seen["$name"]=1
      elif [ -z "$finished" ]; then
        failed_seen["$name"]=1
      else
        applied_seen["$name"]=$(( ${applied_seen["$name"]:-0} + 1 ))
        applied_chk["$name"]="$chk"
      fi
    done < "$db_file"
  fi

  for name in "${!applied_seen[@]}"; do
    if [ "${applied_seen[$name]}" -gt 1 ]; then db_duplicates+=("$name"); fi
    if [ -z "${repo_chk[$name]+x}" ]; then
      db_unknown+=("$name")
    elif [ "${applied_chk[$name]}" != "${repo_chk[$name]}" ]; then
      db_checksum+=("$name")
    fi
  done
  for name in "${!failed_seen[@]}"; do failed_names+=("$name"); done
  for name in "${!rolled_seen[@]}"; do rolled_names+=("$name"); done

  local image_available_state="yes"
  if [ "$image_available" != "yes" ]; then image_available_state="no"; fi
  if [ "$image_available_state" = "yes" ]; then
    for name in "${repo_names[@]}"; do
      if [ -z "${image_chk[$name]+x}" ]; then
        image_missing+=("$name")
      elif [ "${image_chk[$name]}" != "${repo_chk[$name]}" ]; then
        image_checksum+=("$name")
      fi
    done
    for name in "${image_names[@]}"; do
      if [ -z "${repo_chk[$name]+x}" ]; then image_extra+=("$name"); fi
    done
  fi

  local idx=0 last_applied_pos=-1 first_pending_pos=999999
  for name in "${repo_names[@]}"; do
    if [ -z "${applied_seen[$name]+x}" ]; then
      pending_names+=("$name")
      if [ "$idx" -lt "$first_pending_pos" ]; then first_pending_pos="$idx"; fi
    else
      if [ "$idx" -gt "$last_applied_pos" ]; then last_applied_pos="$idx"; fi
    fi
    idx=$((idx + 1))
  done
  if [ "$last_applied_pos" -gt "$first_pending_pos" ]; then order_issues+=("applied_non_prefix"); fi

  local state="CONSISTENT"
  if [ "$db_available" != "yes" ] || [ "$image_available_state" != "yes" ]; then
    state="UNVERIFIED"
  elif [ "${#image_missing[@]}" -gt 0 ] || [ "${#image_extra[@]}" -gt 0 ] || [ "${#image_checksum[@]}" -gt 0 ]; then
    state="IMAGE_MISMATCH"
  elif [ "${#failed_names[@]}" -gt 0 ] || [ "${#rolled_names[@]}" -gt 0 ]; then
    state="MIGRATION_FAILED"
  elif [ "${#db_unknown[@]}" -gt 0 ] || [ "${#db_checksum[@]}" -gt 0 ] || [ "${#db_duplicates[@]}" -gt 0 ] || [ "${#order_issues[@]}" -gt 0 ]; then
    state="SCHEMA_INCONSISTENT"
  elif [ "${#pending_names[@]}" -gt 0 ]; then
    state="PENDING_MIGRATIONS"
  fi

  local IFS=','
  local applied_count=0
  for name in "${!applied_seen[@]}"; do applied_count=$((applied_count + 1)); done
  printf 'STATE=%s\n' "$state"
  printf 'REPO_COUNT=%s\n' "${#repo_names[@]}"
  printf 'IMAGE_COUNT=%s\n' "${#image_names[@]}"
  printf 'IMAGE_AVAILABLE=%s\n' "$image_available_state"
  printf 'DB_AVAILABLE=%s\n' "$db_available"
  printf 'APPLIED_COUNT=%s\n' "$applied_count"
  printf 'PENDING_COUNT=%s\n' "${#pending_names[@]}"
  printf 'PENDING_NAMES=%s\n' "${pending_names[*]}"
  printf 'IMAGE_MISSING_NAMES=%s\n' "${image_missing[*]}"
  printf 'IMAGE_EXTRA_NAMES=%s\n' "${image_extra[*]}"
  printf 'IMAGE_CHECKSUM_MISMATCH=%s\n' "${image_checksum[*]}"
  printf 'DB_UNKNOWN_NAMES=%s\n' "${db_unknown[*]}"
  printf 'DB_CHECKSUM_MISMATCH=%s\n' "${db_checksum[*]}"
  printf 'DB_DUPLICATE_NAMES=%s\n' "${db_duplicates[*]}"
  printf 'FAILED_NAMES=%s\n' "${failed_names[*]}"
  printf 'ROLLED_BACK_NAMES=%s\n' "${rolled_names[*]}"
  printf 'ORDER_ISSUES=%s\n' "${order_issues[*]}"
}

# Valida que el tag objetivo exista como imagen y que Compose resuelva exactamente esa imagen para backend.
migration_validate_target_image() {
  local instance="$1" tag="$2" env_file="$3"
  if [ -z "$tag" ]; then
    echo "ERROR: no hay tag de imagen objetivo (UNYX_COMMERCE_IMAGE_TAG/MIGRATION_IMAGE_TAG vacío)" >&2
    return 1
  fi
  local expected="${instance}-backend:${tag}"
  if ! docker image inspect "$expected" >/dev/null 2>&1; then
    echo "ERROR: la imagen objetivo $expected no existe localmente; no se ejecutan migraciones" >&2
    return 1
  fi
  local effective="" rendered=""
  # INC-18: consulta estructurada del servicio backend (no la primera imagen global de Compose).
  rendered="$(UNYX_COMMERCE_IMAGE_TAG="$tag" docker compose --env-file "$env_file" config backend 2>/dev/null || true)"
  effective="$(printf '%s\n' "$rendered" | awk '
    /^services:[[:space:]]*$/ { in_services=1; next }
    in_services && /^  backend:[[:space:]]*$/ { in_backend=1; next }
    in_backend && /^  [A-Za-z0-9_-]+:[[:space:]]*$/ { exit }
    in_backend && /^[[:space:]]+image:[[:space:]]*/ {
      sub(/^[[:space:]]+image:[[:space:]]*/, "");
      gsub(/["'"'"']/, "");
      gsub(/\r/, "");
      print;
      exit
    }
  ')"
  effective="$(printf '%s' "$effective" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
  if [ -z "$effective" ]; then
    echo "ERROR: no fue posible resolver la imagen efectiva de backend en Compose; se abortan las migraciones" >&2
    return 1
  fi
  if [ "$effective" != "$expected" ]; then
    echo "ERROR: IMAGE_MISMATCH: la imagen efectiva de Compose para backend ('$effective') no coincide con la imagen objetivo ('$expected'); se abortan las migraciones" >&2
    return 1
  fi
  echo "Imagen objetivo validada: $expected (Compose efectivo: $effective)"
  return 0
}

# Imprime un resumen legible de las propiedades emitidas por migration_evaluate.
migration_print_summary() {
  local eval_file="$1"
  local state repo image applied pending pending_names
  state="$(sed -n 's/^STATE=//p' "$eval_file" | tail -n 1)"
  repo="$(sed -n 's/^REPO_COUNT=//p' "$eval_file" | tail -n 1)"
  image="$(sed -n 's/^IMAGE_COUNT=//p' "$eval_file" | tail -n 1)"
  applied="$(sed -n 's/^APPLIED_COUNT=//p' "$eval_file" | tail -n 1)"
  pending="$(sed -n 's/^PENDING_COUNT=//p' "$eval_file" | tail -n 1)"
  pending_names="$(sed -n 's/^PENDING_NAMES=//p' "$eval_file" | tail -n 1)"
  echo "Estado de consistencia de migraciones: ${state:-UNVERIFIED}"
  echo "Migraciones esperadas en repositorio: ${repo:-?}"
  echo "Migraciones presentes en imagen objetivo: ${image:-?}"
  echo "Migraciones aplicadas en PostgreSQL: ${applied:-?}"
  echo "Migraciones pendientes (${pending:-?})${pending_names:+: $pending_names}"
}
