# Validación Docker — Fase 9A

**Fecha de intento:** 2026-12-30 (actualizado 2026-12-31, Fase 9A.2)  
**Estado:** **BLOQUEADA — Docker no está disponible en esta máquina.** No se declara aprobada la validación Docker hasta ejecutarla en un host compatible. Correcciones 9A.2 y secuencia manual de actualización VPS en `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`; evidencia local en `docs/evidence/phase9a/validacion_fase9a2_20261231.md`.

## 1. Evidencia del bloqueo

Comprobaciones ejecutadas:

```text
Get-Command docker --> docker NOT FOUND
Get-Service | Where-Object { Name -match 'docker|com.docker' } --> sin resultados
```

No hay Docker Desktop, daemon ni CLI instalados. Por lo tanto **no se ejecutaron**:

- `docker compose config`
- `docker compose build`
- `docker compose up`
- migraciones dentro de contenedores
- verificación de healthchecks de contenedores
- persistencia tras reinicio de contenedores
- restauración con `pg_dump/pg_restore` dentro de contenedores
- validación de red privada de PostgreSQL/worker en runtime Docker

Esto es un bloqueo de entorno, no un resultado aprobatorio.

## 2. Auditoría estática realizada

Revisados y actualizados:

- `apps/backend/Dockerfile`: build multi-etapa Prisma/TypeScript, `USER node`, `/data/uploads` y `/data/private` con permisos, `NODE_ENV=production`, sin ejecutar migraciones/seed al iniciar.
- `apps/frontend/Dockerfile` + `apps/frontend/nginx.conf`: nginx no-root por defecto, proxy `/api`, cabeceras de seguridad, gzip, cache inmutable de assets, límite de subida.
- `docker-compose.yml`: servicios `unyx-commerce-frontend/backend/worker/postgres`, PostgreSQL sin puertos publicados, worker sin puertos, redes `unyx-commerce-front` y `unyx-commerce-back`, volúmenes nombrados, healthchecks, `restart: unless-stopped`, `init`, límites de memoria/CPU, logs rotados, `no-new-privileges`, labels Traefik para `ADMIN_DOMAIN` y `API_DOMAIN`, variables `APP_ENV`/dominios/storage/Sandbox.
- `docker-compose.dev.yml`: solo desarrollo; añade Mailpit y publica PostgreSQL/Mailpit en `127.0.0.1`; desactiva Traefik; APP_ENV development; Sandbox activo.
- `.env.development.example`, `.env.staging.example`, `.env.production.example`: separación de entornos, dominios propuestos, storage, sandbox/Mailpit restringidos. Sin secretos reales.
- `migrate.sh`: confirmación `CONFIRM_MIGRATION=APPLY`, respaldo previo y `prisma migrate status/deploy`.
- `backup-full.sh`, `verify-backup.sh`, `restore-backup.sh`: pg_dump/pg_restore, media/privados, SHA-256, manifiesto, retención y restauración en contenedor aislado sin red/puertos.

**Riesgos/verificaciones que solo puede confirmar Docker real:** disponibilidad de `wget` en imágenes node:22-alpine/nginx para healthchecks, construcción multi-stage con contexto monorepo, permisos `USER node` sobre volúmenes nombrados, resolución de nombres en redes, labels/red de Traefik, y `pg_restore` dentro del contenedor temporal.

## 3. Comandos preparados para host con Docker

Ejecutar en un host/VPS de pruebas **autorizado**, sin tocar producción ni otros servicios:

```bash
# 0. Verificar Docker
docker version
docker compose version

# 1. Configuración (dev)
docker compose -f docker-compose.yml -f docker-compose.dev.yml --env-file .env.development config >/dev/null

# 2. Build
docker compose -f docker-compose.yml -f docker-compose.dev.yml --env-file .env.development build

# 3. Arranque dev
docker compose -f docker-compose.yml -f docker-compose.dev.yml --env-file .env.development up -d

# 4. Migraciones y seed (solo dev)
docker compose --env-file .env.development exec backend pnpm --filter @unyx-commerce/backend prisma:deploy
docker compose --env-file .env.development exec backend pnpm --filter @unyx-commerce/backend prisma:seed

# 5. Healthchecks
docker compose --env-file .env.development ps
curl -fsS http://127.0.0.1:8090/api/health
curl -fsS http://127.0.0.1:8090/api/health/ready
curl -fsS http://127.0.0.1:8090/api/v1/admin/system/overview -H "Authorization: Bearer <SUPER_ADMIN_TOKEN>"

# 6. PostgreSQL no expuesto fuera de loopback en dev y sin puerto en base
docker compose --env-file .env.development port postgres
docker compose --env-file .env.development port worker   # debe estar vacío

# 7. Persistencia tras reinicio
docker compose --env-file .env.development restart
# repetir healthchecks y consultar datos creados

# 8. Respaldos/restauración
PROJECT_DIR=$PWD ENV_FILE=$PWD/.env.development bash infrastructure/scripts/backup-full.sh
bash infrastructure/scripts/verify-backup.sh "$PWD/backups/full_<timestamp>"
bash infrastructure/scripts/restore-backup.sh "$PWD/backups/full_<timestamp>"

# 9. Tests backend contra PostgreSQL de contenedor
docker compose --env-file .env.development exec backend pnpm --filter @unyx-commerce/backend test
```

