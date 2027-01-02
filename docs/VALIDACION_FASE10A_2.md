# VALIDACIÓN FASE 10A.2 — Storefront BFF y catálogo

**Fecha:** 2026-01-02  
**Repositorios:** `unyx_commerce` (código base `c3c519a`) y `paola_luxviajes_demo` (`6e1a767`).  
**Entorno:** Windows 11, Node 24 (local), pnpm 10.33.2; upstream Commerce simulado en proceso HTTP local; **sin** daemon Docker, **sin** UNYX Commerce staging real, **sin** UNYX Storage/R2, **sin** navegador/Playwright. No se conectó al VPS. Las pruebas simuladas se diferencian de las reales.

## 1. Resultados ejecutados

| Validación | Comando | Resultado |
|---|---|---|
| Dependencias BFF | `pnpm --dir server install` | OK (`fastify`, `zod`, dev TS/vitest; lockfile propio) |
| Type-check BFF | `pnpm --dir server type-check` | **OK** |
| Build BFF | `pnpm --dir server build` | **OK** (dist generado, `dist/index.js`) |
| Tests BFF | `pnpm --dir server test` | **26/26 OK** (upstream HTTP simulado) |
| Type-check Pao | `pnpm --dir . type-check` | **OK** |
| Tests Pao (incluye BFF por descubrimiento Vitest) | `pnpm --dir . test` | **49/49 OK** (26 BFF + 23 frontend: hero 9, routing 3, bffClient 6, modos 2, DemoHero 3) |
| Build Pao | `pnpm --dir . build` (`tsc --noEmit && vite build`) | **OK** (1749 módulos; dist generado) |
| Bundle sin credenciales | búsqueda `x-storefront-key`, `unyx_sf_`, `UNYX_STOREFRONT_KEY` en `dist/assets/*.js` | **0 coincidencias** |
| Docker Compose staging | `docker compose -f docker-compose.staging.yml --env-file <env ficticio> config --quiet` | **exit 0** |
| Docker real (build/up) | `docker info` | **Bloqueado**: daemon Docker no disponible (`dockerDesktopLinuxEngine` no encontrado) |
| Lint | — | **No configurado** en el proyecto Pao/BFF (no hay eslint config/script preexistente; no se añadió dependencia innecesaria); typecheck estricto + tests + build usados |
| Playwright / navegador | — | **No disponible**; sin pruebas visuales reales |

## 2. Pruebas BFF (upstream simulado HTTP) — 26/26

1. Validación de configuración al iniciar (faltantes/URL inválida/secret longitud) sin exponer valores.
2. Credencial `x-storefront-key` inyectada server-side; `siteKey` fijo; nunca presente en body/headers de respuesta.
3. Manipulación de `siteKey`/`tenantId`/`site`/`url`/`apiKey` por query → 400 sin llamar upstream; path de otro sitio → 404.
4. Rutas upstream no autorizadas/proxy genérico inexistente → 404; métodos POST/PUT/PATCH/DELETE → 405.
5. Slugs/locations inválidos y path traversal → 400/404 antes de llamar upstream.
6. Catálogo publicado: nombre/slug/descripciones/precio regular (`priceCents:999`), moneda, categorías, imágenes, disponibilidad, orden, `offer` del servidor y URLs de assets reescritas al origen público.
7. Catálogo vacío → `data:[]`, `total:0`, sin productos ficticios.
8. Categorías publicadas, destacados y relacionados.
9. Detalle de producto + relacionados + price promocional (`1299` vs `1599`).
10. Filtros/paginación reenviados a Commerce (`category`, `search`, `sort`, `page`, `pageSize`, `featured`); valores inválidos/`pageSize>100` → 400.
11. Site/página CMS/menú con assets resueltos.
12. Caché TTL + ETag + `If-None-Match` → 304 sin segunda llamada upstream; `Cache-Control public`.
13. Upstream 401 → BFF 401 `UPSTREAM_AUTH_ERROR` sin key; 403/404/500 preservados con códigos controlados; producto inexistente 404.
14. Timeout upstream (delay 1300ms vs timeout 1000ms) → 504 `UPSTREAM_TIMEOUT` en <3s.
15. `/health` 200; `/ready` 200 con lectura real `getSite` y credencial válida; key inválida → 503 `commerce_credentials`; upstream caído → 503 `commerce_unavailable`; sin secretos en respuesta.
16. Rate limiting configurable: tercera solicitud con límite 2 → 429 `RATE_LIMITED` + `Retry-After`; `/health` no limitado.
17. CORS restrictivo: Origin no permitido → 403 `ORIGIN_NOT_ALLOWED`; preflight de origen permitido → 204 + headers.
18. Redacción en logs estructurados: capturados logs con stream Pino, sin `UNYX_STOREFRONT_KEY`, sin token query, sin Bearer; contiene `[REDACTED]`.
19. Headers seguridad/correlación: `X-Request-Id`/`X-Correlation-Id`, `nosniff`, `no-referrer`; error con `Cache-Control: no-store` y requestId.
20. Error 401 upstream no devuelve datos estáticos/catálogo al frontend.
21. `/health` exacto sin secretos; endpoints admin de Commerce no accesibles vía BFF; catálogo público sin `digitalAssets`/rutas privadas; 401/403/500 no cacheados (respuesta posterior 200 real); rate limiting con proxies confiables usa IP real del comprador aun con mismo Nginx IP y spoof izquierdo en XFF; config rechaza hop-count/comodines (`2`, `*`, inválidos).

## 3. Pruebas frontend Pao — 23/23 (sin contar BFF)

