# Aprovisionamiento de nuevos clientes — UNYX Commerce (Fase 9B)

**Objetivo:** incorporar un cliente completo desde la interfaz administrativa, sin seed ni intervención de un desarrollador en PostgreSQL.

## 1. Flujo desde cero en el panel

1. Iniciar sesión como `SUPER_ADMIN` en `https://dev.commerce.unyxsolutions.com`.
2. Ir a **Clientes**. Si no existen clientes se muestra el estado vacío **Crear primer cliente**.
3. Pulsar **Crear primer cliente** (o **Nuevo cliente**) y completar:
   - Nombre comercial, razón social, identificación tributaria, correo y teléfono.
   - Slug único, país, moneda, zona horaria y estado inicial.
   - Opcional recomendado: activar **Crear también el primer sitio web** con nombre, slug, dominio principal, entorno y perfil modular (Informativo, Tienda digital, Tienda física, Servicios, Reservas o Mixto).
4. Guardar. Si se creó el sitio, el sistema lo selecciona en el selector superior y abre **`/configuracion-inicial`** con los 17 controles; si no se creó, abre la gestión del cliente con el estado vacío **Crear primer sitio**.
5. En **Clientes → Gestionar** (`/clientes/:tenantId/gestion`):
   - **Sitios web**: crear/editar sitios (nombre, slug, dominio principal, orígenes autorizados, idioma, moneda, zona horaria, entorno, estado) y configurar perfiles/módulos.
   - **Administradores**: **Invitar administrador** con nombre y correo. No se generan contraseñas predeterminadas; se muestra una sola vez un enlace `https://.../activar-admin?token=...` con aviso explícito de entrega manual (`emailSent: false`, SMTP no configurado). Entregar el enlace por un canal seguro; expira en 72 h. El administrador define su contraseña (mín. 12 caracteres, máximo 72 bytes UTF-8, mayúscula, minúscula y número) y luego inicia sesión.
   - **Credenciales Storefront**: seleccionar sitio, **Nueva credencial**, definir orígenes permitidos. Guardar la clave privada mostrada una sola vez en el backend del sitio externo (header `x-storefront-key` o `Authorization: Bearer`; nunca en `VITE_`/`NEXT_PUBLIC_`). Rotar revoca la anterior; revocar invalida el acceso.
   - **Almacenamiento**: pulsar **Almacenamiento** en el sitio para abrir la pantalla existente con el sitio ya seleccionado (local inicial, S3 o UNYX Storage existente con API Key cifrada, prueba de conexión, `projectId` y estadísticas).
6. En **Asistente de configuración** (`/configuracion-inicial`) completar los 17 controles. Los módulos deshabilitados aparecen como **No aplica**; habilitar un módulo se refleja en backend (403 `MODULE_DISABLED` cuando está apagado) y en la navegación/acciones del frontend.
7. Administrar estados:
   - **Suspender cliente/sitio** con confirmación: bloquea Storefront y nuevas operaciones comerciales, conserva historial; **Activar/Reactivar** restaura el servicio.
   - **Desactivar administrador**: invalida sesiones; **Enlace de restablecimiento**: invalida sesiones activas y permite nueva contraseña en 2 h.
8. Si un cliente necesita más sitios, crearlos desde su gestión. Cada sitio tiene módulos, almacenamiento y credenciales independientes. Todo queda aislado por `tenantId`/`siteId` y auditado.

## 2. Actualización en VPS `/docker/unyx-commerce` (entrega manual)

> **No ejecutar desde este entorno.** No se tocó VPS, DNS, Traefik ni la web de Pao. La migración conserva la base de staging y el SUPER_ADMIN existente; no usar seed para resolver clientes vacíos.

### 2.1 Requisitos y cambios

- **Migración nueva:** `apps/backend/prisma/migrations/20261231233000_phase9b_multitenant_provisioning/migration.sql` (`ALTER TYPE SiteStatus ADD VALUE 'SUSPENDED'`, columnas nuevas, `SiteModuleConfig`, `AdminAccessToken`, `StorefrontCredential`, `AdminAuditLog` ampliado, índice único `Site_domain_key`).
- **Respaldo previo:** obligatorio (incluye PostgreSQL y archivos). La migración añade `UNIQUE (Site.domain)`; en staging el contexto indica cero clientes/sitios, pero verificar duplicados antes si se reutiliza otra base.
- **Reconstrucción de imágenes:** sí. Cambian backend (Prisma schema/client, servicios, middleware), shared-schemas/shared-types y frontend (panel de clientes, gestión, activación, módulos).
- **Variables de entorno:** no se requieren variables nuevas obligatorias. Se mantienen `DATABASE_URL`, secretos, `CORS_ORIGIN`, dominios, `STORAGE_PROVIDER=local` y SMTP staging existentes. `STOREFRONT_ALLOWED_ORIGINS` aplica a CORS público como hasta ahora.
- **No ejecutar:** seed, `bootstrap-admin.js --confirm` (ya existe SUPER_ADMIN), `docker compose down -v`, `prisma migrate reset`.

