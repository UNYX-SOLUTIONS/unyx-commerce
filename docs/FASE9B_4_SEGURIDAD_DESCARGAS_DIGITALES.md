# Fase 9B.4 — Seguridad y descarga de archivos digitales

**Fecha:** 2026-01-02  
**Commit previo desplegado en staging:** `9992557` (Fase 9B.3, 4 contenedores healthy, migraciones Prisma 16/16 consistentes).  
**Alcance:** corregir la descarga administrativa de archivos digitales privados (HTTP 401) y eliminar la transmisión de JWT de sesión por URL, reforzando logs/headers, aislamiento multitenant y validación de la entrega al comprador.  
**Restricciones cumplidas:** sin conexión/despliegue en VPS, sin DNS/Traefik/UNYX Storage/credenciales reales, sin seed/reset/`db push`, sin migraciones Prisma nuevas (no se requirió cambio de esquema), sin dependencias nuevas.

## 1. Causa raíz confirmada

1. En `ProductEditorPage.tsx` el botón **Descargar (admin)** era un enlace directo `<a href="/api/v1/admin/commerce/products/{id}/assets/{asset}/download?siteId=...&tenantId=...&token=<JWT>">` con `target="_blank"`.
2. El navegador realizaba una navegación GET directa sin encabezado `Authorization`. `requireAuth` (`apps/backend/src/middleware/auth.ts`) solo lee `Authorization: Bearer`; nunca aceptó el JWT desde query string (correcto por seguridad), por lo que respondía **401 No autorizado**. El token pasado por URL no servía para autenticar y además quedaba expuesto en logs de Nginx/Traefik/Referer/historial.
3. El endpoint de descarga existía (`GET /api/v1/admin/commerce/products/:id/assets/:assetId/download`) con `requireAuth`, módulo `DIGITAL_PRODUCTS`, `cms:read` y scope por `resolveSiteScope`; la lógica de recuperación privada usaba `readDigitalAsset` → `getObject` con la configuración de Storage del sitio propietario.
4. No había streaming en backend para descargas privadas (se cargaba el archivo completo en memoria), `Content-Disposition` solo recortaba comillas/CRLF sin RFC 5987, y no se validaba que los bytes fueran realmente el contenido esperado antes de fijar headers.
5. Auditoría de tokens en URLs: el único JWT de sesión en URL era el enlace de descarga admin anterior (corregido). Los demás tokens en URL son **tokens específicos de alcance limitado** (activación/restablecimiento admin de un solo uso, verificación/recuperación de comprador, enlace de descarga con `DownloadToken` opaco expirable, token de calendario ICS opaco); no son JWT de sesión y se mantuvieron por compatibilidad, con logging seguro y limpieza de URL en la página de activación.

## 2. Solución implementada

### 2.1 Descarga administrativa autenticada (frontend + backend)

**Frontend (`apps/frontend`):**
- Nuevo `src/utils/download.ts`:
  - `downloadAuthenticatedFile`: usa el cliente `api` existente (interceptor agrega `Authorization: Bearer` desde `localStorage`, nunca query), `responseType: "blob"`, `X-Request-Id`/`X-Correlation-Id`, timeout de descarga separado (`getDownloadTimeoutMs`, configurable `VITE_DOWNLOAD_TIMEOUT_MS`, escala por tamaño hasta 30 min), progreso real `onDownloadProgress`, cancelación con `AbortSignal`.
  - Si el backend devuelve JSON/HTML (aunque sea HTTP 200) o un blob vacío, se trata como error y no se entrega como PDF; si el error HTTP viene como Blob JSON se parsea para mostrar el mensaje real (`getApiErrorMessage`) con `[Ref: ...]`.
  - `parseContentDispositionFilename` soporta `filename*` RFC 5987 (espacios, tildes, caracteres especiales) y `filename` ASCII.
  - `saveBlobAsFile` crea Object URL, dispara `<a download>` con el nombre original, libera la URL con `URL.revokeObjectURL` y elimina el elemento.