- `src/cms/paoHero.test.ts` (9): mapeo hero/CMS existente.
- `src/demo/DemoHero.test.tsx` (3): render hero y preservación de diseño.
- `src/routing.test.ts` (3): modo `pao` (`/` demo Pao, `/demo`→`/` con query/hash, preview CMS, shop/asesorías/legales), modo `commercial` conserva landing UNYX en `/` y `/demo`; preview funciona.
- `src/commerce/bffClient.test.ts` (6): cliente consume `/api/storefront` por defecto sin `x-storefront-key`/Authorization; ETag/304 y clasificación de errores; bloqueo de flujos directos no migrados; mapeo catálogo con precio 999→`9.99` y `formatPriceCents(999)="$9.99 USD"`, promoción 1499; catálogo vacío sin invención; estado inicial Commerce sin productos estáticos (SSR).
- `src/config/runtime.modes.test.tsx` (2): modo demo explícito conserva estáticos/landing; predeterminado Commerce + raíz Pao.
- Regresión existente: hero tests y build completos; CSS/estilos/estructura visual no modificados salvo copy/estado de precio/related condicional.

## 4. Evidencia de preservación visual

- No se editaron archivos de estilos (`src/styles/*`, `tailwind` theme) ni recursos `public/pao`.
- `DemoHero`, `DemoHeader`, `DemoFooter`, `IdentityStrip`, `AboutSection`, `NewsletterSection`, `DemoLegalPage` conservan markup/estructura; solo `DemoApp` oculta `DemoBackLink`/sufijo demo según `VITE_PAO_ROOT_MODE=pao`.
- `ProductCard` conserva diseño; solo se añadió precio promocional tachado condicional y formateo desde centavos usando las clases existentes (`text-pao-muted line-through`).
- `ProductPage` conserva galería, layout y CTAs; se añadió sección de relacionados solo cuando el endpoint devuelve productos, usando `ProductCard`/`SectionLabel` existentes.
- `ShopPage` conserva filtros/tarjetas; estados loading/error/vacío reutilizan `EmptyState`/textos del sistema visual.
- Pruebas visuales reales en navegador: **pendientes** por falta de Playwright/Chromium y de entorno staging; el build y los tests de render pasan.

## 5. Matriz de pruebas obligatorias (sección 15)

| # | Requisito | Estado / evidencia |
|---|---|---|
| 1 | Credencial Storefront inyectada correctamente | **OK simulado** (`bff.test` verifica header upstream) |
| 2 | Credencial nunca en respuestas públicas | **OK** (body/headers/logs/bundle scan) |
| 3 | Rechazo manipulación siteKey | **OK** (400 query / 404 path) |
| 4 | Rechazo rutas upstream no autorizadas | **OK** (allowlist cliente + no proxy + 405) |
| 5 | Catálogo publicado | **OK simulado**; real pendiente |
| 6 | Catálogo vacío | **OK** |
| 7 | Categorías | **OK simulado**; real pendiente |
| 8 | Detalle producto | **OK simulado**; frontend usa endpoint |
| 9 | 999 centavos mostrado como $9.99 | **OK** (`formatPriceCents`, `mapCatalog`) |
| 10 | Precio promocional | **OK** (1499/1599; UI tachado; servidor `offer`) |
| 11 | Relacionados | **OK** (BFF + endpoint + render condicional) |
| 12–16 | 401/403/404/500/timeout upstream | **OK** simulado |
| 17 | Rate limiting | **OK** (429 + Retry-After) |
| 18 | Redacción logs | **OK** (captura Pino; Nginx sin headers sensibles) |
| 19 | Health y readiness | **OK** (ready valida credencial real de lectura) |
| 20 | Ausencia fallbacks silenciosos | **OK en código/tests iniciales**; catálogo Commerce vacío/error sin estáticos; CMS institucional conserva fallback hasta 10A.3 |
| 21 | Compatibilidad modo demo original | **OK** (`VITE_CATALOG_SOURCE=demo`, `VITE_PAO_ROOT_MODE=commercial`) |
| 22 | Navegación y diseño responsive | **Parcial**: routing tests + CSS sin cambios + build; verificación navegador/staging pendiente |

## 6. Limitaciones reales y pruebas pendientes en staging

- **No se ejecutó** con Commerce real ni con credencial real; falta crear/configurar `.env.staging` en VPS (no en repo), levantar `pao-barzallo-dev-bff`/`frontend`, resolver/certificar `dev.pbarzallo.unyxsolutions.com` (DNS/Traefik no tocados) y validar `/api/storefront/catalog` con New York/Eurotrip/Panamá publicados.
- **Docker** no disponible (solo `compose config` validado); no se construyeron imágenes reales ni se ejecutó Nginx proxy real.
- **No Playwright/Chromium**: pruebas visuales/responsive y E2E navegador pendientes.
- El rate limiting con proxies se validó mediante `app.inject` simulando Nginx IP y cadena XFF; falta validarlo con Traefik/Nginx reales en staging. Configuración segura: `BFF_TRUST_PROXY` solo acepta IPs/CIDR explícitos (staging: subred privada `172.30.0.0/24`); Nginx conserva el X-Forwarded-For saneado por Traefik y no añade la IP interna; rechazados hop-count/comodines. La prueba concreta con Traefik real queda pendiente.
- Flujos carrito/checkout/cuenta/descargas/reservas quedan fuera de esta fase y bloqueados en modo integrado; su migración corresponde a 10A.4–10A.6.
- Categoría administrativa y "cambios sin publicar" son incidencias independientes de Commerce; no se corrigieron ni se ocultaron en BFF.
