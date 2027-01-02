# UNYX Storefront BFF — Guía de reutilización para futuros clientes

**Fecha:** 2026-01-02  
**Alcance:** cómo reutilizar el BFF implementado en Pao Barzallo (`server/`) para otro cliente/sitio de UNYX Commerce sin introducir lógica específica de Pao en el núcleo ni en Commerce. No requiere crear un repositorio nuevo en esta fase.

## 1. Qué es genérico y qué es adaptador

**Núcleo reusable (copiar/importar `server/src` o extraer a paquete compartido en el futuro):**
- `config/env.ts` (validación Zod de variables; nombres `UNYX_*`, `BFF_*`, `STOREFRONT_PUBLIC_URL`).
- `clients/commerce.client.ts`: cliente HTTP tipado con `x-storefront-key` server-side, allowlist de métodos/rutas, timeouts, cancelación, reintentos seguros, validación de respuestas y errores.
- `routes/health.routes.ts`, `routes/storefront.routes.ts`: health/ready y endpoints de sitio/CMS/catálogo/categorías/producto/relacionados.
- `schemas/commerce.ts`: validación de respuestas y parámetros; `services/storefront.service.ts` (reescritura de URLs públicas); `services/cache.ts`.
- `security/*`: rate limiting, base de cookies HttpOnly/Secure/SameSite/CSRF/Origin; `utils/*`.
- `Dockerfile`, tests de contrato con upstream simulado.

**Adaptador específico del cliente:**
- Identidad visual y componentes del frontend (se mantiene el repo/framework de cada cliente).
- Mapeo de DTOs Commerce → view model del sitio (en Pao: `src/cms/PaoCatalogProvider.tsx`, `paoHero.ts`, `paoLanding.ts`; otros clientes pueden tener otros bloques/secciones).
- Variables de entorno específicas del despliegue (dominio, siteKey, credencial).
- Mapeo de rutas públicas/nombres de servicio Docker/Traefik y orígenes de preview CMS.

## 2. Pasos para un cliente nuevo

1. **Crear credencial Storefront** en Commerce para el sitio (panel del sitio → Storefront credentials) con orígenes permitidos del dominio del cliente. No copiar la credencial en el repo.
2. **Copiar/instalar el BFF** (ej. carpeta `server/` del repo del cliente o paquete interno futuro `@unyx/storefront-bff`). Mantener `server/package.json` con Fastify/Zod/TypeScript/Vitest.
3. **Configurar variables server-side** (archivo `.env.<env>` del VPS, permisos 600, nunca en Git/build args):
   - obligatorias: `NODE_ENV`, `APP_ENV`, `PORT`, `UNYX_COMMERCE_API_URL`, `UNYX_COMMERCE_SITE_KEY`, `UNYX_STOREFRONT_KEY`, `STOREFRONT_PUBLIC_URL`, `BFF_SESSION_SECRET`, `BFF_REQUEST_TIMEOUT_MS`, `BFF_LOG_LEVEL`.
   - opcionales: `BFF_READY_TIMEOUT_MS`, `BFF_UPSTREAM_MAX_RETRIES`, `BFF_RATE_LIMIT_*`, `BFF_CACHE_TTL_SECONDS`, `BFF_CORS_ALLOWED_ORIGINS`, `BFF_TRUST_PROXY`, `BFF_PUBLIC_MEDIA_BASE_URL`.
