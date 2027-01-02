# Validación Fase 9B.4 — Seguridad y descarga de archivos digitales

**Fecha:** 2026-01-02  
**Entorno:** Windows 11, Node 22, Vitest; sin daemon Docker, sin PostgreSQL en `localhost:5434`, sin UNYX Storage/R2 real, sin Chromium/Playwright y sin acceso al VPS. Las pruebas con mocks/sintéticos se diferencian explícitamente de las pruebas reales.

## 1. Resultados ejecutados

| Suite | Comando | Resultado |
|---|---|---|
| Backend typecheck | `pnpm --filter @unyx-commerce/backend type-check` | OK |
| Backend lint | `pnpm --filter @unyx-commerce/backend lint` | OK |
| Backend build | `pnpm --filter @unyx-commerce/backend build` | OK |
| Backend tests no-DB | `vitest run --exclude 'tests/*integration*'` | **160 aprobadas / 164**; 4 fallas exclusivamente por PostgreSQL local ausente (`bootstrapAdmin` 1, `health /ready` 1, `observability` 2) |
| Backend nuevos tests Fase 9B.4 | ver §2 | **37/37** aprobadas |
| Frontend typecheck | `tsc --noEmit` | OK |
| Frontend lint | `eslint src` | OK |
| Frontend tests | `vitest run` | **36/36** (incluye 6 nuevas de descarga) |
| Frontend build | `vite build` | OK (incluye `download`/`ProductEditorPage` actualizados) |
| Prisma | Sin cambios de esquema; no se ejecutó migración | N/A |
| Scripts despliegue | `bash -n`; `validate-env.sh` ampliado con `VITE_DOWNLOAD_TIMEOUT_MS` (opcional) | OK; pruebas 9B.3 38/38 no modificadas por lógica de despliegue (solo validación de variable opcional) |

## 2. Pruebas nuevas backend (mocks/sintéticos)

- `auth.test.ts` (+5): JWT admin solo por query → `401 TOKEN_IN_QUERY_NOT_ALLOWED` sin consultar DB; query token incluso con header válido → 401; audiencia distinta de admin → 401; `sessionVersion` anterior → `401 SESSION_INVALIDATED`; Bearer + audiencia admin + sesión vigente → acepta.
- `downloadSecurity.test.ts` (6): `Content-Disposition` con espacios/tildes/Ñ usando RFC 5987; saneamiento CRLF/comillas/`../`/`: `; `Content-Type` PDF detectado por bytes desde archivo; redacción de query token/`access_token`/`signature`, Bearer, JWT, API key y password en textos/logs; URL sanitizada conserva parámetros no sensibles.
- `storageStream.test.ts` (8): streaming local a temporal con SHA-256 y cleanup; checksum incorrecto → `409 ASSET_CORRUPTED` y temporal eliminado; archivo inexistente → 404; `LocalStorageProvider.getStream`; `UnyxStorageProvider.getStream` con representación `original` privada y API Key del sitio; error 403 de UNYX sin filtrar API Key/URL firmada; archivo sintético **19 KB, 7.5 MB, 25 MB y 100 MB** con SHA-256 correcto en streaming; `StorageObject` privado registrado.
- `adminDigitalDownload.test.ts` (4): controller admin streaming con headers `Content-Type`, `Content-Disposition` RFC 5987, `Content-Length`, `Cache-Control: private, no-store`, `Pragma`, `nosniff`, `Referrer-Policy`, `X-Download-Kind: admin`, bytes exactos y cleanup; 403 de scope antes de headers/servicio; 404 asset inexistente no fija `Content-Type` PDF ni envía JSON como PDF; checksum inválido falla antes de entregar bytes.
- `adminDigitalDownloadScope.test.ts` (3): búsqueda acotada `id+productId+tenantId+siteId`, clave privada `tenant/site/product/fileName` y checksum; tenant/sitio ajeno → 404 sin tocar Storage; producto ajeno → 404; no invoca `downloadGrant`.
- `portalDownload.test.ts` (11): compra/descarga autorizada incrementa `downloadsUsed` atómicamente y registra log; 4.ª descarga (3/3) → 429; límite null ilimitado; límite 0 → 429; acceso vencido → 410; token revocado/vencido y grant revocado → 410/403; token de otro sitio/tenant → 404; grantId manipulado → 403; versión no adquirida → 409; checksum distinto → 409 + log DENIED sin consumir; reintento Serializable ante `P2034` incrementa una sola vez; token inválido no consume.
- `portal.controller.downloadFile` headers privados mejorados (cubierto por código; `Content-Disposition` y MIME testeados unitariamente).

## 3. Pruebas nuevas frontend

`src/utils/download.test.ts` (6):
- parseo `filename*` UTF-8 (espacios/tildes/Ñ) y `filename` ASCII;
- timeout separado y escalado por tamaño (19 KB / 100 MB);
- solicitud por cliente autenticado: URL sin `token=`, params sin token, `responseType: "blob"`, timeout ≥120 s, headers de correlación, `AbortSignal`, progreso hasta 100 %;
- error HTTP con Blob JSON → mensaje comprensible con `[Ref: req-abc]` y código preservado;
- respuesta 200 HTML/JSON o blob vacío se rechaza (no se entrega como PDF);
- cancelación explícita se propaga.

## 4. Matriz de pruebas obligatorias y estado