- `commerceService.downloadDigitalAssetAdmin(scope, productId, assetId, options)` realiza `GET /v1/admin/commerce/products/:id/assets/:assetId/download` con params `siteId`/`tenantId` y opciones de progreso/cancelación; sin token en URL.
- `ProductEditorPage`:
  - Botón **Descargar (admin)** ahora es un `button` que llama al servicio autenticado; estado `Descargando… X%` con bytes/nombre, barra de estado, **Cancelar descarga**, y botón deshabilitado mientras hay descarga para evitar clics duplicados.
  - `AbortController` liberado al desmontar; mensajes de error comprensibles; descarga admin no consume límites del comprador.
  - Se eliminó por completo el `href` con `token=${localStorage.getItem(...)}`.

**Backend (`apps/backend`):**
- Rechazo explícito de JWT en query string en `requireAuth`: si `req.query` contiene `token`, `access_token`, `refresh_token`, `id_token`, `jwt`, `auth`, `authorization` (string/array no vacío), responde `401 TOKEN_IN_QUERY_NOT_ALLOWED` incluso si además hubiera header (evita fugas en logs). `Authorization` exige formato `Bearer <token>` estricto y `jwt.verify` con `audience: "admin"`; audiencia y `sessionVersion` se validan (401 `SESSION_INVALIDATED` si difiere). No se debilitó ningún middleware.
- Streaming con memoria O(1) para la descarga admin:
  - `StorageProvider.getStream?` implementado en adaptador local (`createReadStream` con verificación de existencia), S3 (`Readable.fromWeb` sobre la respuesta firmada) y UNYX Storage (`GET /api/v1/files/:id/download?representation=original` con la API Key cifrada del sitio y timeout largo de stream; respuesta convertida a stream; fallback/errores saneados).
  - `storage.service.openObjectStream` resuelve el `StorageObject` privado del tenant/site, proveedor del registro (o configuración cifrada del sitio propietario) y fallback local legacy; `streamObjectToTempFile` escribe a un directorio temporal único `0700` con archivo `0600` mediante `pipeline` calculando SHA-256 en streaming; verifica checksum contra el `DigitalAsset` antes de entregar; limpia el temporal siempre (éxito, error, cancelación).
  - `commerce.service.prepareDigitalAssetAdminDownload(scope, productId, assetId)`: exige módulo `DIGITAL_PRODUCTS` del sitio, busca el asset por `id + productId + tenantId + siteId` (aislamiento estricto), construye la clave privada `tenantId/siteId/productId/fileName`, valida integridad y devuelve temporal + metadatos. **No toca `DownloadGrant`/`DownloadLog`** (no consume límites).
  - `commerce.controller.downloadDigitalAsset`: detecta el `Content-Type` real por firma binaria del archivo temporal (PDF/imagen, nunca asume PDF por extensión), fija `Content-Disposition` seguro RFC 5987 (`utils/contentDisposition.ts`), `Content-Length`, `Cache-Control: private, no-store`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Download-Kind: admin`; recién entonces hace streaming del archivo. Cualquier error de permiso/scope/asset/checksum/Storage ocurre antes de fijar headers: se responde JSON de error (no se envía HTML/JSON con `Content-Type: application/pdf`). En error durante el stream se corta la conexión, nunca se sustituye por JSON.
  - Temporal de descarga nunca se expone y se elimina en `finally`.
- Ajustes adicionales:
  - `portal.controller.downloadFile` (comprador): `Content-Type` detectado por bytes, `Content-Disposition` RFC 5987, `Content-Length`, `Pragma: no-cache`, `Referrer-Policy: no-referrer`, `X-Download-Kind: buyer`, manteniendo el motor existente (`resolveDownloadToken`/`downloadGrantFile`, límites, expiración, versión adquirida, transacción Serializable con reintento P2034, log de descarga).
  - `bookings.controller.publicDownloadIcs`: rechaza explícitamente un JWT de sesión (`eyJ...`) enviado en `query.token` (`400 JWT_IN_QUERY_NOT_ALLOWED`); sigue aceptando tokens opacos de pedido/booking de alcance limitado y headers `x-order-token`/`x-booking-token`; headers privados/no-store/nosniff/no-referrer.
  - `AdminAccessAcceptPage`: el token de activación/restablecimiento (token opaco de un solo uso, no JWT) se conserva solo en memoria y se retira de la URL con `history.replaceState` para evitar quedar en barra de direcciones/historial/Referer.

### 2.2 Seguridad de tokens, logs y headers
- **Backend logger Pino** (`utils/logger.ts`): redacción ampliada de `authorization`, `cookie`, `x-download-token`, `x-cart-token`, `x-order-token`, `x-booking-token`, `x-storefront-key`, `x-api-key`, `x-sandbox-signature` y comodines `*.token`, `*.accessToken`, `*.refreshToken`, `*.password`, `*.apiKey`, `*.secret`, `*.credentials`.
- **URL de requests/logs**: `utils/redact.ts` (`redactSensitiveText`, `sanitizeRequestUrl`) redacta parámetros sensibles (`token`, `access_token`, `refresh_token`, `id_token`, `jwt`, `auth`, `authorization`, `api_key`, `key`, `secret`, `signature`, `password`), `Bearer ...`, JWTs, API keys `unyx_*`, y valores `password/secret/token=...`; aplicado al serializer `req.url`, a `errorHandler` (log y mensajes JSON), al 404 y a mensajes de error; mensajes productores de Storage ya se sanean en `storage.provider`.
- **Headers de seguridad**: `Referrer-Policy: no-referrer` en Nginx del frontend/API, `apps/frontend/nginx-logging.conf`, respuestas de descarga admin/comprador/ICS; `Cache-Control: private, no-store` + `Pragma: no-cache` en descargas privadas; `X-Content-Type-Options: nosniff`; `Content-Disposition: attachment`; no se cachea en proxies compartidos (Nginx no tiene proxy_cache habilitado).
- **Nginx logging seguro**: nuevo `apps/frontend/nginx-logging.conf` (copiado a `/etc/nginx/conf.d/00-unyx-logging.conf` en la imagen) define `log_format unyx_safe` que **no registra Authorization, cookies ni Referer** y oculta query strings sensibles mediante `map` (`$uri?[REDACTED_QUERY]`). `apps/frontend/nginx.conf` usa `access_log /var/log/nginx/access.log unyx_safe;`. `infrastructure/nginx/nginx.conf` (referencia opcional) desactiva access_log por defecto y documenta copiar `nginx-logging.conf`.
- No se almacenan API Keys/credenciales en respuestas ni errores; las URLs firmadas/API Keys se redactan; los archivos privados no tienen ruta pública ni URL de Storefront.

### 2.3 Aislamiento multitenant
- `resolveSiteScope` + `requireCmsPermission("cms:read")` + módulo `DIGITAL_PRODUCTS` + `prepareDigitalAssetAdminDownload` filtran por `tenantId`, `siteId`, `productId` y `assetId`. Manipular `tenantId`/`siteId`/`productId`/`assetId` no permite leer archivos de otro tenant/sitio: CLIENT_ADMIN ajeno → 403 `FORBIDDEN_TENANT` (scope) o 404 `ASSET_NOT_FOUND` (producto/asset); SUPER_ADMIN debe indicar siteId y el tenant debe coincidir. La configuración de Storage/API Key cifrada usada es la del sitio propietario del asset (moldeada por `StorageObject` del tenant/site y `getStorageConfiguration(scope)`).
- Los archivos privados no se exponen en Storefront ni por `/api/uploads` (solo públicos).

### 2.4 Descarga del comprador — revisión sin duplicar motor
Se revisó y mantuvo el motor existente (`fulfillment.service.ts`):
- Grants se crean solo en `processPaymentConfirmed` tras pago confirmado (`PAID`, importe/entorno/módulo); `policySnapshot` congela la política.
- `resolveDownloadToken` valida token hash, tenant/site, scope `DOWNLOAD`, revocación/expiración de token y grant, expiración de acceso; `downloadGrantFile` valida grantId, límite (`maxDownloads` null=ilimitado, 0=ninguna, N=N), versión adquirida, checksum, y dentro de transacción Serializable incrementa `downloadsUsed` solo tras verificar integridad; reintenta ante `P2034` (concurrencia); registra `DownloadLog`.
- Descarga admin no invoca este motor ni modifica `DownloadGrant`/`downloadsUsed` (cubierto por pruebas unitarias de servicio/controlador y `adminDigitalDownloadScope`).
- Sin JWT de sesión en URLs; el `DownloadToken` es opaco, hasheado en BD, expirable y revocable; su enlace de notificación a la tienda usa `?token=` sobre el frontend de la tienda (fuera de este repo) — documentado como token específico de alcance limitado; no se usa como JWT de sesión.
- Semántica comercial no modificada (vacío/null ilimitado, 0 ninguna/inmediato, N límite/días).

## 3. Endpoints afectados

| Método/Ruta | Cambio |
|---|---|
| `GET /api/v1/admin/commerce/products/:id/assets/:assetId/download` | Descarga autenticada con streaming a temporal + integridad + headers seguros RFC 5987; `requireAuth` rechaza tokens en query; `Authorization: Bearer` obligatorio |
| Middleware `requireAuth` (todas las rutas admin) | Rechazo explícito de JWT en query (`401 TOKEN_IN_QUERY_NOT_ALLOWED`), Bearer estricto, `aud=admin` obligatoria, 401 con código para sesión invalidada |
| `POST /api/storefront/sites/:siteKey/downloads/:grantId/file` (portal comprador) | Sin cambio de reglas; headers mejorados (MIME real, RFC 5987, Cache-Control, Referrer-Policy, `X-Download-Kind: buyer`) |
| `GET /api/storefront/sites/:siteKey/bookings/:bookingNumber/ics` | Rechaza JWT en `query.token`; mantiene tokens opacos/headers; headers privados/no-referrer |
| Endpoints de subsistema de errores/404 | Mensajes y logs redactados (no exponen tokens query/Bearer/JWT) |

No se añadieron endpoints nuevos ni migraciones Prisma.

## 4. Archivos nuevos / modificados

**Backend nuevos:** `src/utils/contentDisposition.ts`, `src/utils/redact.ts`; tests `downloadSecurity.test.ts`, `storageStream.test.ts`, `adminDigitalDownload.test.ts`, `adminDigitalDownloadScope.test.ts`, `portalDownload.test.ts`.

**Backend modificados:** `src/middleware/auth.ts`, `src/middleware/errorHandler.ts`, `src/utils/logger.ts`, `src/app.ts`, `src/storage/contentType.ts`, `src/storage/storage.provider.ts`, `src/storage/storage.service.ts`, `src/modules/commerce/commerce.service.ts`, `src/modules/commerce/commerce.controller.ts`, `src/modules/commerce/portal.controller.ts`, `src/modules/bookings/bookings.controller.ts`, `tests/auth.test.ts`.

**Frontend nuevos:** `src/utils/download.ts`, `src/utils/download.test.ts`.

**Frontend modificados:** `src/modules/commerce/services/commerceService.ts`, `src/modules/commerce/pages/ProductEditorPage.tsx`, `src/modules/autenticacion/pages/AdminAccessAcceptPage.tsx`, `src/utils/apiError.ts`, `apps/frontend/Dockerfile`, `apps/frontend/nginx.conf`, `apps/frontend/nginx-logging.conf` (nuevo).

**Infra/config:** `docker-compose.yml` (`VITE_DOWNLOAD_TIMEOUT_MS` build arg), `.env*.example`, `apps/frontend/.env.example`, `infrastructure/nginx/nginx.conf`, `infrastructure/nginx/nginx-logging.conf` (nuevo), `infrastructure/scripts/validate-env.sh` (valida `VITE_DOWNLOAD_TIMEOUT_MS`).

**Documentación:** este documento, `docs/VALIDACION_FASE9B_4.md`, `docs/UNYX_Commerce_Documento_Maestro_v0.21.md`, README, BACKLOG, `docs/COMMERCE_ENTREGA_DIGITAL.md`, `docs/PROTECCION_ARCHIVOS_DIGITALES.md`, `docs/STORAGE_MULTITENANT.md`, `docs/INTEGRACION_UNYX_STORAGE.md`, guías de despliegue.

## 5. Riesgos, compatibilidad y limitaciones

- **Compatibilidad:** `.env.staging` existente sigue funcionando; `VITE_DOWNLOAD_TIMEOUT_MS` es opcional (default dinámico 120 s–30 min; ejemplo 900000). `UNYX_STORAGE_TIMEOUT_MS=15000` no afecta streams (timeout de stream mínimo 30 min). Nginx/Traefik/UNYX Storage sin cambios; sin migraciones.
- **Permisos:** una API Key de UNYX sin permiso de lectura privada devolverá error (se propaga el error real saneado; no se amplían permisos). El archivo local legacy sigue soportado.
- **Memoria/streaming:** la descarga admin usa disco temporal (O(1) memoria); el motor del comprador mantiene su implementación con buffer y verificación de checksum (no se duplicó para no alterar reglas/atomicidad); archivos próximos a 100 MB implican pico de memoria en la descarga del comprador. Documentado como mejora futura opcional.
- **Tokens opacos en URL:** enlaces de activación/restablecimiento, verificación de comprador y calendario ICS siguen usando tokens específicos en query (no JWT de sesión). Se mitiga con logging seguro, `Referrer-Policy: no-referrer` y limpieza de URL; migrarlos a fragmentos/POST queda como endurecimiento futuro fuera de alcance.
- **Nginx**: el formato `unyx_safe` oculta query sensible y omite Referer; el despliegue del `nginx-logging.conf` requiere rebuild de imagen frontend (lo hace `deploy.sh`). Si en algún host se usa otro Nginx delante (Traefik), revisar su logging.
- **Sesiones expuestas previamente:** los JWT que quedaron en logs de Nginx/Traefik antes de este cambio deben considerarse comprometidos si esos logs fueron accesibles; ver procedimiento §7. No se invalidaron sesiones reales ni se tocaron logs del VPS.
- **Pruebas reales:** sin Docker/PostgreSQL/UNYX Storage/navegador reales en esta máquina; ver `VALIDACION_FASE9B_4.md` para lo ejecutado y lo pendiente.

## 6. Procedimiento de validación en staging (manual, tras `git pull && bash deploy.sh`)

1. Desplegar y confirmar 4 contenedores healthy, migraciones `CONSISTENT` 16/16 y logs sin errores (`bash deploy.sh --status`).
2. En el editor del producto digital, abrir DevTools → Network y pulsar **Descargar (admin)**:
   - La petición `GET /api/v1/admin/commerce/products/{id}/assets/{id}/download?siteId=...&tenantId=...` **no contiene `token` ni JWT**; sí lleva `Authorization: Bearer …` (visible como header, no en URL).
   - Respuesta `200` con `Content-Type` real (`application/pdf`), `Content-Disposition: attachment; filename=...; filename*=UTF-8''...`, `Content-Length`, `Cache-Control: private, no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer`, `X-Download-Kind: admin`.
   - Progreso visible y descarga con nombre original (probar nombre con espacios/tildes); archivo descargado abre correctamente y `sha256sum` coincide con el original en Storage/local.
3. Verificar rechazo: llamar al endpoint sin `Authorization` y con `?token=<JWT>` → `401 TOKEN_IN_QUERY_NOT_ALLOWED` (no 200); con usuario de otro tenant/sitio → 403/404; con JWT vencido/revocado → 401; sin permiso `cms:read` → 403.
4. Verificar tamaños: PDF ~19 KB, ~7.5 MB, ~25 MB y ~100 MB (si el límite efectivo de Storage lo permite); confirmar progreso, memoria estable del backend (`docker stats`) y liberación de temporales (`/tmp/unyx-commerce-download-*` vacío tras descargar).
5. Verificar logs: `docker logs` backend sin Bearer/JWT/API Key ni `token=...` sin redactar; logs Nginx con `uri` redactado (`?[REDACTED_QUERY]`), sin Referer/Authorization. Probar que un `?token=` en una URL del admin no aparece legible en logs.
6. Verificar comprador (base de prueba aislada): compra sandbox confirmada → grant 3/30; descarga autorizada; 4.ª descarga rechazada; vencimiento; otro comprador rechazado; descarga admin no incrementa `downloadsUsed`. (No usar datos reales de Pao ni staging productivo.)
7. Verificar que `/api/uploads/...` público sigue sirviendo imágenes optimizadas y que archivos privados no tienen URL pública ni aparecen en Storefront.
8. Confirmar que los archivos existentes (PDF de 7.5 MB de Pao) siguen en UNYX Storage sin modificación y que no se alteró el sitio demo.

## 7. Procedimiento de respuesta ante exposición de tokens

Los JWT administrativos que estuvieron en URLs de descarga antes de esta corrección pueden existir en logs Nginx/Traefik/Referer de staging. Procedimiento recomendado (no ejecutado desde este entorno):

1. **Contener:** restringir acceso a los logs del VPS a administradores autorizados y rotar/exportar evidencia; no borrar logs sin autorización; no publicar tokens en tickets.
2. **Identificar:** localizar entradas `GET /api/v1/admin/commerce/products/.../download?...token=...` en logs del periodo previo al despliegue; el JWT contiene `sub`/`email`/`tenantId`. No pegarlos en chats/correos ni reutilizarlos.
3. **Invalidar sesiones administrativas afectadas** sin tocar datos ni contraseñas de otros usuarios:
   - Opción UI (SUPER_ADMIN): desactivar y reactivar al administrador desde **Clientes → Administradores** (incrementa `sessionVersion`, invalida tokens previos) o usar el flujo de restablecimiento de contraseña del panel (también incrementa `sessionVersion`).
   - Opción CLI en el VPS (sesión interactiva autorizada): `docker compose -f /docker/unyx-commerce/docker-compose.yml --env-file /docker/unyx-commerce/.env.staging run --rm --no-deps -it backend node apps/backend/dist/cli/reset-admin-password.js --confirm` (pide correo y nueva contraseña por TTY; incrementa `sessionVersion`, audita `ADMIN_PASSWORD_RESET`, no imprime secretos). Rotar la contraseña del usuario afectado y guardarla en gestor seguro.
   - Si el token expuso un SUPER_ADMIN, repetir para ese usuario y verificar `sessionVersion` en auditoría/logs.
4. **Sesiones de compradores:** si algún JWT de comprador hubiera quedado en logs (no detectado en el enlace admin), forzar cambio de contraseña o desactivar/reactivar la cuenta para incrementar su `sessionVersion`; revocar `DownloadToken` activos si corresponde desde la gestión de pedidos o esperar su expiración (son opacos y de corta vigencia).
5. **Rotar secretos si hubo sospecha de exposición de credenciales distintas al JWT** (no es el caso de este hallazgo): claves de cifrado/API Keys solo por procedimiento autorizado; nunca imprimir valores.
6. **Verificar:** cerrar sesiones de navegador antiguas, confirmar 401 `SESSION_INVALIDATED` con tokens previos, revisar `AdminAuditLog` (`ADMIN_PASSWORD_RESET`/cambios de admin) y confirmar que el nuevo despliegue no registra tokens en logs.
7. **Prevención:** tras desplegar esta fase, verificar `nginx-logging.conf` activo y que el frontend ya no genera URLs con `token`; revisar logs regularmente sin exponerlos.

## 8. Migraciones requeridas

Ninguna. Esta corrección no requiere cambios de esquema Prisma; se mantiene `20270101230000_phase9b2_storage_consistency_upload_limits` y el despliegue sigue siendo `git pull && bash deploy.sh` (sin seed/reset/db push).
