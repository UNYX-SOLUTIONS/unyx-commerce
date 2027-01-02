# Fase 10B — Rectificación de arquitectura e independización de Pao Barzallo

**Fecha:** 2026-01-02  
**Decisión definitiva:** Headless Commerce con repositorios y despliegues independientes. Se cancela la centralización de Storefronts dentro de `unyx_commerce`; Commerce conserva el motor comercial/API y Pao Barzallo vive en su propio repositorio (`https://github.com/UNYX-SOLUTIONS/pao-barzallo.git`, rama `main`).  
**Respaldo local previo a retirar cambios:** `D:\Trabajos\_UNYX\_backups\fase10b_rectificacion_20270102T171500Z` (copia de `storefronts/pao-barzallo`, `packages/storefront-bff`, CLI, docs, patch de cambios rastreados, logs antiguos y archivos legacy del demo).

## 1. Auditoría inicial
- Commerce: rama `main`, base `46a43a0`; cambios locales de centralización (storefronts/BFF/CLI/docs/lockfile/INC-18) y `demos_unyx` intacto en `de3b9d5`.
- Nuevo repo Pao: `D:\Trabajos\_UNYX\luxviajes\pao-barzallo`, remoto `origin` = `https://github.com/UNYX-SOLUTIONS/pao-barzallo.git`, commit inicial `7755fde`; contenido funcional dentro de `paola_luxviajes_demo/` y `assets/` en raíz.
- Comparación de las tres implementaciones:
  - Código BFF `packages/storefront-bff/src` idéntico a `server/src` del repo Pao; única diferencia en `package.json` (nombre `@unyx-commerce/storefront-bff` vs `@unyx/storefront-bff`).
  - Central aportó mejoras reales en `scripts/deploy-common.sh` (`check_capacity`, lock global de build, `.deploy-pao/<env>/last.env` con `STOREFRONT`, `.deployed-version`), `.gitignore` (`.deployed-version`) y registro de versión; los contextos Compose `../../packages/storefront-bff` eran exclusivos de la arquitectura descartada.
  - `storefront.manifest.json`, `CONTRATO_MANIFIESTO_STOREFRONT.md`, `deploy-storefront.sh` y `packages/storefront-bff` eran exclusivos de la centralización descartada; no se portaron a Pao.

## 2. Pao Barzallo — estructura definitiva
```text
D:\Trabajos\_UNYX\luxviajes\pao-barzallo/
├── assets/                      # conservado sin cambios
├── public/, src/, index.html    # frontend (sin cambios visuales/funcionales)
├── server/                      # BFF propio (@unyx/storefront-bff) + Dockerfile + tests + env examples
├── scripts/deploy-common.sh     # deploy común con mejoras recuperadas
├── deploy-staging.sh, deploy-production.sh
├── docker-compose.staging.yml, docker-compose.production.yml
├── Dockerfile.frontend, nginx.staging.conf, nginx.production.conf
├── .env*.example, .gitignore, .dockerignore
├── package.json, pnpm-lock.yaml, server/package.json, server/pnpm-lock.yaml
├── DEPLOY.md, docs/ARQUITECTURA.md
```
- Contenido de `paola_luxviajes_demo/` movido a la raíz; carpeta contenedora eliminada.
- Descartados `dist/` y estado antiguo `.deploy-pao/logs` (respaldados); `node_modules` no versionado y reinstalado con `--frozen-lockfile`.
- Retirados del repo nuevo los archivos del demo estático histórico (`deploy.sh`, `docker-compose.yml`, `Dockerfile`, `nginx.conf`), que apuntaban al contenedor `paola_luxviajes_demo` y dominio histórico. Siguen intactos en `demos_unyx` y a nivel del demo desplegado; no se modificó `pbarzallo.unyxsolutions.com`.
- Contextos Docker: BFF `./server`, frontend `.`; sin referencias a `unyx_commerce`, `demos_unyx`, `packages/storefront-bff` ni `../../`.
- Infraestructura definitiva: DEV `/docker/unyx-storefronts/pao-barzallo/dev` (`dev.pbarzallo.unyxsolutions.com`, API `https://api.dev.commerce.unyxsolutions.com`); PROD `/docker/unyx-storefronts/pao-barzallo/prod` (`www.paobarzallo.com`, API `https://api.commerce.unyxsolutions.com`). Proyectos/contenedores/imágenes/redes/credenciales por entorno; BFF sin puertos host; Traefik solo frontend.

