# Configuración Traefik — UNYX Commerce (nomenclatura definitiva)

**Objetivo:** reutilizar el Traefik existente del VPS de UNYX Solutions sin instalar un segundo Traefik ni modificar otros servicios. **Este documento es preparación: no se modificó el VPS, Traefik, DNS ni producción.**

> **Nota Fase 9A.2 (2026-12-31):** el `docker-compose.yml` del VPS en `/docker/unyx-commerce` fue editado manualmente durante el primer intento real; antes de `git pull`/`update-git.sh` debe revisarse y conciliarse (el script exige árbol limpio). Los labels/router no cambiaron; el worker ya recibe `CORS_ORIGIN` vía `x-app-env` para evitar crash-loop. Secuencia manual y rollback en `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`; validación real con Traefik sigue pendiente.

## 1. Nomenclatura definitiva de dominios

| Entorno | Panel administrativo | Backend API |
|---|---|---|
| **Desarrollo / staging VPS** | `https://dev.commerce.unyxsolutions.com` | `https://api.dev.commerce.unyxsolutions.com` |
| **Producción (preparada, NO activar)** | `https://commerce.unyxsolutions.com` | `https://api.commerce.unyxsolutions.com` |

Variables:

- Desarrollo/staging (`.env.staging`): `APP_ENV=staging`, `INSTANCE_NAME=unyx-commerce`, `COMPOSE_PROJECT_NAME=unyx-commerce`, `ADMIN_DOMAIN=dev.commerce.unyxsolutions.com`, `API_DOMAIN=api.dev.commerce.unyxsolutions.com`, `CORS_ORIGIN=https://dev.commerce.unyxsolutions.com`.
- Producción (`.env.production`, no desplegar): `APP_ENV=production`, `INSTANCE_NAME=unyx-commerce-prod`, `COMPOSE_PROJECT_NAME=unyx-commerce-prod`, `ADMIN_DOMAIN=commerce.unyxsolutions.com`, `API_DOMAIN=api.commerce.unyxsolutions.com`, `CORS_ORIGIN=https://commerce.unyxsolutions.com`.
- Storefront Pao: dominio pendiente de autorización en desarrollo; en producción se configura `STOREFRONT_DOMAIN`/`STOREFRONT_ALLOWED_ORIGINS` con el dominio real autorizado.

## 2. Red Traefik existente

Siguiendo la convención verificada en UNYX Storage/Barbosa:

- Red externa declarada en `docker-compose.yml`: `traefik` con `name: ${TRAEFIK_NETWORK:-traefik}`, `external: true`.
- `TRAEFIK_NETWORK`, `TRAEFIK_ENTRYPOINT` (default `websecure`) y `TRAEFIK_CERTRESOLVER` (default `letsencrypt`) **deben verificarse en el VPS antes de desplegar**. No se asumen valores reales.

```bash
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Networks}}' | grep -i traefik
docker inspect <contenedor-traefik> --format '{{json .NetworkSettings.Networks}}'
docker network ls
```

Si Traefik usa otra red (p. ej. `traefik-public`), configurar `TRAEFIK_NETWORK` con el nombre real. No crear otra red `traefik` si ya existe ni conectar Traefik a redes nuevas sin autorización. Caso `network_mode: host`: usar la red externa de servicio real verificada (como documenta UNYX Storage).

## 3. Routers y labels

`docker-compose.yml` define labels exclusivos con prefijo `${INSTANCE_NAME}`:

- Desarrollo/staging (`INSTANCE_NAME=unyx-commerce`):
  - Router admin: `unyx-commerce-admin` → `unyx-commerce-frontend:80`, regla `Host(dev.commerce.unyxsolutions.com)`.
  - Router API: `unyx-commerce-api` → `unyx-commerce-backend:3000`, regla `Host(api.dev.commerce.unyxsolutions.com)`.
  - Middlewares: `unyx-commerce-admin-security`, `unyx-commerce-api-security` (HSTS, nosniff, frameDeny, XSS, referrerPolicy, forceSTS).