| Prueba | Estado | Evidencia / motivo |
|---|---|---|
| Descarga admin PDF 19 KB | **Simulada OK**; real pendiente | `storageStream` + `adminDigitalDownload` sintéticos; real requiere VPS/Docker |
| Descarga admin PDF 7.5 MB | **Simulada OK** (streaming/checksum); real pendiente | `storageStream` archivo sintético 7.5 MB; sin HTTP/Nginx real |
| Descarga admin PDF 25 MB / 100 MB | **Simulada OK** en streaming local; real pendiente | `storageStream` archivos sintéticos 25/100 MB verificados SHA-256 y cleanup |
| Archivo superior al límite configurado | **Unitario OK** (carga) | `digitalPolicyUpload.test.ts` (límite exacto vs +1 byte); descarga de asset existente no reaplica límite de subida |
| Nombre con espacios, tildes, caracteres especiales | **Unitario OK** | `downloadSecurity`, `adminDigitalDownload`, `download.test.ts` |
| Descarga desde proveedor local | **Unitario/mocks OK**; real pendiente | `storageStream` + provider local; sin contenedor real |
| Descarga desde UNYX Storage | **Unitario/mocks OK**; real pendiente | `UnyxStorageProvider.getStream` con fetch mock y headers/representación; sin UNYX/R2 real |
| SHA-256 original vs descargado | **Sintético OK** | hash verificado en `streamObjectToTempFile`; E2E real pendiente |
| Archivo inexistente | **Unitario OK** | `FILE_NOT_FOUND` 404 y controller no fija headers |
| API Key sin permiso lectura | **Unitario OK** (403 mapeado, mensaje saneado); real pendiente | `storageStream`; falta prueba con UNYX real |
| UNYX Storage no disponible | **Unitario OK** (503/errores preservados en provider; mocks); real pendiente | `storageProviderDelivery`/`storageStream`; sin servicio real caído |
| Sesión vencida | **Unitario OK** | JWT expirado → 401 `INVALID_TOKEN` (auth tests) |
| Sesión revocada | **Unitario OK** | `sessionVersion` anterior → 401 `SESSION_INVALIDATED` |
| JWT ausente | **Unitario OK** | `requireAuth` 401 |
| JWT exclusivamente por URL | **Unitario OK** | `TOKEN_IN_QUERY_NOT_ALLOWED`, sin DB ni servicio |
| Acceso entre tenants/sitios | **Unitario OK** + pruebas scope existentes | `adminDigitalDownloadScope`, `auth`/`cmsScope`; E2E real pendiente |
| URLs generadas sin JWT de sesión | **Verificado en código/componente/tests** | `ProductEditorPage` sin `href` con token; `download.test.ts`; `AdminAccessAcceptPage` limpia URL; auditoría global sin otros JWT en URL |
| Logs sin credenciales | **Unitario OK** | `redactSensitiveText`/`sanitizeRequestUrl`; logger redact paths; Nginx `unyx_safe` configurado (sin validación nginx real) |
| Archivos privados no expuestos en Storefront | **Verificado en código** | Sin ruta pública para privados; uploads solo públicos; comprador requiere token/grant; E2E real pendiente |
| Respuestas privadas no cacheadas | **Unitario OK** | `Cache-Control: private, no-store`, `Pragma: no-cache` en admin/comprador/ICS; Nginx sin proxy_cache |
| Compra sandbox confirmada / grant | **Pendiente real** | Requiere PostgreSQL/entorno aislado; lógica existente y tests unitarios de reglas |
| Descarga autorizada comprador | **Unitario OK (mocks)**; real pendiente | `portalDownload.test.ts` |
| Descarga antes del pago | **Pendiente real/E2E** | No hay grant si no hay pago confirmado (flujo existente `processPaymentConfirmed`); integración bloqueada por DB |
| Otro comprador / aislamiento | **Pendiente real/E2E**; unitario de token de otro sitio/tenant OK | `portalDownload`; falta E2E con 2 compradores |
| Límite 3 / 4.ª rechazada | **Unitario OK** | `portalDownload`: 3/3 → 429 |
| Acceso vencido | **Unitario OK** | `portalDownload`: `ACCESS_EXPIRED` 410 |
| Descargas concurrentes | **Unitario OK** (reintento P2034); real pendiente | `portalDownload` simula conflicto Serializable; falta concurrencia real contra PostgreSQL |
| Descarga admin sin consumo | **Unitario OK** | `adminDigitalDownloadScope` no usa `downloadGrant`; `portalDownload` separado; E2E admin+comprador pendiente |

## 5. Regresiones revisadas

- Se ejecutaron backend no-DB (160/164, 4 fallas de conexión PostgreSQL conocidas), frontend (36/36), typecheck/lint/build backend y frontend. Las suites de integración dependientes de PostgreSQL/Storage/Docker no pudieron ejecutarse localmente (mismo bloqueo documentado en 9B.2/9B.3).
- Carga grande, progreso, slugs, categorías, optimización de imágenes, reconciliación Storage y despliegue 9B.3 no fueron modificados funcionalmente; solo se amplió `validate-env.sh` con `VITE_DOWNLOAD_TIMEOUT_MS` opcional y `.env*.example`/Dockerfile/compose.
- Scripts de despliegue: `bash -n` OK; la lógica de migraciones 9B.3 no cambió (38/38 pruebas previas no fueron alteradas; la única variación fue añadir variable opcional al loop de timeouts de `validate-env.sh`).

## 6. Limitaciones y pendientes reales

- **No se ejecutó** Nginx real, Docker, UNYX Storage/R2, PostgreSQL, navegador real ni descargas HTTP end-to-end; las pruebas de streaming/temporales son unitarias con archivos sintéticos y mocks fieles.
- No se validó visualmente el progreso/cancelación en navegador real ni la descarga de 100 MB contra UNYX Storage (sujeta al límite real del proveedor).
- No se ejecutó el E2E de compra sandbox ni concurrencia real contra PostgreSQL.
- Al desplegar, revisar manualmente en staging el flujo descrito en `FASE9B_4_SEGURIDAD_DESCARGAS_DIGITALES.md` §6 y aplicar el procedimiento de exposición de tokens §7 si corresponde.