## 3. Mejoras recuperadas de la centralización
- `server/src` sin cambios funcionales adicionales (no se creó SDK/paquete separado).
- `scripts/deploy-common.sh` (portado desde la versión central):
  - `check_capacity`: `MIN_FREE_MEM_MB=512`, `MIN_FREE_DISK_MB=4096`, override `SKIP_CAPACITY_CHECK=true`.
  - lock global de build `.deploy-pao/build.lock` además del lock por entorno.
  - `.deployed-version` en raíz y `STOREFRONT` en `.deploy-pao/<env>/last.env`; logs sin secretos y rollback automático se mantienen.
- `.gitignore`: `.deployed-version`.
- `.dockerignore` raíz y `server/.dockerignore` ajustados para contexts locales.

## 4. UNYX Commerce — limpieza selectiva
Retirados de Commerce:
- `storefronts/pao-barzallo/` (directorio `storefronts/`).
- `packages/storefront-bff/` (`@unyx-commerce/storefront-bff`) y su lockfile raíz revertido a `HEAD` (sin tocar paquetes preexistentes: `eslint-config`, `shared-schemas`, `shared-types`).
- `deploy-storefront.sh`.
- `docs/FASE10B_STOREFRONTS_CENTRALIZADOS.md`, `docs/CONTRATO_MANIFIESTO_STOREFRONT.md`.
- Línea `.deploy-pao/` de `.gitignore`.

Conservado/actualizado:
- INC-18 en `deploy.sh`, `infrastructure/scripts/_migrations.sh` y `infrastructure/scripts/tests/deploy-scripts.test.sh`.
- Fase 10A consolidada y componentes/paquetes/configuración preexistentes de Commerce.
- Documentación: `DEPLOY_STAGING_PAO.md`/`DEPLOY_PRODUCTION_PAO.md` reescritos para el repo Pao independiente; `PLAN`, `PROGRESO`, `BACKLOG`, matriz INC-01..18, README y maestro v0.24 actualizados a la arquitectura definitiva.
- `demos_unyx` sin cambios (`de3b9d5`).

## 5. INC-18 — diagnóstico de imagen efectiva
- **Causa raíz:** `docker compose config --images backend | head -n 1` no filtra por servicio en Compose real; devolvía la primera imagen global (`postgres:16-alpine`) en lugar de la imagen de `backend`. El fallback anterior dependía del formato/orden completo del YAML.
- **Corrección:** `deploy.sh` y `_migrations.sh` ejecutan `docker compose --env-file ... config backend` (configuración estructurada solo del servicio) y extraen `services.backend.image` con parser por sección. Si `backend` realmente apunta a otra imagen se mantiene `IMAGE_MISMATCH` y el aborto antes de migrar.
- **Evidencia VPS reportada:** objetivo y contenedor en ejecución `unyx-commerce-backend:rel-c3c519a-20270102T011626Z`, migraciones 16/16/16, 4/4 contenedores healthy; el diagnóstico anterior mostraba erróneamente `postgres:16-alpine`.
- **Pruebas:** 3 casos INC-18 (postgres/frontend antes de backend; backend realmente `postgres:16-alpine` → `IMAGE_MISMATCH` en `--check`; migración aborta sin `migrate status/deploy`). Cobertura total de `deploy-scripts.test.sh`: 41 pruebas; ver resultados en la sección 6.

