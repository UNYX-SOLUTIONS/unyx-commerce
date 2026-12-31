# Validación Docker real — Fases 9A, 9A.1 preparación de despliegue

**Fecha:** 2026-12-31  
**Estado:** **NO EJECUTADA / NO APROBADA.** La máquina de desarrollo no dispone de Docker ni de acceso SSH autorizado al VPS. Este documento lista exactamente qué falta ejecutar y con qué comandos; no reemplaza la validación real con pruebas locales.

> **Actualización Fase 9A.2 (2026-12-31):** los incidentes del primer intento real en `/docker/unyx-commerce` fueron corregidos en repositorio (ancla `x-app-env` con `CORS_ORIGIN`, `_env.sh`/`validate-env.sh`, Node directo sin pnpm/Corepack, bootstrap/reset con TTY/confirmación/verificación bcrypt y `sessionVersion`). La validación Docker/VPS real sigue **bloqueada/no aprobada**; secuencia manual de actualización y rollback en `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`.

## 1. Bloqueos actuales

| Bloqueo | Evidencia | Acción requerida |
|---|---|---|
| Docker/WSL2 ausentes en host local | `docker` no encontrado; Docker Desktop/CLI no instalados; sin servicios/daemon/contexto; `wsl --status` indica WSL no instalado | Host autorizado con Docker Engine/Desktop o VPS de pruebas; autorización para ejecutar validación |
| Sin acceso SSH al VPS | No existe `~/.ssh` ni configuración/claves; no se intentó conexión | Compartir salida de `preflight-vps.sh` o autorizar acceso SSH de solo lectura; autorización antes de cualquier cambio |
| UNYX Storage real/R2 no validado desde Commerce | Servicio UNYX Storage desplegado en VPS según contexto; sin URL/API Key de proyecto de pruebas proporcionado; sin autorización de escritura si el bucket es productivo | Autorización para usar/crear proyecto de pruebas exclusivo y API Key con scopes mínimos; URL del servicio |
| Dominios/DNS/TLS desarrollo | Nomenclatura definida `dev.commerce.unyxsolutions.com` / `api.dev.commerce.unyxsolutions.com`; DNS no creado ni autorizado | Autorización DNS y verificación de certresolver real en Traefik |

## 2. Validaciones que deben ejecutarse en el host autorizado con Docker

### A. Stack aislado (sin tocar volúmenes existentes)

```bash
# Verificar red Traefik existente o red de prueba aislada
docker network ls
# Para validación local sin Traefik real: crear red externa de prueba solo si no existe (autorizado)
docker network inspect traefik >/dev/null 2>&1 || docker network create traefik

# Proyecto aislado con INSTANCE_NAME/COMPOSE_PROJECT_NAME propios (no usar unyx-commerce productivo)
cp .env.development.example .env.validation
# Ajustar INSTANCE_NAME=unyx-commerce-validation COMPOSE_PROJECT_NAME=unyx-commerce-validation
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml config >/dev/null
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml build
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml up -d
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml exec backend pnpm --filter @unyx-commerce/backend prisma:deploy
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml exec backend pnpm --filter @unyx-commerce/backend prisma:seed
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml ps
curl -fsS http://127.0.0.1:8090/api/health/ready
# PostgreSQL solo en loopback en dev; en staging/producción sin `ports`
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml port postgres
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml port worker
# Worker/heartbeat
docker inspect --format '{{.Name}} {{.State.Health.Status}}' unyx-commerce-validation-worker
# Persistencia: reiniciar sin borrar volúmenes y verificar datos/archivos
docker compose --env-file .env.validation -f docker-compose.yml -f docker-compose.dev.yml restart
curl -fsS http://127.0.0.1:8090/api/health/ready
# Logs rotados y red privada
docker inspect unyx-commerce-validation-db --format '{{json .HostConfig.PortBindings}}'
```

### B. Staging/desarrollo VPS (cuando se autorice)

