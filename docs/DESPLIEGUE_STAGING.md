> **Nota:** la nomenclatura definitiva y el procedimiento can�nico est�n en `docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md` (desarrollo: `dev.commerce.unyxsolutions.com` / `api.dev.commerce.unyxsolutions.com`; producci�n: `commerce.unyxsolutions.com` / `api.commerce.unyxsolutions.com`). Este documento se conserva como antecedente; los dominios y nombres de red indicados abajo quedan reemplazados por los definitivos.

# Despliegue Staging — UNYX Commerce (Fase 9A)

> **No desplegado.** Documento y archivos preparados. Docker no está disponible en esta máquina; dominios/DNS son propuestas pendientes de autorización. No se modificó el VPS ni DNS.
>
> **Actualización Fase 9A.2 (2026-12-31):** correcciones derivadas del primer intento real en staging y secuencia manual de actualización/rollback en `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`.
>
> **Actualización Fase 9B.1 (2027-01-01):** la actualización habitual en staging se reduce a `cd /docker/unyx-commerce && git pull && bash deploy.sh`; el script automatiza respaldo, verificación, build, migraciones, healthchecks y rollback seguro. Ver `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`. La validación real con daemon Docker/VPS sigue pendiente (daemon Docker no disponible en la máquina local).
>
> **Actualización Fase 9B.2 (2027-01-01):** el mismo `git pull && bash deploy.sh` aplica la migración de límites/deletion jobs y las variables nuevas tienen default (sin editar `.env.staging`). Incluye Content-Type real de imágenes optimizadas, metadatos, slugs, selector de categorías, política digital real, subida de PDF con timeout separado/progreso/cancelación, eliminación segura y reconciliación dry-run. Ver `docs/FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md` y `docs/VALIDACION_FASE9B_2.md`.
>
> **Actualización Fase 9B.3 (2027-01-01):** corrige el falso positivo de migraciones: `migrate.sh` usa siempre la imagen backend objetivo (tag explícito no sobrescribible por `.env`) y valida por nombre/checksum repositorio↔imagen↔`_prisma_migrations`; `deploy.sh` no hace no-op con migraciones pendientes y reconcilia con respaldo verificado; `--check`/`--status` muestran el estado de consistencia. Recuperación de staging con `git pull && bash deploy.sh`. Ver `docs/FASE9B_3_CONSISTENCIA_MIGRACIONES.md` y `docs/VALIDACION_FASE9B_3.md`.
>
> **Actualización Fase 9B.4 (2026-01-02):** corrige la descarga admin (cliente autenticado + Blob/progreso, streaming privado con SHA-256/headers seguros), elimina JWT de sesión de URLs, rechaza tokens en query, redacta credenciales en logs backend/Nginx (`unyx_safe`) y añade `VITE_DOWNLOAD_TIMEOUT_MS` opcional. Sin migraciones Prisma; el despliegue sigue siendo `git pull && bash deploy.sh`. Ver `docs/FASE9B_4_SEGURIDAD_DESCARGAS_DIGITALES.md` y `docs/VALIDACION_FASE9B_4.md`.

## 1. Separación de entornos

| Aspecto | DEVELOPMENT | STAGING | PRODUCTION |
|---|---|---|---|
| Archivo ejemplo | `.env.development.example` | `.env.staging.example` | `.env.production.example` |
| Compose | `docker-compose.yml` + `docker-compose.dev.yml` | `docker-compose.yml` | `docker-compose.yml` |
| `APP_ENV` | `development` | `staging` | `production` |
| Base de datos | Volumen dev independiente | Base/volumen staging independiente | Base/volumen producción independiente (no desplegado) |
| Sandbox pagos | Activado | Activado exclusivamente para pruebas | **Obligatoriamente desactivado** |
| Mailpit | Servicio dev incluido (127.0.0.1) | No incluido en compose (usar SMTP de pruebas/destinatarios autorizados) | No permitido |
| Correo | Mailpit local | SMTP de pruebas / destinatarios autorizados | SMTP real (pendiente proveedor) |
| Datos devTest | Permitidos (`?devTest=1`) | Permitidos para pruebas controladas | Bloqueados en API/Storefront y no creados por seed |
| HTTPS | HTTP local | Obligatorio vía Traefik | Obligatorio vía Traefik |
| Acceso admin | Local | Restringido (VPN/IP allowlist/middleware Traefik a definir) | Restringido |

## 2. Dominios (propuesta pendiente de aprobación)

No crear registros DNS sin autorización. Variables:

- **Staging:** `ADMIN_DOMAIN=dev.commerce.unyxsolutions.com` (propuesto), `API_DOMAIN=api.dev.commerce.unyxsolutions.com` (propuesto), `STOREFRONT_DOMAIN=dominio-pao-dev-pendiente-de-autorizacion` (propuesto, pendiente aprobación), `STOREFRONT_ALLOWED_ORIGINS=https://dominio-pao-dev-pendiente-de-autorizacion`.
- **Producción (solo preparado, no desplegar):** dominios definidos en `.env.production.example`; requieren aprobación separada.