## 6. Validación local ejecutada
### Pao Barzallo independiente
- `pnpm install --frozen-lockfile` y `pnpm --dir server install --frozen-lockfile`: OK (`CI=true` para purga no interactiva de `node_modules` movido).
- `pnpm type-check` (frontend) y `pnpm --dir server type-check`: OK.
- `pnpm test`: **57/57** archivos frontend + BFF (incluye `server/tests/bff.test.ts` 26 y `commercial.test.ts` 8); `pnpm --dir server test`: **34/34**.
- `pnpm build` (frontend) y `pnpm --dir server build`: OK.
- `docker compose -f docker-compose.staging.yml --env-file <temp> config --quiet`: exit 0; ídem producción: exit 0. Contextos `./server` y `.` existen; archivos `server/Dockerfile` y `Dockerfile.frontend` presentes.
- `bash -n scripts/deploy-common.sh deploy-staging.sh deploy-production.sh`: OK.
- Bundle `dist/assets/*.js`: 0 coincidencias de `x-storefront-key|unyx_sf_|UNYX_STOREFRONT_KEY|BFF_SESSION_SECRET`.
- Escaneo de secretos: solo placeholders en `.example`, documentación y claves de prueba explícitas (`unyx_sf_testonly_*` / `unyx_sf_commercial_test_key_*`) en tests; sin `.env` reales.
- Referencias cruzadas: sin rutas a `unyx_commerce`, `demos_unyx`, `storefronts/pao-barzallo` ni `packages/storefront-bff` en código/configuración/scripts (solo dominio público de API Commerce y docs históricas).
- `assets/`: sin cambios en Git; referencias del HTML de assets son remotas; `/assets/` de Nginx corresponde al build del frontend.
- Sin daemon Docker local: no se construyeron imágenes ni se levantó contenedores; validación real VPS pendiente.

### UNYX Commerce
- `pnpm --filter @unyx-commerce/backend type-check`: OK; `pnpm --filter @unyx-commerce/frontend type-check`: OK.
- `deploy-scripts.test.sh`: ejecución completa final **41 passed, 0 failed** (incluye las 3 pruebas INC-18 y los diagnósticos de `--status`/`--check`).
- Búsqueda de referencias rotas a Storefronts/BFF/CLI/manifiesto retirados: solo menciones históricas/propositivas en documentación; sin imports, scripts ni configuración apuntando a archivos eliminados.
- `pnpm-lock.yaml` sin cambios frente a `HEAD` tras retirar el paquete central.
- No se ejecutó suite completa de backend con PostgreSQL (sin DB local); no se modificó código de aplicación de Commerce en esta rectificación.

## 7. Comandos exactos DEV (VPS, no ejecutados aquí)
```bash
cd /docker
git clone --branch main https://github.com/UNYX-SOLUTIONS/pao-barzallo.git pao-barzallo-dev   # si no existe
cd /docker/unyx-storefronts/pao-barzallo/dev
git pull --ff-only
cp .env.staging.example .env.staging
chmod 600 .env.staging
# Completar UNYX_STOREFRONT_KEY real y BFF_SESSION_SECRET=$(openssl rand -hex 32)
bash deploy-staging.sh --check
bash deploy-staging.sh
bash deploy-staging.sh --status
```
Producción (solo autorizada): `/docker/unyx-storefronts/pao-barzallo/prod`, `bash deploy-production.sh --check`, `bash deploy-production.sh --confirm-production`, `bash deploy-production.sh --status`.

## 8. Bloqueantes y pendientes
- Sin daemon Docker local: no se ejecutó build/up/healthcheck real de imágenes ni se validó Traefik/DNS/HTTPS.
- Sin acceso al VPS: no se ejecutó `deploy-staging.sh` ni `--status`; no se confirmó el fix INC-18 en el VPS (solo pruebas locales con mocks).
- Validación E2E con PostgreSQL/UNYX Storage/SMTP/pagos autorizados y Playwright pendiente; no habilitar pagos/correos reales ni desplegar sin autorización.
- Remotos: `origin` de Pao verificado como `https://github.com/UNYX-SOLUTIONS/pao-barzallo.git`; commit Pao `1b5062a` publicado en `origin/main` (push correcto, sin force).

