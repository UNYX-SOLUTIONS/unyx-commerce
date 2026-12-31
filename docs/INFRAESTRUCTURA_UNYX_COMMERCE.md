# Infraestructura UNYX Commerce — Fase 9A

**Fecha:** 2026-12-30 (actualizado 2026-12-31, Fase 9A.2)  
**Referencia:** Documento maestro v0.16, resultados Fases 8.1/9A/9A.1/9A.2.  
**Estado de validación Docker:** **BLOQUEADA en esta máquina** (ver `VALIDACION_DOCKER_FASE9A.md`). Este documento prepara la arquitectura y los procedimientos; no afirma ejecución en Docker ni despliegue en VPS. Correcciones 9A.2 (ancla `x-app-env`/`CORS_ORIGIN`, scripts seguros, bootstrap/reset con TTY y `sessionVersion`, instalador/actualización reanudables) en `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`.

## 1. Diagrama de arquitectura

```mermaid
flowchart TB
  subgraph Internet
    U[Usuarios admin / compradores]
    Pao[Pao Barzallo Storefront<br/>frontend independiente]
  end
  Traefik[Traefik existente UNYX Solutions<br/>HTTPS · Let's Encrypt]
  subgraph VPS["unyx-commerce (red unyx-commerce-front)"]
    FE[unyx-commerce-frontend<br/>nginx :80]
    BE[unyx-commerce-backend<br/>Express/Prisma :3000 interno]
  end
  subgraph Privada["red unyx-commerce-back"]
    DB[(unyx-commerce-db<br/>PostgreSQL 16 · sin puertos públicos)]
    WK[unyx-commerce-worker<br/>sin puertos]
    VOL1[(uploads_data<br/>público)]
    VOL2[(private_uploads_data<br/>privado)]
  end
  U -->|ADMIN_DOMAIN| Traefik
  Pao -->|API_DOMAIN| Traefik
  Traefik --> FE
  Traefik --> BE
  FE --> BE
  BE --> DB
  WK --> DB
  BE --> VOL1
  BE --> VOL2
  WK --> VOL1
  WK --> VOL2
```

Pao Barzallo sigue siendo un frontend independiente que consume el mismo backend multicliente por `siteKey`/`tenantId`; no se crea un backend por sitio.

## 2. Inventario de servicios

| Servicio | Contenedor | Imagen/build | Puertos | Redes | Volumen | Notas |
|---|---|---|---|---|---|---|
| Frontend admin | `unyx-commerce-frontend` | `apps/frontend/Dockerfile` (Vite + nginx) | `127.0.0.1:${COMMERCE_HTTP_PORT}` local; Traefik `ADMIN_DOMAIN` | `commerce-front` | — | Proxy `/api` → backend; cabeceras de seguridad |
| Backend API | `unyx-commerce-backend` | `apps/backend/Dockerfile` (Node/Prisma) | 3000 interno; Traefik `API_DOMAIN` | `commerce-front`, `commerce-back` | `uploads_data` → `/data/uploads`; `private_uploads_data` → `/data/private` | Usuario no-root `node`; healthcheck `/api/health/ready` |
| Worker | `unyx-commerce-worker` | `apps/backend/Dockerfile` | Sin puertos | `commerce-back` | mismos volúmenes | Outbox, notificaciones, reservas, heartbeat |
| PostgreSQL | `unyx-commerce-db` | `postgres:16-alpine` | **Sin puertos publicados** en compose base | `commerce-back` | `unyx_commerce_postgres_data` | Solo red privada; en dev override se publica en `127.0.0.1:5434` |
| Mailpit (solo dev) | `unyx-commerce-mailpit` | `axllent/mailpit` en `docker-compose.dev.yml` | `127.0.0.1:8025/1025` | `commerce-back` | — | Exclusivo desarrollo/pruebas; ausente en base/staging/producción |

## 3. Verificación previa de colisiones en el VPS