4. **Configurar el frontend** para consumir solo `/api/storefront/*` (same-origin) mediante un cliente tipado equivalente a `bffClient.ts`; no usar `VITE_UNYX_STOREFRONT_KEY` ni URLs directas a Commerce.
5. **Copiar/adaptar Docker/Nginx de staging**: dos servicios (`<cliente>-frontend` y `<cliente>-bff`), red privada interna, solo frontend en Traefik, proxy `/api/storefront/` → BFF, healthchecks, memoria/CPU razonables, `read_only`/`no-new-privileges` cuando aplique.
6. **Adaptar mapeo de contenido/catálogo** al diseño del cliente (precios siempre desde `priceCents`/`offer` del servidor; formatear solo al mostrar; no calcular descuentos/imponer precios en frontend/BFF).
7. **Definir política de fallbacks**: por defecto sin fallbacks silenciosos; modo demo solo explícito con flag de build/configuración.
8. **Pruebas**: copiar/adaptar `server/tests/bff.test.ts` (upstream simulado) y pruebas de routing/mapeo/precios; contract tests con fixtures reales; validar credencial/ready en staging antes de exponer dominio.

## 3. Rutas BFF estándar reutilizables

`/health`, `/ready`, `/api/storefront/site`, `/pages/:slug`, `/menus/:location`, `/catalog`, `/catalog/categories`, `/catalog/featured`, `/catalog/products/:slug`, `/catalog/products/:slug/related`.

Si un cliente necesita otras operaciones (carrito, checkout, cuenta, descargas, reservas), añadir endpoints BFF explícitos que llamen a los endpoints reales documentados en `CONTRATO_API_STOREFRONT.md`; **nunca** un proxy genérico ni aceptar `siteKey`/URLs/tenant desde el navegador. Las fases de sesión/CSRF/cookies de `security/session.ts` deben completarse antes de exponer flujos de comprador.

## 4. Seguridad no negociable

- `UNYX_STOREFRONT_KEY` y `BFF_SESSION_SECRET` solo server-side; cero prefijos `VITE_`; cero secretos en Dockerfile/build args/imágenes/logs/Git.
- Rate limiting configurable; límites de body; métodos restringidos; validación Zod estricta de query/params; rechazo de `siteKey`/tenant/URL manipulados; CORS restrictivo; logs con redacción; correlación `X-Request-Id`.
- Timeouts y cancelación; reintentos solo GET idempotentes ante fallos transitorios; errores con códigos controlados sin filtrar cuerpos internos.
- Cookies `HttpOnly; Secure; SameSite=Lax` + CSRF/Origin para operaciones mutables; separación total entre sesión de comprador y credencial Storefront (no implementado aún en 10A.2 para Pao; base en `security/session.ts`).
- No exponer API Keys/rutas físicas/URLs firmadas; archivos privados nunca públicos.
- `BFF_TRUST_PROXY` seguro por defecto (`false`); configurar solo saltos de proxy confiables.

## 5. Checklist de aceptación para un cliente nuevo

- [ ] `/health` OK y `/ready` OK validando credencial real con lectura (`getSite`).
- [ ] Bundle frontend sin credencial (`x-storefront-key`/key no presentes).
- [ ] Sitio/catálogo/producto/categorías/relacionados responden desde BFF en staging.
- [ ] Precios enteros conservados en contrato y formateados solo en presentación.
- [ ] Errores 401/403/404/429/5xx muestran estado claro y no fallback estático.
- [ ] Aislamiento: no se puede seleccionar otro sitio/tenant por query/path; credencial del sitio correcta.
- [ ] Docker Compose config válido; healthchecks; red privada BFF; sin puertos BFF publicados; Traefik solo frontend.
- [ ] Logs redactados; headers de seguridad; CORS same-origin/default restrictivo.
- [ ] Plan de rollback (flags/versión) y documentación de staging actualizada.

## 6. Evolución recomendada (no implementada aún)

- Extraer `server/src` a paquete interno versionado (`packages/storefront-bff`) cuando existan ≥2 clientes, manteniendo adaptadores por cliente separados.
- Añadir almacén de sesiones persistente (SQLite/Redis) y endpoints BFF de carrito/checkout/cuenta/downloads/bookings en las fases 10A.4–10A.6.
- Añadir contract tests automáticos con un mock de Commerce generado desde `CONTRATO_API_STOREFRONT.md` para detectar cambios de contrato.
