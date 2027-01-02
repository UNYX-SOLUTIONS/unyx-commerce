# Fase 10C — Correcciones derivadas de la validación real en staging

**Fecha:** 2026-01-02  
**Repositorios:** UNYX Commerce (`D:\Trabajos\_UNYX\unyx_commerce`) y Pao Barzallo (`D:\Trabajos\_UNYX\luxviajes\pao-barzallo`).  
**Arquitectura:** se mantiene Headless Commerce con repositorios/despliegues independientes; no se rediseñó la página de Paola ni se modificó el demo `pbarzallo.unyxsolutions.com`/`demos_unyx`.  
**Rutas VPS Pao:** `/docker/unyx-storefronts/pao-barzallo/dev` y `/docker/unyx-storefronts/pao-barzallo/prod` (futura).  
**INC-18:** se mantiene cerrada (VPS 16/16/16 migraciones, estado CONSISTENT; sin cambios en `deploy.sh`/`_migrations.sh` en 10C).

## 1. INC-16 — Imágenes públicas bloqueadas por CORP (P0, Commerce)
**Causa raíz:** el CORP restrictivo provenía de `helmet()` global en `apps/backend/src/app.ts` (`Cross-Origin-Resource-Policy: same-origin` por defecto). `publicUploadsRouter` no sobrescribía el header para respuestas públicas, por lo que `/api/uploads/...` devolvía 200/webp correctos pero el navegador bloqueaba la carga desde el dominio independiente de Pao. No se encontró CORP en Nginx/Traefik ni en base de datos.
**Solución:**
- `apps/backend/src/storage/storage.routes.ts`: validación estricta de `tenantId`/`siteId`/`fileName` (sin `/`, `\`, `.`/`..`, controles, >255), clave normalizada exacta y consulta exclusiva con visibilidad `public`; se conserva `Content-Type` real (`detectContentType`), `ETag`, `Cache-Control`, `X-Content-Type-Options: nosniff` y `X-Content-Representation`; se añade `Cross-Origin-Resource-Policy: cross-origin` únicamente tras resolver un objeto público válido, incluyendo respuestas 304. Errores/traversal/privados siguen pasando por Helmet con `same-origin`; nunca se consulta `private`.
- `apps/backend/src/modules/commerce/portal.controller.ts`: descarga digital de comprador añade explícitamente `Cross-Origin-Resource-Policy: same-origin` (además de Helmet).
- No se desactivó Helmet ni CORP global; no se añadió CORS global con comodines; clasificación multitenant aislada por scope/clave.
**Pruebas:** `apps/backend/tests/publicMediaCorp.test.ts` (6/6): imagen pública local/representación original, representación UNYX `primary`/`optimized`, 304 con CORP cross-origin, 404/privado con `same-origin` sin consultar private, traversal/rutas anidadas rechazadas sin tocar almacenamiento, aislamiento tenant/site. Suite Pao/BFF de assets sin cambios.

## 2. INC-19 — Verificación SSL prematura (P0, Pao)
**Causa raíz:** `scripts/deploy-common.sh` ejecutaba `verify_https` una sola vez con `curl --max-time 15`; durante el primer despliegue Traefik aún emitía el certificado ACME y el script marcaba fallo aunque los contenedores estuvieran healthy.
**Solución:**
- `verify_https` reintenta de forma acotada; `HTTPS_VERIFY_TIMEOUT_SECONDS` (default **180**), `HTTPS_VERIFY_INTERVAL_SECONDS` (default 5), `HTTPS_PROBE_TIMEOUT_SECONDS` (default 15).
- Clasificación: transitorios TLS/conexión (curl rc 28/35/60/7/56; HTTP 5xx) se reintentan; permanentes (DNS rc 6, HTTP 4xx, configuración) fallan de inmediato; timeout final informa claramente sin declarar éxito.
- Nunca se usa modo inseguro de curl; solo certificado válido y HTTP 200 en `/healthz` y `/api/storefront/site` permiten continuar.
- Primer despliegue sin tag anterior: se informa explícitamente que no hay rollback automático y los contenedores quedan activos para diagnóstico/reconciliación; con tag anterior real se ejecuta `up -d --no-build` de rollback.
- `--status` usa un único probe HTTPS (sin espera de 180 s).
**Pruebas:** `scripts/tests/deploy-common.test.sh` (10/10): emisión tardía con reintentos y éxito, timeout TLS sin registros, DNS permanente sin esperar timeout, rollback con versión anterior, HTTP 404 permanente, etc. (`pnpm test:deploy`).

## 3. INC-20 — SEO de ambientes DEV (P0, Commerce/Pao/BFF/Nginx)
**Causa raíz:** Commerce devolvía el SEO publicado (`indexable=true`, `canonicalUrl=https://paobarzallo.com`); el BFF Pao lo reenviaba sin política por ambiente; Nginx staging no advertía noindex; el frontend no aplicaba robots/canonical según la respuesta; no había defensa de ambiente fuera del CMS.
**Solución:**
- **Commerce:** `applyStorefrontSeoPolicy` en `storefront.service.ts` fuerza `indexable=false` en `APP_ENV` no productivo para `site` y páginas (incluye SEO nulo) y conserva lo publicado en producción; `storefront.controller.ts` añade `X-Robots-Tag: noindex, nofollow, noarchive` en no producción y `noindex, nofollow` en producción si el SEO publicado es `indexable=false`. Defaults/seed SEO actualizados a `https://www.paobarzallo.com` (sin tocar textos legales aprobados).
- **BFF Pao:** `server/src/services/seo.ts` + `storefront.service.ts`: DEV fuerza `indexable=false`, canonical al origen de `STOREFRONT_PUBLIC_URL` (DEV `https://dev.pbarzallo.unyxsolutions.com`) y `X-Robots-Tag` en todas las respuestas; PROD conserva `indexable`/title/description publicados y normaliza el host canónico a `https://www.paobarzallo.com` conservando la ruta (cualquier host externo/apex se reemplaza por el origen público configurado); producción con `indexable=false` añade `X-Robots-Tag`.
- **Nginx staging (`nginx.staging.conf`):** `X-Robots-Tag: noindex, nofollow, noarchive` (server y locations con `add_header`), `location = /robots.txt` `Disallow: /`, `location = /sitemap.xml` 404, `sub_filter` inyecta `<meta name="robots" content="noindex, nofollow">` en HTML; no depende del CMS. PROD no hereda noindex.
- **Frontend Pao:** `PaoCmsProvider` aplica `meta[name=robots]`, `link[rel=canonical]` y favicon según SEO publicado/DEV; `DemoLegalPage` usa origen www en PROD y origen actual en DEV/local; default SEO www; preview CMS conserva noindex.
- **Pruebas:** Commerce `cmsPages.test.ts` (+2 política SEO); Pao `bff.test.ts` (+4 staging/prod/canonical/noindex), `nginxSeo.test.ts` (2), frontend tests; `usePaoPage`/Shop sin índice.
**Pendiente de validación real:** curl headers/meta/robots en DEV y PROD, y revisión del contenido SEO aprobado transferido a PROD.

## 4. INC-21 — Identidad y menús CMS (P1, Pao documentación + favicon)
- Contrato completo en `pao-barzallo/docs/CONTRATO_IDENTIDAD_CMS.md`: fuente de verdad en Commerce (Tema, Globales HEADER/FOOTER/SEO, Menús HEADER/FOOTER, páginas), campos API, consumo en Pao, reglas de aprobación y procedimiento; no se reemplaza el diseño ni el contenido comercial automáticamente.
- Pao añade consumo de `theme.favicon.url` (`PaoCmsProvider`) además de logo/menús/globales/SEO ya existentes; fallbacks locales si el campo falta.
- Sin cambios de diseño visual ni textos comerciales.

## 5. INC-22 — Reconciliación del registro de despliegue (P0, Pao)
**Causa raíz:** `deploy-common.sh` escribía `.deployed-version` y `last.env` solo tras una verificación exitosa; el primer intento falló por TLS y el reintento retornaba no-op antes de generarlos.
**Solución (`scripts/deploy-common.sh`):**
- Antes de declarar no-op verifica `compose config --quiet`, labels Docker `com.docker.compose.project`/`com.docker.compose.service` (proyecto correcto, contenedores frontend/bff), imágenes efectivamente en ejecución (tags esperados), healthchecks, `/ready` autenticado, HTTPS y consistencia de `.deployed-version` + `.deploy-pao/<env>/last.env` (commit, tag, dominio, entorno, storefront).
- Si runtime es válido pero registros faltan o son inconsistentes: reconstruye ambos atómicamente con `RECORD_TYPE=reconciliation`/`record_type=reconciliation`, `RECONCILED_AT`/`reconciled_at_utc` actuales y commit/tag/dominio/storefront verificados; **no** escribe `DEPLOYED_AT`/`deployed_at_utc` histórico ni `previous.env`; log explícito de reconciliación; sin rebuild ni reinicio.
- Si imágenes coinciden pero health/readiness/HTTPS falla: no reconstruye ni reinicia; falla con diagnóstico para reintentar cuando TLS/servicio esté disponible (evita rollback/rebuild innecesario).
- Registros originales (`RECORD_TYPE=deploy`) siguen escribiéndose atómicamente en despliegues reales; `previous.env` también atómico; se conserva compatibilidad con registros previos sin `RECORD_TYPE`.
- Pruebas 10/10: reconciliación sin registros, no-op consistente sin reescritura, registros inconsistentes, proyecto incorrecto no es no-op, imágenes correctas con TLS fallido no rebuild/up, rollback, etc.

## 6. INC-23 — Shop inicialmente en blanco (P1, Pao)
**Revisión y cambios:**
- `AppErrorBoundary` global en `main.tsx` evita pantalla blanca ante error de renderizado y ofrece recargar/ir a tienda.
- `ShopPage`: skeleton de catálogo durante carga (`aria-busy`/`sr-only`), error de catálogo con reintento, vacío total vs categoría sin productos diferenciados, aviso no bloqueante si falla la intro CMS, contador gramatical singular/plural (`1 producto o servicio` / `N productos y servicios`).
- `PaoImage`: placeholder accesible `pao-img--placeholder` si `src` falta o falla la carga, sin `<img>` roto; `PaoCatalogProvider` ya no usa imagen estática de fallback por defecto en modo Commerce (`includeStaticFallbackImages === true` solo explícito); `ShopSection` muestra estado de carga en vez de desaparecer y no sustituye imagen live ausente por imagen estática.
- Sin productos estáticos como fallback en modo Commerce; sin rediseño.
- Pruebas: `src/ecosystem/shopPresentation.test.tsx` (4), tests raíz Pao 71/71; typecheck/build OK.

## 7. INC-24 — Página CMS Shop devuelve 404 (P1, Pao)
- **Decisión:** `shop` es un recurso CMS **opcional** para la operación del catálogo. La tienda opera con catálogo real y contenido base si la página no está publicada.
- `usePaoPage.ts` (`classifyPaoPageError`): solo HTTP 404/`UPSTREAM_NOT_FOUND` se clasifica como ausencia opcional sin error; **401, 403, 5xx, timeout, conexión** se reportan con mensaje específico y `optionalMissing=false`; Shop muestra aviso no bloqueante para errores no-404.
- No se ocultan errores de autenticación/permisos/servidor; no se crean/publican páginas automáticamente; no hay fallback de productos estáticos. Procedimiento para crear/publicar `shop` en Commerce documentado en `Pao/docs/CONTRATO_IDENTIDAD_CMS.md` §3.
- Pruebas: `src/cms/usePaoPage.test.ts` (4: 404 opcional, 401, 403, 500/timeout/conexión); BFF preserva códigos upstream (tests existentes).

## 8. Archivos modificados/creados
**Commerce:** `apps/backend/src/storage/storage.routes.ts`, `modules/commerce/portal.controller.ts`, `modules/storefront/storefront.service.ts`, `storefront.controller.ts`, `modules/cms/globals.service.ts`, `prisma/seed.ts`; `tests/publicMediaCorp.test.ts` (nuevo), `tests/cmsPages.test.ts`; `docs/{FASE10C_CORRECCIONES_STAGING,MATRIZ_INCIDENCIAS_PAO_COMMERCE,BACKLOG,PROGRESO_LANZAMIENTO_PAO,PLAN_LANZAMIENTO_PAO_BARZALLO,DEPLOY_STAGING_PAO,DEPLOY_PRODUCTION_PAO,CHECKLIST_GO_LIVE_PAO,FASE10B_RECTIFICACION_PAO_INDEPENDIENTE}.md`, `docs/UNYX_Commerce_Documento_Maestro_v0.25.md` (nuevo), `README.md`.
**Pao:** `scripts/deploy-common.sh`, `scripts/tests/deploy-common.test.sh` (nuevo), `package.json` (`test:deploy`), `nginx.staging.conf`, `server/src/services/seo.ts` (nuevo), `server/src/services/storefront.service.ts`, `server/src/app.ts`, `server/src/routes/storefront.routes.ts`, `server/tests/{bff.test.ts,helpers/mockCommerce.ts}`, `src/{main.tsx,components/PaoImage.tsx,components/AppErrorBoundary.tsx,cms/PaoCmsProvider.tsx,cms/PaoCatalogProvider.tsx,cms/usePaoPage.ts,ecosystem/ShopPage.tsx,ecosystem/shopPresentation.ts,ecosystem/shopPresentation.test.tsx,cms/usePaoPage.test.ts,demo/DemoLegalPage.tsx,demo/ShopSection.tsx,config/nginxSeo.test.ts,styles/performance.css}`, `DEPLOY.md`, `docs/{ARQUITECTURA.md,CONTRATO_IDENTIDAD_CMS.md}` (nuevo).

## 9. Validaciones ejecutadas
| Repo | Validación | Resultado |
|---|---|---|
| Commerce | Backend type-check / lint / build | OK |
| Commerce | Backend pruebas nuevas CORP + SEO (`publicMediaCorp`, `cmsPages`) | 21/21 OK |
| Commerce | Backend suite completa | **173 passed, 30 failed**; los 30 fallos son `Can't reach database server at localhost:5434` en 7 archivos de integración (sin PostgreSQL local), ninguno por cambios 10C |
| Commerce | Frontend lint / type-check / test / build | OK; tests **39/39** |
| Commerce | Compose `config --quiet` con `.env.example` temporal | exit 0 |
| Commerce | Suite scripts despliegue | 41/41 (sin cambios en 10C; INC-18 cerrada) |
| Pao | Type-check frontend / BFF | OK |
| Pao | Build frontend / BFF | OK |
| Pao | Tests raíz (frontend + BFF) | **83/83** (12 archivos; incluye integración Nginx+BFF) |
| Pao | Tests BFF (`server`) | **47/47** |
| Pao | Tests scripts despliegue (`pnpm test:deploy`) | **10/10** |
| Pao | Compose DEV y PROD `config --quiet` con env ficticio | exit 0 ambos |
| Pao | Bundle scan secretos (`dist/assets/*.js`) | 0 coincidencias |
| Pao | Sintaxis scripts (`bash -n`) y Nginx tests unitarios | OK; `nginx -t` no ejecutado (sin binario/Nginx local) |

## 10. Limitaciones
- Sin conexión al VPS ni daemon Docker local: no se desplegó, no se validaron imágenes reales R2/navegador, headers/meta DEV/PROD en vivo, reconciliación real ni Playwright.
- `nginx -t` real no se ejecutó localmente; se cubrió con test de configuración y Compose config. Validar sintaxis en VPS antes del próximo despliegue.
- Suite backend Commerce completa requiere PostgreSQL local (30 pruebas de integración fallan por `localhost:5434` ausente); no se levantó DB.
- Pao no define script `lint`; se ejecutaron type-check/tests/build. No se enviaron correos reales ni se activaron pagos.

## 11. Comandos exactos de despliegue
### UNYX Commerce (VPS `/docker/unyx-commerce`, sin cambios en este despliegue de Pao)
```bash
cd /docker/unyx-commerce
git pull --ff-only
bash deploy.sh --check
bash deploy.sh
bash deploy.sh --status
```
(El fix INC-16/INC-20 de Commerce requiere desplegar Commerce; `deploy.sh` recompila y valida según flujo existente/INC-18.)

### Pao DEV (`/docker/unyx-storefronts/pao-barzallo/dev`)
```bash
mkdir -p /docker/unyx-storefronts/pao-barzallo
cd /docker/unyx-storefronts/pao-barzallo
git clone --branch main https://github.com/UNYX-SOLUTIONS/pao-barzallo.git dev   # si no existe
cd /docker/unyx-storefronts/pao-barzallo/dev
git pull --ff-only
# .env.staging con credencial DEV real y BFF_SESSION_SECRET; no imprimir secretos
bash deploy-staging.sh --check
bash deploy-staging.sh
bash deploy-staging.sh --status
```
Variables opcionales TLS: `HTTPS_VERIFY_TIMEOUT_SECONDS=180` (default), `HTTPS_VERIFY_INTERVAL_SECONDS=5`, `HTTPS_PROBE_TIMEOUT_SECONDS=15`. En un primer fallo TLS, corregido el certificado reejecutar `bash deploy-staging.sh`: reconciliará registros sin rebuild/reinicio.

### Pao PROD futuro (`/docker/unyx-storefronts/pao-barzallo/prod`, solo autorizado)
```bash
mkdir -p /docker/unyx-storefronts/pao-barzallo
cd /docker/unyx-storefronts/pao-barzallo
git clone --branch main https://github.com/UNYX-SOLUTIONS/pao-barzallo.git prod
cd /docker/unyx-storefronts/pao-barzallo/prod
# .env.production aprobado, credenciales/base/Storage/SMTP productivos independientes
bash deploy-production.sh --check
bash deploy-production.sh --confirm-production
bash deploy-production.sh --status
```
Verificación sugerida tras desplegar Commerce/Pao DEV: headers `X-Robots-Tag`, `/robots.txt`, `/sitemap.xml` 404, `/api/storefront/site` indexable=false/canonical DEV, CORP cross-origin en `/api/uploads/...` desde navegador, Shop operativo sin página CMS `shop` publicada, y `Shop` con errores 401/403/500 visibles (no confundidos con 404).

## 12. INC-25 — Compra como invitado bloqueada por HTTP 403 (P0, integrado en 10C)
**Causa raíz confirmada en VPS:** Nginx devolvía 403 antes del BFF por `limit_except GET { deny all; }` en `location /api/storefront/` (heredado de Fase 10A.2, cuando el BFF era solo lectura), tanto en `nginx.staging.conf` como en `nginx.production.conf`. Evidencia real: `access forbidden by rule, request: "POST /api/storefront/cart/items HTTP/1.1"`. Se auditó sesión anónima (GET `/session` + cookies), CSRF/Origin, cliente HTTP, credencial Storefront, middleware de carrito/checkout, asociación y rotación: el fallo no estaba en el BFF ni en Commerce; la comunicación autenticada ya funcionaba. Hallazgos adicionales: Nginx sustituía `X-Forwarded-Proto` de Traefik por `$scheme` interno (http) y usaba timeouts de 30s para proxy; el BFF no creaba carrito en un POST directo sin GET `/cart` previo; el frontend no ofrecía confirmación/badge de contador ni evitaba dobles clics; había referencias técnicas a UNYX Commerce en fichas.

**Corrección:**
- **Nginx DEV/PROD (paridad):** allowlist exacta de métodos del inventario BFF (`GET HEAD POST PATCH DELETE OPTIONS`) con `deny all` para el resto (PUT/TRACE/CONNECT bloqueados); solo se modifica `location /api/storefront/`. Se añade `map $http_x_forwarded_proto $pao_forwarded_proto` (acepta https/http del proxy confiable, fallback `$scheme`) y `proxy_set_header X-Forwarded-Proto $pao_forwarded_proto`; `proxy_read_timeout/proxy_send_timeout/send_timeout` 300s y `proxy_buffering off` para descargas digitales hasta 100 MB. Se conservan rutas explícitas del BFF, CSRF, Origin, cookies HttpOnly/Secure/SameSite y aislamiento multitenant.
- **BFF Pao:** `POST /api/storefront/cart/items` crea carrito anónimo server-side si la sesión aún no tiene `cartToken` (el token sigue solo en la sesión BFF; nunca vuelve al navegador). No se modifica el motor comercial de Commerce. Se mantiene el merge del carrito invitado en login y la rotación de sesión; el frontend refresca el carrito tras login.
- **Frontend Pao:** confirmación visible global (`role=status`) y badge inmediato del contador en header; botones de agregar/comprar deshabilitados durante la operación y bloqueo por ref contra solicitudes duplicadas; mensajes comprensibles mediante `cartFeedback.ts` (sin filtrar marcas/errores técnicos); reintento único de CSRF tras rotación de sesión; `PaoEcosystemProvider` refresca carrito tras login; se eliminaron referencias visibles a UNYX Commerce en ProductPage/ShopPage/AdvisoryPage/checkout; no se rediseñó la página. La confirmación de pago existente sigue verificándose server-side con webhook/token de pedido en sesión, no por redirección del navegador.

**Pruebas añadidas:** `server/tests/nginxBff.integration.test.ts` (9) parsea los dos `nginx.*.conf`, asserta paridad/allowlist/XFP/timeouts y ejecuta un proxy local que aplica esa política delante del BFF real y un mock Commerce stateful: GET catálogo, POST carrito anónimo directo, PATCH/DELETE, checkout invitado, Sandbox aprobado/rechazado/pendiente, registro/verificación/login con carrito conservado y nueva compra de comprador existente, rechazo CSRF/Origin/métodos/rutas no soportadas, reservas, descarga digital GET/POST y aislamiento de carritos/compradores/tenant. Se ejecutó localmente (`pnpm --dir server test` 47/47; `pnpm test` 83/83). **Limitación local:** no hay binario Nginx ni daemon Docker; la prueba atraviesa la política Nginx parseada y el BFF real mediante proxy de integración, pero `nginx -t` y el tráfico real por Traefik deben validarse en VPS/CI con Nginx real antes del despliegue.

