# Configuración Traefik — UNYX Commerce

**Objetivo:** reutilizar el Traefik existente del VPS sin instalar un segundo proxy ni alterar otros servicios. Este documento prepara la configuración; no se aplicó en el VPS ni se modificó DNS.

## 1. Red compartida

El stack define redes con nombre:

- `unyx-commerce-front`: expuesta al proxy (frontend y backend).
- `unyx-commerce-back`: privada para PostgreSQL, backend y worker (PostgreSQL y worker no están en `front`).

El Traefik existente debe poder alcanzar `unyx-commerce-front`. Verificar primero:

```bash
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Networks}}' | grep -i traefik
docker network inspect unyx-commerce-front 2>/dev/null || true
```

Si Traefik usa otra red (por ejemplo `traefik-public`), **no recrear la red a ciegas**: opciones seguras son añadir el servicio a esa red existente y ajustar `traefik.docker.network` en labels, o conectar Traefik a `unyx-commerce-front` con autorización del administrador del VPS. No se ejecutó ningún cambio.

## 2. Routers y labels preparados

`docker-compose.yml` incluye:

**Frontend/admin (`unyx-commerce-frontend`):**

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.docker.network=unyx-commerce-front"
  - "traefik.http.routers.unyx-commerce-admin.rule=Host(`${ADMIN_DOMAIN}`)"
  - "traefik.http.routers.unyx-commerce-admin.entrypoints=websecure"
  - "traefik.http.routers.unyx-commerce-admin.tls=true"
  - "traefik.http.routers.unyx-commerce-admin.tls.certresolver=${TRAEFIK_CERT_RESOLVER:-letsencrypt}"
  - "traefik.http.routers.unyx-commerce-admin.service=unyx-commerce-admin"
  - "traefik.http.services.unyx-commerce-admin.loadbalancer.server.port=80"
```

**Backend/API (`unyx-commerce-backend`):**

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.docker.network=unyx-commerce-front"
  - "traefik.http.routers.unyx-commerce-api.rule=Host(`${API_DOMAIN}`)"
  - "traefik.http.routers.unyx-commerce-api.entrypoints=websecure"
  - "traefik.http.routers.unyx-commerce-api.tls=true"
  - "traefik.http.routers.unyx-commerce-api.tls.certresolver=${TRAEFIK_CERT_RESOLVER:-letsencrypt}"
  - "traefik.http.routers.unyx-commerce-api.service=unyx-commerce-api"
  - "traefik.http.services.unyx-commerce-api.loadbalancer.server.port=3000"
```

Ajustar `TRAEFIK_CERT_RESOLVER` al nombre real del resolver en el Traefik existente (no asumir `letsencrypt` sin verificarlo). En `docker-compose.dev.yml` se desactiva Traefik (`traefik.enable=false`) para desarrollo local.

## 3. Enrutamiento propuesto

| Entrada | Dominio propuesto (pendiente aprobación) | Destino |
|---|---|---|
| Panel admin | `ADMIN_DOMAIN` (`commerce-staging.unyxsolutions.com`) | frontend nginx :80 (proxy `/api` interno) |
| API/Storefront/Webhooks | `API_DOMAIN` (`commerce-api-staging.unyxsolutions.com`) | backend :3000 |
| Storefront Pao (servicio separado) | `STOREFRONT_DOMAIN` (`paobarzallo-staging.unyxsolutions.com`) | contenedor/serving del frontend Pao (a definir en su despliegue) |

El API público expone:
- Storefront: `/api/v1/storefront/sites/:siteKey/...`
- Webhooks (Datafast futuro/proveedores): `/api/v1/payments/webhooks/:provider/:configId`
- Health: `/api/health`, `/api/health/ready`

No exponer PostgreSQL, Mailpit ni el worker.

## 4. Certificados TLS

- Reutilizar el resolver ACME ya configurado en Traefik.
- Requisito previo: DNS autorizado apuntando al VPS y puertos 80/443 del proxy accesibles para el desafío ACME.
- Verificación posterior: `curl -I https://<dominio>` y revisar logs de Traefik; no ejecutado en esta fase.

## 5. Seguridad y restricciones de acceso

- Cabeceras de seguridad ya aplicadas en nginx (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
- Para staging, restringir panel admin mediante middleware Traefik existente de allowlist/VPN/basic auth si el VPS lo dispone; documentar la regla sin inventar credenciales.
- Rate limiting de aplicación en backend; opcionalmente añadir middleware Traefik de rate limit global sin afectar otros servicios.
- No modificar routers/middlewares compartidos de otros sistemas; usar nombres `unyx-commerce-*`.

## 6. Verificación de colisiones (solo lectura)

```bash
docker ps --format '{{.Names}} {{.Label "traefik.http.routers.unyx-commerce-admin.rule"}}' | grep unyx-commerce || true
docker network inspect unyx-commerce-front >/dev/null 2>&1 && echo "red existente: revisar antes de recrear"
docker inspect <traefik_container> --format '{{json .NetworkSettings.Networks}}'
```

No ejecutar `docker compose down -v` en el VPS ni eliminar redes/volúmenes compartidos.

## 7. Rollback Traefik

- Cambiar labels a un release anterior o retirar el router `unyx-commerce-*`; no detener Traefik ni tocar routers de otros servicios.
- Si se conectó Traefik a una red nueva, documentar y revertir únicamente la conexión añadida tras autorización.

## 8. Estado

Configuración preparada y revisada estáticamente. **No aplicada ni validada contra un Traefik real en esta máquina** (sin Docker/VPS).