## 3. Procedimiento de despliegue staging (a ejecutar en host/VPS con Docker autorizado)

> **Instalación existente:** para actualizaciones posteriores use `cd /docker/unyx-commerce && git pull && bash deploy.sh` (Fase 9B.1). El flujo manual siguiente corresponde al primer aprovisionamiento.

```bash
# Verificar colisiones y Traefik existente antes de tocar nada
docker ps --format 'table {{.Names}}\t{{.Ports}}'
docker network inspect unyx-commerce-front 2>/dev/null || true

cp .env.staging.example .env.staging
chmod 600 .env.staging
# Editar secretos reales (DB, JWT, encryption key), dominios aprobados y SMTP de pruebas.
# Mantener PAYMENTS_SANDBOX_ENABLED=true y NOTIFICATIONS_SANDBOX_ENABLED=true en staging.

docker compose --env-file .env.staging config >/dev/null
docker compose --env-file .env.staging build

# Respaldo + migraciones controladas (staging independiente)
PROJECT_DIR=/docker/unyx-commerce ENV_FILE=/docker/unyx-commerce/.env.staging \
  CONFIRM_MIGRATION=APPLY bash infrastructure/scripts/migrate.sh

docker compose --env-file .env.staging up -d
docker compose --env-file .env.staging ps
```

> Nota: el respaldo inicial fallará si la base staging aún no existe; en el primer aprovisionamiento crear el volumen/base y ejecutar migraciones tras confirmar que no hay datos que respaldar, dejando registro de la excepción. No aplicar este atajo en actualizaciones.

## 4. Verificaciones obligatorias de staging

1. `docker compose ps` → todos los servicios `healthy`; PostgreSQL y worker sin puertos públicos.
2. `curl -fsS https://api.dev.commerce.unyxsolutions.com/api/health/ready` → DB y storage `up`.
3. `GET /api/v1/admin/system/overview` con superadmin → worker `UP`, sin alertas críticas no justificadas.
4. Publicar una página CMS (p. ej. `sobre-mi`) y verificar Storefront staging + ETag.
5. Compra digital Sandbox → entrega PDF con grant/token y descarga segura.
6. Reserva Sandbox → confirmación, ICS, Mis asesorías y calendario admin.
7. Verificar que Storefront Pao staging apunta al API staging y usa su propio `siteKey`.
8. Verificar que clientes `CLIENT_ADMIN` no acceden a `/sistema/diagnostico` ni a endpoints `/admin/system/*`.
9. Restaurar respaldo en instancia aislada con `restore-backup.sh` y validar arranque.
10. Confirmar que ningún dato/test usuario se comparte con producción.

## 5. Pao Barzallo Storefront

El frontend Pao (`demos_unyx/.../paola_luxviajes_demo`) es independiente. Para staging se compila con variables equivalentes a:

```bash
VITE_UNYX_API_URL=https://api.dev.commerce.unyxsolutions.com/api
VITE_UNYX_SITE_KEY=pao-barzallo
VITE_UNYX_PREVIEW_ORIGINS=https://dev.commerce.unyxsolutions.com
```

Se sirve tras Traefik en `STOREFRONT_DOMAIN` (propuesto), sin cambiar su diseño aprobado. El backend valida `STOREFRONT_ALLOWED_ORIGINS`, `siteKey` y `tenantId`, manteniendo aislamiento multicliente. Para previsualización CMS, el origen de staging del admin debe estar autorizado en `VITE_PAO_PREVIEW_URL`/`VITE_UNYX_PREVIEW_ORIGINS`.

## 6. Checklist de aceptación (estado real)

| Criterio | Estado |
|---|---|
| Archivos compose/Dockerfile/nginx/env revisados y preparados | Hecho (estático) |
| `docker compose config/build/up` | **Pendiente: sin Docker en la máquina actual** |
| Migraciones y healthchecks en contenedores | **Pendiente Docker** |
| Persistencia tras reinicio de contenedores | **Pendiente Docker** |
| Restauración pg_dump/restore en contenedor aislado | **Pendiente Docker** (prueba lógica local ejecutada; ver `BACKUP_Y_RECUPERACION.md`) |
| PostgreSQL no público / worker no expuesto | Configurado en archivos; falta verificación real en VPS |
| CMS página interna, producto digital Sandbox, PDF seguro, reserva Sandbox | Revalidado en host local con backend/base reales (ver `VALIDACION_DOCKER_FASE9A.md`); pendiente repetir en contenedores |
| Perfil sin datos demo | Verificado en Flujos E2E locales previos; pendiente smoke en staging |
| DNS/TLS staging | No ejecutado; dominios propuestos pendientes de autorización |

## 7. Rollback staging

Seguir `INFRAESTRUCTURA_UNYX_COMMERCE.md` §9: volver a commit/imagen anterior, restaurar `.env` desde bóveda, no borrar volúmenes; si hubo migración incompatible, restaurar backup verificado en instancia nueva y conmutar. No afectar otros servicios del VPS.