### 2.2 Secuencia exacta (método automatizado seguro)

```bash
cd /docker/unyx-commerce

# 1) Inspección y respaldo
git status
git log --oneline -5
docker compose --env-file .env.staging ps
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/backup-full.sh

# 2) Conciliar cambios locales del docker-compose.yml si existen (el árbol debe quedar limpio;
#    conservar respaldo del compose local y no borrar .env ni volúmenes)
cp docker-compose.yml /root/unyx-commerce-docker-compose.pre9b.$(date -u +%Y%m%dT%H%M%SZ).bak

# 3) Actualización controlada: pull ff-only, tag nuevo, build, respaldo, migración, recreación y healthchecks
CONFIRM_UPDATE=APPLY CONFIRM_MIGRATION=APPLY \
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/update-git.sh

# 4) Verificación
docker compose --env-file .env.staging ps
docker compose --env-file .env.staging logs --tail=100 backend worker
curl -fsS https://api.dev.commerce.unyxsolutions.com/api/health/ready
```

`update-git.sh` actualiza `git fetch`/`pull --ff-only`, cambia `UNYX_COMMERCE_IMAGE_TAG` en `.env.staging`, ejecuta `docker compose config`/`build`, `migrate.sh` (con `CONFIRM_MIGRATION=APPLY` y respaldo previo), recrea servicios con `up -d` sin `down -v` y verifica salud. No ejecuta bootstrap ni seed.

### 2.3 Secuencia manual equivalente (si el compose local diverge o se prefiere paso a paso)

```bash
cd /docker/unyx-commerce
git status && git diff -- docker-compose.yml
# Respaldar y conciliar docker-compose.yml local antes de continuar (no reset --hard).

PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/backup-full.sh

git fetch --prune origin
git pull --ff-only origin main

bash infrastructure/scripts/validate-env.sh .env.staging vps
NEW_TAG="$(date -u +%Y%m%d%H%M%S)-$(git rev-parse --short HEAD)"
sed -i "s/^UNYX_COMMERCE_IMAGE_TAG=.*/UNYX_COMMERCE_IMAGE_TAG=${NEW_TAG}/" .env.staging

docker compose --env-file .env.staging config >/dev/null
docker compose --env-file .env.staging build

CONFIRM_MIGRATION=APPLY PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  bash infrastructure/scripts/migrate.sh

docker compose --env-file .env.staging up -d backend worker frontend

docker compose --env-file .env.staging ps
curl -fsS https://api.dev.commerce.unyxsolutions.com/api/health/ready
curl -fsS -o /dev/null -w '%{http_code}\n' https://dev.commerce.unyxsolutions.com/
```

### 2.4 Post-validación funcional y rollback

1. Iniciar sesión con el SUPER_ADMIN existente; verificar que **Clientes** muestra estado vacío **Crear primer cliente** si staging no tiene clientes.
2. Crear cliente/sitio de prueba, invitar administrador, abrir enlace `/activar-admin` en incógnito, iniciar sesión con el nuevo administrador, configurar módulos y verificar que un módulo deshabilitado devuelve 403 en API y no aparece en el menú.
3. Confirmar `/api/health/ready` y heartbeat del worker; conservar SUPER_ADMIN y datos existentes.
4. **Rollback de aplicación:** fijar en `.env.staging` el `UNYX_COMMERCE_IMAGE_TAG` anterior (guardado antes del cambio o tomado de `.deployed-version`) y ejecutar `docker compose --env-file .env.staging up -d --no-build`. Las migraciones no se revierten automáticamente; restaurar respaldo solo si es imprescindible y con autorización.
5. Si la migración falla por dominio duplicado, no forzar: restaurar/limpiar dato duplicado con respaldo verificado antes de reintentar.