Antes de desplegar, ejecutar en el VPS (solo lectura, sin modificar otros servicios):

```bash
docker ps --format 'table {{.Names}}\t{{.Ports}}\t{{.Labels}}'
docker network ls
docker volume ls | grep -i unyx || true
docker ps --format '{{.Names}}' | grep -E 'unyx-commerce|mailpit' || true
ss -ltnp | grep -E ':8090|:8091|:3001' || true
docker network inspect unyx-commerce-front 2>/dev/null || true
```

- Nombres de contenedor, redes (`unyx-commerce-front`, `unyx-commerce-back`) y volúmenes (`unyx_commerce_*`) están prefijados para evitar colisión con otros sistemas UNYX.
- No instalar un segundo Traefik: reutilizar el existente conectando/inspeccionando la red compartida (ver `CONFIGURACION_TRAEFIK.md`).
- Si `unyx-commerce-front` ya existe con otra configuración, **no recrearla** sin revisar; ajustar `traefik.docker.network` y labels según corresponda.

## 4. Variables de entorno (sin secretos)

Archivos de ejemplo: `.env.development.example`, `.env.staging.example`, `.env.production.example`.

| Variable | Uso |
|---|---|
| `APP_ENV` | `development` / `staging` / `production`; controla reglas de Sandbox, devTest y validaciones productivas |
| `NODE_ENV` | Entorno Node (producción para staging/producción) |
| `APP_VERSION` | Versión/etiqueta de build para diagnóstico |
| `ADMIN_DOMAIN` | Dominio del panel admin (Traefik) |
| `API_DOMAIN` | Dominio de API pública/webhooks (Traefik) |
| `STOREFRONT_DOMAIN` | Dominio público de la tienda Pao (referencia/config) |
| `STOREFRONT_ALLOWED_ORIGINS` | Orígenes CORS permitidos para Storefront (lista separada por coma) |
| `CORS_ORIGIN` | Origen del panel admin |
| `STOREFRONT_PUBLIC_URL` | URL usada en correos/enlaces de comprador |
| `POSTGRES_DB/USER/PASSWORD/HOST_PORT` | Base de datos (HOST_PORT solo dev) |
| `JWT_SECRET` | Firma JWT (>=32 aleatorio en producción) |
| `PAYMENT_ENCRYPTION_KEY` | Cifrado de credenciales de proveedores/SMTP |
| `PAYMENTS_SANDBOX_ENABLED` | Solo `true` en dev/staging; obligatorio `false` en producción |
| `NOTIFICATIONS_SANDBOX_ENABLED` | Solo `true` en dev/staging; obligatorio `false` en producción |
| `SMTP_ALLOWED_HOSTS` | Hosts SMTP autorizados; sin Mailpit/localhost en producción |
| `STORAGE_PROVIDER` | `local` (por defecto), `s3` (S3-compatible) o `unyx` (no implementado, bloqueado) |
| `STORAGE_S3_*` | Endpoint, región, bucket, credenciales, path-style y prefijo (solo si `s3`) |
| `BOOKING_HOLD_TTL_MINUTES` | TTL de holds de reserva (15 min de desarrollo) |
| `WORKER_POLL_MS` | Intervalo del worker |
| `TRAEFIK_CERT_RESOLVER` | Nombre del certresolver de Traefik (por defecto `letsencrypt`) |

Los secretos reales viven solo en `.env.*` del VPS (permisos 600) o gestor de secretos; nunca en Git, imágenes ni respaldos.

## 5. Almacenamiento público y privado

- **Público:** imágenes/galerías/logo/hero/recursos editoriales; ruta `/api/uploads/:tenantId/:siteId/:fileName`, servida por `publicUploadsRouter` mediante abstracción de almacenamiento.
- **Privado:** guías/PDF/archivos adquiridos; nunca se sirven por URL pública; se accede solo con grants/tokens (hash, expiración, límites, logs) a través de `GET/POST` de descargas autenticadas.
- Adaptadores implementados: local persistente y S3-compatible con firma AWS V4 (sin SDK externo). UNYX Storage queda declarado como futuro, sin asumir contrato. Ver `ALMACENAMIENTO_Y_STORAGE_PROVIDERS.md`.