- Producción (`INSTANCE_NAME=unyx-commerce-prod`): mismos labels con prefijo `unyx-commerce-prod-*` y dominios `commerce.unyxsolutions.com` / `api.commerce.unyxsolutions.com`, evitando colisión de routers en el mismo Traefik.

Cada servicio incluye `traefik.docker.network=${TRAEFIK_NETWORK:-traefik}`, `entrypoints=${TRAEFIK_ENTRYPOINT:-websecure}`, `tls=true`, `tls.certresolver=${TRAEFIK_CERTRESOLVER:-letsencrypt}`. Frontend y backend están en la red externa `traefik`; PostgreSQL y worker **no**.

## 4. Certificados TLS para subdominios anidados

`dev.commerce.unyxsolutions.com` y `api.dev.commerce.unyxsolutions.com` son subdominios válidos para ACME HTTP-01/TLS-ALPN; **no requieren wildcard** si cada router solicita su propio certificado. Requisitos:

1. Autorización explícita para crear registros DNS A/AAAA de cada host apuntando al VPS (no realizados en esta fase).
2. Puertos 80/443 del VPS accesibles al challenge ACME del `certresolver` real.
3. Verificar que el resolver configurado en Traefik sea el correcto (`TRAEFIK_CERTRESOLVER`) y no esté restringido a otros dominios.
4. Si Cloudflare está delante, verificar que el challenge del resolver elegido funcione (HTTP-01 requiere proxy desactivado o configuración compatible; TLS-ALPN/DNS-01 depende del Traefik existente). No cambiar configuración DNS/proxy sin autorización.
5. Comprobar emisión real tras autorización: `curl -fsSI https://dev.commerce.unyxsolutions.com` y `curl -fsSI https://api.dev.commerce.unyxsolutions.com` y revisar logs de Traefik (solo lectura).

No se asume que el wildcard `*.commerce.unyxsolutions.com` exista; cada router usa su `Host(...)` explícito.

## 5. Rutas y servicios

| Host | Router (dev) | Destino | Puertos publicados |
|---|---|---|---|
| `dev.commerce.unyxsolutions.com` | `unyx-commerce-admin` | `unyx-commerce-frontend:80` (nginx con proxy `/api`) | Ninguno en host; solo Traefik |
| `api.dev.commerce.unyxsolutions.com` | `unyx-commerce-api` | `unyx-commerce-backend:3000` | Ninguno en host; solo Traefik |
| PostgreSQL | — | `unyx-commerce-db:5432` red `unyx-commerce-back` | Ninguno |
| Worker | — | `unyx-commerce-worker` red `unyx-commerce-back` | Ninguno |

Webhooks Datafast futuros usarán `https://api.dev.commerce.unyxsolutions.com/api/v1/payments/webhooks/:provider/:configId` (endpoint existente), con TLS provisto por el mismo router API.

## 6. Verificación previa de colisiones (solo lectura)

```bash
docker ps -a --format '{{.Names}}\t{{.Image}}' | grep -E 'unyx-commerce-(frontend|backend|worker|db)$' || echo "sin colisiones"
docker network ls | grep -E 'unyx-commerce-(front|back)|traefik'
docker volume ls | grep -E 'unyx-commerce-(postgres-data|uploads-data|private-uploads-data)$' || echo "sin volúmenes previos"
docker ps --format '{{.Names}} {{.Label "traefik.http.routers.unyx-commerce-admin.rule"}}' | grep unyx-commerce || true
```

No ejecutar `docker compose down -v`, `docker system prune`, ni borrar redes/volúmenes compartidos. No reiniciar Traefik ni tocar routers de otros proyectos.

## 7. Rollback Traefik

- Retirar/volver a etiquetar únicamente los routers/middlewares `unyx-commerce-*` o `unyx-commerce-prod-*` del stack afectado; no detener Traefik.
- Si se otorgó autorización para añadir una red y se revierte, retirar solo esa conexión; no borrar redes compartidas.
- No modificar DNS en rollback sin autorización.

## 8. Estado

Configuración preparada y revisada estáticamente. **No aplicada ni verificada contra el Traefik real del VPS** (sin acceso SSH/daemon Docker en la máquina actual). Se requiere inspección autorizada en el VPS antes de desplegar.
