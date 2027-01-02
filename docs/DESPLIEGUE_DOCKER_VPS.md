# Despliegue Docker / VPS detrás de Traefik

> **Estado:** arquitectura y archivos preparados. **No se ejecutó validación Docker real en esta máquina porque `docker` no está instalado** (`docker command not found`). No desplegar a producción hasta completar las validaciones pendientes de la sección 8.

## 1. Arquitectura objetivo

```mermaid
flowchart TB
  Internet --> Traefik[Traefik VPS · HTTPS/Let's Encrypt]
  Traefik --> Frontend[unyx-commerce-frontend · nginx]
  Frontend --> Backend[unyx-commerce-backend · Express/Prisma]
  Backend --> Postgres[(unyx-commerce-db · PostgreSQL 16)]
  Worker[unyx-commerce-worker] --> Postgres
  Backend --> Volumes[(uploads_data + private_uploads_data)]
  Worker --> Volumes
  subgraph Red interna
    Backend
    Worker
    Postgres
  end
```

- Solo `frontend` publica puerto local (`127.0.0.1:${COMMERCE_HTTP_PORT}`) y expone labels Traefik en la red `unyx-commerce-front`.
- `postgres` **no publica puertos** en el compose base; solo es accesible por `unyx-commerce-back`.
- `backend` y `worker` comparten `unyx-commerce-back`; backend también está en front para el proxy nginx.
- Traefik debe estar conectado a la red `unyx-commerce-front` (o ajustar `traefik.docker.network` y labels al nombre de red de Traefik).

## 2. Archivos de entorno separados

| Entorno | Archivo de ejemplo | Compose | Mailpit/Sandbox |
|---|---|---|---|
| Desarrollo/pruebas | `.env.development.example` | `docker-compose.yml` + `docker-compose.dev.yml` | **Sí** (exclusivo dev) |
| Staging | `.env.staging.example` | `docker-compose.yml` | **No** |
| Producción | `.env.production.example` | `docker-compose.yml` | **No** |

Copiar el ejemplo a `.env.development`, `.env.staging` o `.env.production` (fuera de Git) y completar secretos reales. El backend rechaza arrancar en producción con secretos placeholder, CORS no HTTPS, Sandbox activo o hosts SMTP Mailpit/localhost.

## 3. Dockerfiles y endurecimiento

- `apps/backend/Dockerfile`: build TypeScript + Prisma, directorios `/data/uploads` y `/data/private`, `USER node`, `NODE_ENV=production`; no ejecuta migraciones ni seed al iniciar.
- `apps/frontend/Dockerfile`: build Vite + nginx; `apps/frontend/nginx.conf` con proxy `/api`, cabeceras de seguridad, gzip y cache inmutable de assets.
- Healthchecks: frontend (`wget /`), backend (`GET /api/health`), worker (`kill -0 1`), PostgreSQL (`pg_isready`).
- Límites de recursos (`mem_limit`/`cpus`), logs JSON rotados (10 MB × 5), `restart: unless-stopped`, `init: true`, `no-new-privileges` y `stop_grace_period`.
- Volúmenes persistentes con nombre: `unyx_commerce_postgres_data`, `unyx_commerce_uploads_data`, `unyx_commerce_private_uploads_data`.

## 4. Comandos de desarrollo (host con Docker)

```bash
cp .env.development.example .env.development
# completar secretos locales si se desea
docker compose -f docker-compose.yml -f docker-compose.dev.yml --env-file .env.development up -d --build
docker compose --env-file .env.development exec backend pnpm --filter @unyx-commerce/backend prisma:deploy
docker compose --env-file .env.development exec backend pnpm --filter @unyx-commerce/backend prisma:seed
docker compose --env-file .env.development ps
```

En dev se exponen solo en loopback: frontend `127.0.0.1:8090`, PostgreSQL `127.0.0.1:5434`, Mailpit `127.0.0.1:8025/1025`.

## 5. Flujo de despliegue staging/producción (pendiente de validar)