## 6. Observabilidad

- Logs Pino estructurados con `x-request-id`, sin headers Authorization/cookie en claro y con redacción de secretos.
- `GET /api/health` (liveness) y `GET /api/health/ready` (DB + almacenamiento).
- Heartbeat del worker (`WorkerHeartbeat`); panel superadmin `/sistema/diagnostico` y API `/api/v1/admin/system/overview` (solo SUPER_ADMIN) con alertas de colas, pagos, entrega digital y reservas pendientes.
- Endpoints de diagnóstico/retry de sitio restringidos a SUPER_ADMIN.
- Ver `MONITOREO_Y_OBSERVABILIDAD.md`.

## 7. Procedimiento de despliegue (referencia; validar en host con Docker)

```bash
# 1. Clonar/copiar release en /docker/unyx-commerce
# 2. Configurar entorno (nunca commitear)
cp .env.staging.example .env.staging && chmod 600 .env.staging
# 3. Verificar configuración y construir
docker compose --env-file .env.staging config >/dev/null
docker compose --env-file .env.staging build
# 4. Respaldo + migraciones controladas
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging CONFIRM_MIGRATION=APPLY \
  bash infrastructure/scripts/migrate.sh
# 5. Arrancar servicios
docker compose --env-file .env.staging up -d
# 6. Verificar healthchecks
docker compose --env-file .env.staging ps
curl -fsS https://${API_DOMAIN}/api/health/ready
```

## 8. Procedimiento de actualización

1. Backup completo (`backup-full.sh`) → verificar con `verify-backup.sh`.
2. Desplegar nueva imagen/código manteniendo volúmenes (`docker compose build`; `up -d`).
3. Aplicar migraciones con `CONFIRM_MIGRATION=APPLY` (respaldo previo obligatorio).
4. Verificar `/api/health/ready`, panel `/sistema/diagnostico`, worker UP, E2E smoke (CMS, producto digital, reserva, backup).
5. Si falla: rollback a imagen/commit anterior y, si hubo migración incompatible, restaurar respaldo en instancia nueva según `BACKUP_Y_RECUPERACION.md` (no sobrescribir producción en caliente).

## 9. Procedimiento de rollback

- **Aplicación:** `git checkout <commit_estable>` + `docker compose build` + `up -d` (volúmenes intactos).
- **Configuración:** restaurar `.env` anterior desde bóveda segura y recrear contenedores.
- **Base de datos:** no hacer downgrade destructivo automático; restaurar backup verificado en base/instancia nueva y conmutar tras validación.
- **Traefik:** retirar labels/activar router anterior; no tocar otros servicios.

## 10. Preparación Datafast (sin integración no confirmada)

Ya disponible: endpoint HTTPS de webhook (`/api/v1/payments/webhooks/:provider/:configId`), captura del cuerpo original (`rawBody` preservado por `verify` de `express.json`), verificación de firma, hash SHA-256 del cuerpo, registro `PaymentWebhookEvent` sanitizado/idempotente, separación Sandbox/Producción por configuración, conciliación (`PaymentReconciliation`), auditoría/eventos y simulador local exclusivo Sandbox. **No se implementan endpoints, firmas ni contratos Datafast hasta recibir documentación oficial y credenciales del ambiente de pruebas.**

## 11. Pendientes/bloqueos

- Validación Docker real (ver `VALIDACION_DOCKER_FASE9A.md`): sin Docker en esta máquina.
- Aprobar dominios/DNS de staging y producción; no se modificó DNS.
- Fase 7C (pasarela real/Datafast) y SMTP productivo real.
- Credenciales S3 reales si se decide usar almacenamiento de objetos; UNYX Storage pendiente de contrato.
