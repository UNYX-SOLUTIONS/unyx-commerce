# Evidencia de validación local — Fase 9A.2

**Fecha:** 2026-12-31  
**Máquina:** Windows local (sin Docker, sin acceso al VPS)  
**Entorno:** PostgreSQL local puerto 5434; backend/frontend detenidos durante pruebas de integración.

## Comandos y resultados

| Comando | Resultado resumido |
| --- | --- |
| `pnpm --filter @unyx-commerce/backend exec prisma validate --schema prisma/schema.prisma` | `The schema at prisma\schema.prisma is valid` |
| `pnpm --filter @unyx-commerce/backend type-check` | Sin errores |
| `pnpm --filter @unyx-commerce/frontend type-check` | Sin errores |
| `pnpm --filter @unyx-commerce/backend test` | **20 test files passed · 120 tests passed** |
| `pnpm --filter @unyx-commerce/frontend test` | **6 test files passed · 24 tests passed** |
| Pao storefront `pnpm test` | **2 test files passed · 12 tests passed** |
| `pnpm lint` | **2 tasks successful** (backend + frontend) |
| `pnpm build` | **4 tasks successful** |

## Pruebas específicas de 9A.2

- `tests/envTemplates.test.ts` (4 pruebas):
  - Plantillas `.env.*` sin credenciales reales ni defaults inseguros.
  - Ancla `x-app-env` contiene todas las claves de `apps/backend/src/config/env.ts` (excepto `PORT` y `WORKER_POLL_MS`, específicas de backend/worker).
  - Backend y worker comparten ancla y usan Node directo (sin pnpm en runtime).
  - Scripts de infraestructura usan `_env.sh`/`load_env_file`, Prisma CLI por Node directo, bootstrap con `-it` y sin seed automático en instalación/actualización.
- `tests/bootstrapAdmin.test.ts` (3 pruebas):
  - Política de contraseña (12–72 bytes, mayúscula/minúscula/número), backspace/CRLF y UTF-8 multibyte.
  - Bootstrap crea hash verificable con `bcrypt.compare`, audita `ADMIN_BOOTSTRAPPED`, es idempotente y no sobrescribe un SUPER_ADMIN existente.
  - Reset administrativo incrementa `sessionVersion`, invalida el token previo (401 en `/api/auth/me`), permite login con la nueva contraseña y audita sin secretos.
- `tests/auth.test.ts` (6 pruebas): regresión de `requireAuth` tras comparar `sv` contra `sessionVersion`.
- `tests/storage.test.ts`, `tests/storage.integration.test.ts`, `tests/observability.test.ts`, `tests/health.test.ts`, `tests/bookings.integration.test.ts`: sin regresiones.

## Bloqueo no ejecutado

Docker no está instalado en la máquina local y no hubo acceso al VPS; por tanto no se ejecutaron `docker compose config`, build, `up`, migraciones en contenedor, healthchecks Docker, persistencia, restauración ni verificación Traefik/staging. Ver `docs/VALIDACION_DOCKER_REAL.md`.