```bash
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging bash infrastructure/scripts/preflight-vps.sh
# Con autorización:
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging bash infrastructure/scripts/install-vps.sh
# Verificar PostgreSQL sin puertos, worker sin puertos, healthchecks y TLS
docker compose --env-file .env.staging ps
docker compose --env-file .env.staging port postgres
docker compose --env-file .env.staging port worker
curl -fsS https://api.dev.commerce.unyxsolutions.com/api/health/ready
curl -fsSI https://dev.commerce.unyxsolutions.com/
```

### C. Respaldos y restauración en Docker

```bash
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging bash infrastructure/scripts/backup-full.sh
bash infrastructure/scripts/verify-backup.sh /docker/unyx-commerce/backups/full_<timestamp>
bash infrastructure/scripts/restore-backup.sh /docker/unyx-commerce/backups/full_<timestamp>
```

### D. UNYX Storage real (proyecto de pruebas autorizado)

1. Verificar solo lectura del servicio existente: `curl -fsS https://storage-api.unyxsolutions.com/health`, `/ready`, `/api/v1/info`.
2. Confirmar con el administrador si el bucket es productivo; si es así, **solicitar aprobación antes de cualquier escritura**, incluso en proyecto de pruebas.
3. Crear/reutilizar proyecto exclusivo de pruebas Commerce; crear API Key con scopes mínimos (`files:upload`, `files:read`, `files:list`, `storage:stats`; `files:delete` solo si se autoriza limpieza).
4. En Configuración → Almacenamiento del sitio Pao de staging, configurar UNYX Storage + projectId + API Key cifrada; Probar conexión y verificar estadísticas.
5. Subir/descargar imágenes ficticias (categoría `catalog`), PDF privado (`general_document`), verificar SHA-256, aislamiento entre proyectos/sitios, y ejecutar migración dry-run/run/rollback solo con archivos ficticios.
6. No usar archivos reales de Pao ni proyectos de otros clientes; no tocar Cloudflare R2 productivo sin aprobación.

### E. Flujos E2E a repetir en contenedores/staging

- CMS: edición/preview/publicación de páginas internas Pao (Inicio/Sobre mí/Asesorías/Shop/Legal).
- Producto digital: catálogo → carrito → checkout → pago Sandbox → confirmación → correo de pruebas → descarga segura PDF.
- Reserva: servicio → calendario → hold → checkout → Sandbox → confirmación → Mis asesorías → ICS → calendario admin.
- Portal: pedidos, descargas, perfil, recuperación/cambio de contraseña.
- Aislamiento multicliente y diagnóstico superadmin.
- Pao frontend de desarrollo (instancia independiente, sin cambiar demo actual): inicio, Sobre mí, Asesorías, Shop, productos digitales, carrito, checkout Sandbox, reservas, portal y descargas.

## 3. Validaciones locales ya ejecutadas (no sustituyen Docker)

- `prisma validate`, type-check, lint, build del monorepo y Pao.
- Backend 115/115 pruebas (19 archivos; adaptador UNYX mock contractual, multitenant/migración, bootstrap seguro, reservas/concurrencia, seguridad, observabilidad, commerce, CMS).
- Frontend admin 24/24; Pao 12/12.
- Restauración local aislada lógica 66 tablas en base temporal sin alterar la principal.
- Revisión estática de compose/Dockerfiles/nginx/scripts y actualización de nomenclatura de dominios.

## 4. Criterios de aceptación

| Criterio | Estado |
|---|---|
| `docker compose config/build/up` real | **Pendiente host autorizado** |
| Migraciones/healthchecks/persistencia en contenedores | **Pendiente** |
| PostgreSQL y worker sin exposición pública (runtime) | Configurado; **verificar en VPS/Docker** |
| Backup/restauración PG en Docker | **Pendiente** |
| UNYX Storage real desde Commerce | **Pendiente proyecto/API Key de pruebas y autorización** |
| Traefik real/TLS subdominios | **Pendiente autorización DNS + inspección VPS** |
| E2E CMS/comercio/reservas/Pao en staging | **Pendiente** |

**No declarar aprobada la validación Docker ni el despliegue hasta ejecutar realmente esta lista en el host/VPS autorizado.**