Para staging/producción: usar solo `docker-compose.yml` + `.env.staging`/`.env.production`, validar `config`/`build` antes de `up`, no publicar PostgreSQL/Mailpit, y ejecutar `migrate.sh` con confirmación.

## 4. Validaciones reales ejecutadas en host local (sin Docker)

Estas pruebas **sí se ejecutaron** contra backend/PostgreSQL real local y Mailpit local:

| Prueba | Resultado | Evidencia |
|---|---|---|
| Backend tests (incluye storage, health, observabilidad, reservas/concurrencia, seguridad, restore lógica) | **107/107 aprobadas** (`storage.test.ts` 4, `health.test.ts` 2, `observability.test.ts` 2 + suites previas) | Salida final de test |
| `prisma validate`, type-check, lint, build | Aprobados (ver entrega) | Comandos locales |
| Health `GET /api/health/ready` | 200 DB up/storage local up | Prueba real |
| Worker heartbeat/panel superadmin | worker `UP`, DB/storage up, alertas de colas/incidencias | `docs/evidence/phase9a/superadmin-diagnostico.png` |
| Storage local público/privado + S3-compatible simulado | Aprobado; ruta pública `/api/uploads/...` 200; privado sin ruta pública | `tests/storage.test.ts`, Flow B PDF |
| E2E Flujo A CMS página interna (repetido Fase 9A) | Preview real, borrador no publica, publicar visible en Storefront, ETag 304, restauración | `docs/evidence/phase8_1/e2e-flow-a-cms.json` actualizado |
| E2E Flujo B producto digital + pago Sandbox + PDF seguro | Aprobado; PDF 218 bytes, grant/token, acceso sin token rechazado | `docs/evidence/phase8_1/e2e-flow-b-digital.json` actualizado |
| E2E Flujo C reserva + pago Sandbox + Mis asesorías + ICS + calendario | Aprobado | `docs/evidence/phase8_1/e2e-flow-c-asesoria.json` actualizado |
| Restauración local aislada (lógica, base temporal) | **Aprobada: 64 tablas restauradas**, base temporal eliminada, base principal intacta (`docs/evidence/phase8_1-restore-test.json`) | Ejecutada tras migración heartbeat |
| Perfil sin datos demo | Vistas reales (sin páginas demo duplicadas); validado en Fase 8.1 | Evidencia fase 8.1 |

## 5. Criterios de aceptación Fase 9A

| Criterio | Estado |
|---|---|
| Arranque completo de contenedores | **Pendiente Docker** |
| Persistencia tras reinicios (contenedores) | **Pendiente Docker** |
| Migraciones sin pérdida en contenedores | **Pendiente Docker** (migraciones aplicadas en PostgreSQL local real) |
| Acceso privado a PostgreSQL | Configurado (sin puertos en base); **pendiente verificar en runtime Docker/VPS** |
| Funcionamiento del worker | Verificado local (`UP`); **pendiente en contenedor** |
| Aislamiento multicliente | Verificado local E2E Flujo F; **pendiente repetir en staging** |
| Publicación CMS visible en Storefront | Verificado local (Flujo A repetido) |
| Compra digital Sandbox + PDF seguro | Verificado local (Flujo B repetido) |
| Reserva Sandbox + ICS + calendario | Verificado local (Flujo C repetido) |
| Recuperación desde respaldo | Verificado local en base aislada (64 tablas) y prueba de restauración lógica; **pendiente pg_dump/restore en Docker** |
| Ausencia de datos demo en perfil productivo | Estático/E2E local; **pendiente smoke staging** |
| Edición/publicación páginas internas Pao | Verificado local repetido (Flujo A) |

## 6. Conclusión

La infraestructura está **preparada y auditada estáticamente**, y las funcionalidades fueron revalidadas en host local real. **La validación Docker y el despliegue staging permanecen pendientes** hasta ejecutar la sección 3 en un host con Docker autorizado. No se modificó el VPS, DNS, Traefik ni producción.