```bash
cp .env.staging.example .env.staging
# editar secretos, dominio y SMTP; nunca subir .env a Git
docker compose --env-file .env.staging config >/dev/null   # validación pendiente en host con Docker
docker compose --env-file .env.staging pull
docker compose --env-file .env.staging build
ENV_FILE=.env.staging PROJECT_DIR=/docker/unyx-commerce CONFIRM_MIGRATION=APPLY \
  bash infrastructure/scripts/migrate.sh
docker compose --env-file .env.staging up -d
docker compose --env-file .env.staging ps
```

Para actualizaciones en el VPS, el punto único de entrada es `bash deploy.sh` en la raíz (Fase 9B.1/9B.2/9B.3): encadena validaciones, respaldo verificado, preservación de imágenes/Compose, build secuencial, migraciones Prisma solo pendientes con imagen objetivo determinista y validación repo↔imagen↔PostgreSQL, arranque de backend/worker/frontend sin tocar PostgreSQL y verificaciones internas/externas. Ver `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`, `docs/FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md` y `docs/FASE9B_3_CONSISTENCIA_MIGRACIONES.md`. Variables nuevas con default seguro (`MEDIA_MAX_UPLOAD_MB=15`, `DIGITAL_MAX_UPLOAD_MB=100`, `VITE_UPLOAD_TIMEOUT_MS=900000`, `VITE_DOWNLOAD_TIMEOUT_MS=900000` opcional); `.env` existente sigue funcionando. Fase 9B.4 no requiere migraciones y reconstruye el frontend con `nginx-logging.conf` seguro (`unyx_safe` sin Referer/Authorization/query sensible) y el backend con streaming privado autenticado. Para producción se debe además:

1. Verificar que Traefik resuelve el certificado TLS y que solo 80/443 están públicos.
2. Confirmar que PostgreSQL no aparece en `docker compose port postgres` ni en el firewall.
3. Configurar SMTP real y `SMTP_ALLOWED_HOSTS` sin mailpit/localhost; mantener Sandbox deshabilitado.
4. Configurar pasarela real (Fase 7C) antes de cobrar.
5. Ejecutar backup y prueba de restauración aislada en el VPS.

## 6. Configuración productiva de ejemplo

- `CORS_ORIGIN=https://commerce.unyxsolutions.com`, `APP_DOMAIN=commerce.unyxsolutions.com`.
- `JWT_SECRET` y `PAYMENT_ENCRYPTION_KEY` aleatorios (>=32/24 caracteres, sin placeholders).
- `PAYMENTS_SANDBOX_ENABLED=false`, `NOTIFICATIONS_SANDBOX_ENABLED=false`.
- `VITE_PAO_PREVIEW_URL` apuntando a la URL pública del frontend Pao con `?cmsPreview=1` (o variable de build correspondiente).
- La tienda Pao Barzallo es un frontend separado (`demos_unyx`): debe compilarse con `VITE_UNYX_API_URL`/`VITE_UNYX_SITE_KEY` apuntando al API público y servirse tras Traefik; no forma parte del contenedor de administración de este repositorio.

## 7. Build local de imágenes (no ejecutado; sin Docker)

Pendiente ejecutar en host con Docker:

```bash
docker compose --env-file .env.development build
docker compose --env-file .env.development up -d
docker compose --env-file .env.development exec backend pnpm --filter @unyx-commerce/backend test
```

## 8. Validaciones pendientes antes de producción

- [ ] `docker compose config` para dev/staging/producción.
- [ ] Build de imágenes backend/frontend.
- [ ] Arranque completo con healthchecks y migraciones/seed.
- [ ] E2E A–F contra contenedores (no solo host local).
- [ ] Restauración con `pg_dump/pg_restore` mediante `backup-full.sh`/`restore-backup.sh`.
- [ ] Prueba de Traefik TLS, red compartida y firewall (PostgreSQL/Mailpit no públicos).
- [ ] Configurar pasarela real (Fase 7C), SMTP productivo y credenciales oficiales.
