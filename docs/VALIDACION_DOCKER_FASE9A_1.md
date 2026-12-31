# Validación Docker — Fase 9A.1

**Fecha:** 2026-12-30  
**Estado:** **BLOQUEADA — no se ejecutó validación Docker real.** No se declara aprobada.

## 1. Diagnóstico de disponibilidad (solo lectura, sin reinstalar)

Comprobaciones realizadas en la máquina actual:

| Verificación | Resultado |
|---|---|
| Ejecutable `docker` en PATH (`Get-Command docker`) | **No encontrado** |
| Docker Desktop instalado (`C:\Program Files\Docker`, `Docker Desktop.exe`, `%LOCALAPPDATA%\Docker`, `%APPDATA%\Docker`, `C:\ProgramData\DockerDesktop`) | **No existe** ninguna ruta |
| Servicios Docker (`docker`, `com.docker.*`, `docker-desktop`) | **Sin resultados** |
| Daemon / contextos Docker | **No verificables**: sin CLI/daemon; `docker context ls` no disponible |
| Docker Compose | **No disponible** (requiere CLI Docker) |
| WSL2 (`wsl --status`, `wsl -l -v`) | **No instalado** (`El subsistema de Windows para Linux no está instalado`) |
| Podman / nerdctl / Rancher Desktop | **No encontrados** |

**Conclusión del bloqueo:** la máquina es Windows sin WSL2, sin Docker Desktop y sin CLI/daemon Docker. Instalar Docker/WSL requeriría autorización y cambios de sistema (no realizados). **No se sustituyó la validación Docker por pruebas locales.**

## 2. Acción requerida antes de continuar validación Docker

Se solicita un **host autorizado con Docker** (Windows con Docker Desktop + WSL2 o host Linux/VPS de pruebas con daemon Docker y Docker Compose v2) para ejecutar la validación real del stack. No se tocó el VPS ni DNS ni producción.

Comandos pendientes de ejecutar (proyecto Compose aislado, sin borrar volúmenes actuales):

```bash
docker version && docker compose version
# Dev aislado (nombres de proyecto/volúmenes diferentes a los existentes)
docker compose -p unyx-commerce-validation -f docker-compose.yml -f docker-compose.dev.yml --env-file .env.development config >/dev/null
docker compose -p unyx-commerce-validation -f docker-compose.yml -f docker-compose.dev.yml --env-file .env.development build
docker compose -p unyx-commerce-validation -f docker-compose.yml -f docker-compose.dev.yml --env-file .env.development up -d
docker compose -p unyx-commerce-validation --env-file .env.development exec backend pnpm --filter @unyx-commerce/backend prisma:deploy
docker compose -p unyx-commerce-validation --env-file .env.development exec backend pnpm --filter @unyx-commerce/backend prisma:seed
docker compose -p unyx-commerce-validation --env-file .env.development ps
curl -fsS http://127.0.0.1:8090/api/health/ready
# PostgreSQL no expuesto fuera de loopback en dev; en staging/producción sin puertos
docker compose -p unyx-commerce-validation --env-file .env.development port postgres
docker compose -p unyx-commerce-validation --env-file .env.development port worker
# Persistencia (reinicio sin borrar volúmenes)
docker compose -p unyx-commerce-validation --env-file .env.development restart
# Respaldos/restauración en contenedor aislado
PROJECT_DIR=$PWD ENV_FILE=$PWD/.env.development bash infrastructure/scripts/backup-full.sh
bash infrastructure/scripts/verify-backup.sh "$PWD/backups/full_<timestamp>"
bash infrastructure/scripts/restore-backup.sh "$PWD/backups/full_<timestamp>"
```

> Nota: los nombres de volúmenes de `docker-compose.yml` están fijados con `name: unyx_commerce_*`; para pruebas aisladas **no** ejecutar `down -v` y revisar/parametrizar nombres si ya existen volúmenes en el host autorizado. No eliminar ni sobrescribir volúmenes actuales.

## 3. Qué sí se verificó en esta máquina (sin sustituir Docker)

- `prisma validate`, `type-check`, `lint`, `build` del monorepo y build/tests de Pao: **aprobados**. Backend **115/115 pruebas** en 19 archivos; frontend admin 24/24; Pao 12/12.
- Restauración local aislada tras la migración de almacenamiento: **66 tablas** restauradas, base temporal eliminada, base principal intacta (`docs/evidence/phase8_1-restore-test.json`). Sigue siendo validación lógica local, no Docker.
- Pruebas backend contra PostgreSQL real local y Mailpit local, incluyendo las nuevas:
  - `tests/unyxStorage.test.ts`: adaptador UNYX Storage contra **mock contractual** (no servicio real).
  - `tests/storage.integration.test.ts`: multitenant, cifrado, aislamiento, migración dry-run/run/rollback, permisos.
  - suites previas de reservas/concurrencia, seguridad, observabilidad, storage local/S3 simulado, commerce, CMS, notificaciones.
- Restauración aislada local lógica (base temporal, sin Docker).
- Panel administrativo de Almacenamiento: capturas superadmin y cliente en `docs/evidence/phase9a1/` (proveedor local por defecto; formulario UNYX visible para superadmin; cliente sin configuración/credenciales).

## 4. Integración UNYX Storage: estado real

- Contrato real revisado en repositorio local `unyx-storage` (S08) y adaptador implementado (`docs/INTEGRACION_UNYX_STORAGE.md`).
- Pruebas de contrato mediante mock HTTP local contractual; **no se validó contra el servicio UNYX Storage desplegado ni Cloudflare R2** porque no hay instancia local en ejecución (puerto 4000 no escucha) ni URL/API Key de proyecto de pruebas autorizado; no se tocó el bucket productivo.
- Para validar E2E real de UNYX Storage se requiere: URL del servicio ya desplegado (`https://storage-api.unyxsolutions.com`) y API Key de un proyecto exclusivo de pruebas (previa autorización; si el bucket es productivo, aprobación antes de escribir), autorización para subir archivos ficticios y ejecutar migración/rollback en ese proyecto.

## 5. Criterios de aceptación Fase 9A.1

| Criterio | Estado |
|---|---|
| Diagnóstico Docker/WSL/daemon/contexto | **Ejecutado**: bloqueado y documentado |
| `docker compose config/build/up` real | **Pendiente — requiere host autorizado con Docker** |
| Migraciones/healthchecks/worker/conectividad/persistencia en contenedores | **Pendiente Docker** |
| PostgreSQL no expuesto en staging/producción | Configurado en archivos; verificación runtime pendiente Docker/VPS |
| Adaptador UNYX Storage basado en contrato real | **Implementado y probado con mock contractual** |
| Pruebas reales contra UNYX Storage/R2 de pruebas | **Pendiente de URL/API Key/proyecto de pruebas autorizado** |
| Configuración por tenant/sitio + credenciales cifradas | Implementado y probado (integración/mock) |
| Archivos públicos/privados compatibles y aislamiento | Probado con mock; Pao reales no migrados |
| Migración dry-run/run/rollback con archivos ficticios | **Probado en integración con mock**; real pendiente |
| Panel Almacenamiento + permisos | Implementado y capturado |
| Funcionalidad Pao CMS/producto/reserva | Revalidada localmente en fases previas; sin cambios de diseño; pendiente smoke en contenedores/staging |

**No se declara aprobada la validación Docker ni el sistema listo para staging/producción hasta ejecutar las secciones 2 y 4 en el entorno autorizado.**
