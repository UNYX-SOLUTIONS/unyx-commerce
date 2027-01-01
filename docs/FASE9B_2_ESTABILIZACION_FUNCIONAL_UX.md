# Fase 9B.2 — Estabilización funcional, integración Storage y experiencia de usuario

**Fecha:** 2027-01-01  
**Commit de referencia previo desplegado en staging:** `3174988` (Fase 9B.1).  
**Alcance:** corrección de los 11 hallazgos funcionales de staging sobre UNYX Commerce (`/docker/unyx-commerce`, `.env.staging`, 4 contenedores healthy, cliente Pao Barzallo, sitio `pao-barzallo`, perfil `MIXED`, proyecto Storage `Pao Barzallo - Commerce DEV` `f32055fe-960b-4a57-b17a-537de989707e`).  
**Restricciones respetadas:** sin acceso ni modificación del VPS, sin cambios en Traefik/DNS/R2 productivo/volúmenes/seed/reset/`db push`, sin recrear clientes/credenciales/SUPER_ADMIN, sin pagos ni correos reales, sin modificar el sitio demo de Pao.

## 1. Resumen de estado

| FIX | Estado | Causa raíz | Solución principal | Pruebas |
|---|---|---|---|---|
| FIX-01 | Implementado y validado por pruebas unitarias | `storage.routes.ts` servía bytes optimizados (`optimized.webp`) con `Content-Type` derivado de la URL `.jpg` original | Detección de MIME por firma binaria real (`WEBP/JPEG/PNG/GIF/PDF`), entrega por defecto de representación primaria con fallback a original, `Content-Length`, `ETag` fuerte + 304, `Cache-Control`, `nosniff`; URLs existentes intactas | `mediaOptimization.test.ts`, `storageProviderDelivery.test.ts` |
| FIX-02 | Implementado y validado por pruebas unitarias | `MediaAssetDto` solo exponía `sizeBytes/width/height` del original; metadatos de Storage no se mapeaban | `MediaOptimizationDto` con original/optimizado (peso, dimensiones, MIME), reducción de transferencia, espacio físico, proveedor, estado, original conservado, fallback y motivo; UI compacta en tarjetas | `mediaOptimization.test.ts` (incluye PNG transparencia, fallback y legacy local) |
| FIX-03 | Implementado; pruebas unitarias de utilidad y typecheck/lint/build | Lógica `slugify` duplicada en algunas pantallas y ausente en otras; edición manual no controlada | Utilidad única `slug.ts` + componente reutilizable `SlugField` (generación en tiempo real, acentos/símbolos, edición manual, regenerar explícito, conflicto en ámbito, sin sobrescribir slugs existentes); aplicado a clientes, sitios, productos, categorías y páginas; backend mantiene validación definitiva y unicidad | `slug.test.ts`; backend existente de unicidad/validación |
| FIX-04 | Implementado; pendiente validación UI/E2E en staging | El editor solo listaba checkboxes; sin estado vacío ni búsqueda/creación rápida; persistencia backend ya existía pero no era usable sin categorías previas | `CategoryMultiSelect` reutilizable: búsqueda, selección múltiple, chips con eliminación, carga, vacío explicativo, creación rápida con slug automático y publicación, refresco sin perder formulario; aislamiento backend por tenant/site ya validado en `validateProductRefs`; persistencia en borrador/publicado | Typecheck/lint/build; pruebas backend existentes de categorías pendientes de ejecución con PostgreSQL |
| FIX-05 | Implementado y validado por pruebas unitarias de flujo distribuido | Al fallar `delete` remoto se lanzaba error pero la referencia local ya se había eliminado en algunos flujos; en digital se ignoraba el error remoto | Modelo `StorageDeletionJob` (intención recuperable), flujo intención → eliminación remota → limpieza local → `COMPLETED`/`REMOTE_DELETED`/`FAILED`, auditoría; si Storage rechaza se conserva la referencia local y se muestra el motivo real; reintentos idempotentes; reemplazo seguro sin borrar el archivo nuevo si falla la limpieza del anterior | `storageDeletion.test.ts` (7 casos: 403, 404 idempotente vía DELETE, limpieza local fallida, reintentos, aislamiento) |
| FIX-06 | Implementado; pruebas unitarias de política/validación; E2E de compra pendiente de PostgreSQL | La UI mostraba textos “(futuro)” y no persistía la política desde el producto; el backend usaba `attributes.digitalPolicy` pero la UI enviaba metadatos al `DigitalAsset` y no al producto | Política efectiva unificada (`resolveDigitalPolicy`): producto → columnas DigitalAsset (compatibilidad) → default de prueba; inputs reales en pestaña Archivo digital con ayuda de vacío/0/N; guardado con borrador/publicado; validación Zod frontend/backend; límites/expiración/concurrencia ya aplicados en fulfillment (transacción Serializable); descarga admin separada no consume límite | `digitalPolicyUpload.test.ts`; integración de fulfillment existente bloqueada sin PostgreSQL |
| FIX-07 | Implementado; causa raíz documentada; pruebas unitarias de límites/validación | Timeout HTTP global del frontend de 15 s aplicado también a subidas (aborto `NS_BINDING_ABORTED`); timeout de 15 s backend→Storage; `memoryStorage` y límite único de 15 MB | Cliente de subida con timeout separado configurable (`VITE_UPLOAD_TIMEOUT_MS`, por tamaño hasta 15 min); timeout backend→Storage específico para transferencias; `diskStorage` temporal para digitales; límites por sitio (multimedia 15 MB, PDF digital hasta 100 MB, otros digitales 15 MB) configurables y validados en backend/frontend; Nginx 200M se conserva (suficiente, no era la causa) | `digitalPolicyUpload.test.ts` (límite exacto/+1 byte, MIME, corrupto, vacío), `upload.test.ts` |
| FIX-08 | Implementado; UI compilada; validación navegador pendiente | Sin progreso real; botón atascado en “Cargando…” y sin cancelar/reintentar | `uploadFileWithProgress` con `onUploadProgress` real y componente `UploadProgress` reutilizable (Multimedia, reemplazo y Archivo digital): nombre, tamaño, %, bytes, estados preparando/subiendo/procesando/verificando/completado/cancelado/error, cancelar con AbortController y reintentar | `upload.test.ts`; typecheck/lint/build |
| FIX-09 | Implementado y validado por pruebas unitarias de timeouts/errores | Timeout único global de 15 s; sin cancelación; reintentos sin verificación de estado incierto | Timeout de subida separado y configurable; cancelación explícita; reintento verifica primero si el backend ya registró el archivo antes de reenviar; backend idempotente por checksum para digital (no duplica versión activa) y compensación recuperable si falla la persistencia tras subida remota | `upload.test.ts`, `digitalPolicyUpload.test.ts`, `storageDeletion.test.ts` |
| FIX-10 | Implementado; pruebas unitarias de mapeo | Errores genéricos sin límite, causa ni referencia | Mapeo accionable (tamaño con límite, formato, credencial/permisos, conexión, timeout, cancelado, proveedor, integridad, duplicado, persistencia, configuración); `X-Request-Id`/`X-Correlation-Id`, `requestId`/`correlationId` en respuestas de error y `[Ref: ...]` en UI; mensajes remotos saneados (sin API Key, URLs ni secretos); logs sin credenciales | `upload.test.ts`, `storageProviderDelivery.test.ts` (403/429/mensaje saneado) |
| FIX-11 | Implementado y validado por pruebas unitarias de reconciliación | No existía reconciliación Commerce↔Storage ni trazabilidad de eliminaciones fallidas; borrado remoto fallido dejaba huérfanos sin registro | `StorageDeletionJob` + `runStorageReconciliation` dry-run: referencias locales sin objeto, objetos sin referencia (candidato, sin borrado automático), eliminaciones pendientes/fallidas/remotas con limpieza local pendiente, cargas incompletas, checksums y versiones inconsistentes; filtros por visibilidad/tipo; verificación remota por objeto (sin listado); historial de jobs/auditoría; acción explícita `retry_deletion` solo superadmin y auditada; UI en Almacenamiento | `storageReconciliation.test.ts`, `storageDeletion.test.ts` |

**No declarado validado en staging/VPS**: ejecución real con Docker, migración sobre PostgreSQL real, E2E de compra digital, validación visual/en navegador, Storage real con PDF 100 MB y pruebas de concurrencia/expiración sobre base real. Ver §8.

## 2. FIX-01/02 — Multimedia optimizada y metadatos

### Causa raíz
1. Las imágenes públicas optimizadas se servían desde `GET /api/uploads/:tenantId/:siteId/:fileName`. El adaptador UNYX devolvía la representación primaria (WebP) pero la ruta fijaba `Content-Type` según la extensión `.jpg` de la URL lógica. El navegador recibía bytes WebP etiquetados como `image/jpeg` (Firefox lo mostraba como JPEG/URL `.jpg`, 97.5 % menos peso).
2. `MediaAssetDto` solo contenía `sizeBytes`, `width`, `height`, `mimeType` del original; no exponía los metadatos de optimización que UNYX Storage sí devuelve.
3. `UnyxStorageProvider.get` solo hacía fallback a `original` cuando se solicitaba una representación distinta a `primary`; si `primary` devolvía 404 no se recuperaba el original.

### Solución
- Nuevo `apps/backend/src/storage/contentType.ts`: `detectContentType(buffer, fallbackName)` por firma real (JPEG, PNG, WebP/RIFF, GIF, PDF) y extensión solo como último recurso.
- `storage.routes.ts` obtiene el objeto con `fetchObjectWithRecord` (metadatos + bytes), fija:
  - `Content-Type` real de los bytes entregados;
  - `Content-Length` exacto;
  - `ETag` fuerte SHA-256 (soporta `If-None-Match` → 304);
  - `Cache-Control: public, max-age=86400, stale-while-revalidate=604800`;
  - `X-Content-Type-Options: nosniff`;
  - `X-Content-Representation`.
- La URL lógica `/api/uploads/.../archivo.jpg` se conserva; no se exponen URLs ni credenciales de R2. Los privados siguen sin ruta pública.
- `UnyxStorageProvider.get` intenta `[solicitada, primary, original]` en público y solo `original` en privado; conserva verificación de checksum privado.
- `UnyxStorageProvider.put` guarda metadatos completos: MIME original/entregado, tamaños original/entregado/físico, dimensiones originales/optimizadas, `original_retained`, `optimization_status/error`, `primary_representation`, `compression_percent`, `processing_time_ms`, `stored_sha256`, variantes.
- `MediaOptimizationDto` (`buildMediaOptimization`) expone:
  - original y entregado: bytes, dimensiones, MIME;
  - `reductionPercent` (ahorro de transferencia);
  - `physicalSizeBytes` / `physicalSavingsBytes` (espacio físico; puede ser negativo si el original se conserva, se muestra como “+X vs original”);
  - `provider`, `status` (`OPTIMIZED`, `ORIGINAL_ONLY`, `FALLBACK`, `PENDING`, `ERROR`, `NOT_AVAILABLE`), `originalRetained`, `fallbackReason`, `fallbackUsed`, `primaryRepresentation`.
- UI `MediaLibraryPage`: tarjeta compacta con Original/Entrega, ahorro de transferencia, espacio físico, proveedor, estado, original conservado y motivo de fallback. Archivos locales sin metadatos muestran valores originales coherentes (`NOT_AVAILABLE`).
- `listMedia`, `resolveMediaAssetMap`, `createMedia`, `updateMediaAlt`, `replaceMedia` incluyen la optimización en el DTO.

### Evidencia / pruebas
- `tests/mediaOptimization.test.ts`: WebP con URL `.jpg` → `image/webp`; PNG con transparencia → WebP; fallback con motivo; local sin metadatos; sin StorageObject; cálculo 4.58 MB → 118 KB (>97 %), espacio físico con original conservado.
- `tests/storageProviderDelivery.test.ts`: fallback `primary` 404 → `original`; captura de metadatos; `inspectRemote`.

## 3. FIX-03 — Slugs reutilizables

- `apps/frontend/src/modules/comun/utils/slug.ts`: `slugify` (NFD, quita diacríticos, `ñ→n`, minúsculas, `[^a-z0-9]+→-`, sin guiones extremos, longitud máxima) y `isValidSlug`.
- `apps/frontend/src/components/common/SlugField.tsx`: genera desde el nombre mientras se escribe (en creación), permite edición manual, deja de sobrescribir al editar manualmente, botón **Regenerar**, aviso de formato/obligatoriedad/conflicto con slugs del ámbito, y `autoFromName={false}` en edición para no alterar slugs existentes ni romper rutas.
- Aplicado en:
  - Clientes y sitio inicial (`ClientsPage`), sitios en gestión de cliente (`ClientManagementPage`).
  - Productos (`ProductEditorPage`) y categorías (`CategoriesPage`).
  - Páginas CMS (`PagesPage`).
- Backend mantiene validación `slugSchema` y unicidad por ámbito (tenant/site/producto/categoría/página) con mensajes de conflicto (`CATEGORY_CONFLICT`, `PRODUCT_CONFLICT`, `PAGE_CONFLICT`, mensajes de cliente/sitio). No se modifican slugs existentes en migración.

## 4. FIX-04 — Selector de categorías

**Diagnóstico:** el backend ya persistía `categoryIds` en `ProductCategoryAssignment` validando tenant/site; la UI anterior renderizaba checkboxes sin estado vacío claro, sin búsqueda, sin creación rápida y sin refresco de opciones. En un sitio sin categorías (caso real) el campo se veía vacío y no había forma de crear desde el producto.

**Solución:** `apps/frontend/src/modules/commerce/components/CategoryMultiSelect.tsx`:
- chips de seleccionadas con eliminación individual;
- búsqueda por nombre/slug;
- lista con estado de carga, estado vacío explicativo y estado sin resultados;
- **Creación rápida**: nombre → slug automático → `createCategory` → intento de `publishCategory` (si falla queda borrador explicado) → se agrega a opciones y se selecciona sin perder el resto del formulario;
- período de carga y discapacidad coherentes;
- persistencia al guardar borrador/publicar mediante el formulario del producto existente (`categoryIds` ya enviado por el backend) y recuperación al editar (`toInput` toma `p.categories`).
- Backend `validateProductRefs` rechaza categorías ajenas al tenant/site (`INVALID_CATEGORY_REFERENCE`), por lo que solo se asocian categorías del sitio autorizado. Aplica a productos digitales, físicos y mixtos porque el selector está en la pestaña General del editor.

**Pendiente:** probar en UI/E2E con base real la creación rápida y persistencia en borrador/publicado (no hay PostgreSQL local).

## 5. FIX-05 — Eliminación segura y consistencia Commerce↔Storage

### Causa raíz
- `media.service.deleteMedia` eliminaba primero `MediaAsset` y luego llamaba a `deleteObject`; el borrado remoto podía fallar (ej. API Key sin `files:delete`) dejando el archivo huérfano en UNYX/R2 y una operación ya “exitosa” en Commerce.
- `commerce.service.deleteDigitalAsset` eliminaba `DigitalAsset` y hacía `.catch(() => undefined)` del borrado remoto: mismo problema silencioso.
- `replaceMedia` actualizaba el asset y luego intentaba borrar el anterior; si el borrado fallaba, el `catch` intentaba borrar también el archivo nuevo (corrupción de referencia).
- No existía intención de eliminación recuperable ni auditoría de eliminaciones.

### Solución
Nuevo modelo Prisma `StorageDeletionJob` (migración `20270101230000_phase9b2_storage_consistency_upload_limits`) y `apps/backend/src/storage/storage.deletion.ts`:
1. Validaciones previas en servicio: permisos/scope (rutas con `requireAuth` + `cms:write`), pertenencia tenant/site (`getScopedAsset`/`findFirst` con tenantId+siteId), referencias activas (Multimedia: `buildMediaReferencesMap`; Digital: versión activa, producto publicado y `DownloadGrant` emitidos).
2. Se registra intención `StorageDeletionJob` (`PENDING`, provider, objectKey, remoteId, solicitante, metadata) y auditoría `STORAGE_DELETE_REQUESTED`.
3. Se solicita eliminación al proveedor (`deleteObject`). UNYX `DELETE` 404 se trata como idempotente exitoso; 401/403/429/5xx/timeout devuelven error con código y motivo real.
4. Si el remoto falla: job `FAILED` con `lastErrorCode/lastError` saneados, se conserva `StorageObject` y la referencia local, se audita `STORAGE_DELETE_FAILED` y se propaga el error al cliente; la UI muestra el motivo real y recarga la lista.
5. Si el remoto elimina: job `REMOTE_DELETED` y se limpia la entidad local (`deleteMany` con tenant/site/id/fileName); si la limpieza local falla, el job queda `REMOTE_DELETED` con `LOCAL_CLEANUP_FAILED` y error `STORAGE_DELETION_LOCAL_FAILED` para reconciliación.
6. Si todo completa: job `COMPLETED` + auditoría `STORAGE_DELETE_COMPLETED`.
7. Reemplazos de Multimedia: se guarda el nuevo archivo, se actualiza el `MediaAsset` y luego se elimina el anterior mediante job (`media_asset_replaced`); si la limpieza del anterior falla, el reemplazo se conserva, se devuelve `storageCleanupPending=true`/mensaje y la UI lo avisa, sin borrar el archivo nuevo.
8. Carga digital: si la persistencia local falla después de `putObject` exitoso, se crea job de limpieza (`digital_asset_version`) y se responde `UPLOAD_PERSISTENCE_FAILED`.

### Errores contemplados
- 401/403 → `UNYX_STORAGE_AUTH_ERROR` / `UNYX_STORAGE_FORBIDDEN` (incluye HTTP, código upstream y mensaje saneado; no amplía permisos de la API Key; si falta `files:delete` el archivo y la referencia se conservan).
- 404 → borrado remoto idempotente exitoso; `inspectRemote` reporta ausencia.
- 429 → `UNYX_STORAGE_RATE_LIMITED`; 5xx/timeout/conexión → `UNYX_STORAGE_UNAVAILABLE`; todos dejan job `FAILED` reintentable.
- Operaciones repetidas: `retryDeletionJob` sobre `COMPLETED` no llama a Storage; `REMOTE_DELETED` no repite DELETE y solo completa limpieza local; repetir DELETE tras éxito remoto es 404 idempotente.
- Referencias activas: bloqueo con 409 antes de crear el job.
- No se borran originales locales de migración ni se cambian permisos de API Keys.

## 6. FIX-11 — Reconciliación de huérfanos e inconsistencias

### Implementación
`apps/backend/src/storage/storage.reconciliation.ts` + endpoints:
- `GET /api/v1/admin/storage/reconciliation?visibility=all|public|private&entityType=all|media|digital|object|deletion|version&checkRemote=true|false` (permiso `cms:read`, scope tenant/site forzado por `resolveSiteScope`). **Dry-run de solo lectura**.
- `POST /api/v1/admin/storage/reconciliation/actions` (solo `SUPER_ADMIN`): `{ action: "retry_deletion", jobId }` con confirmación en UI y auditoría `STORAGE_RECONCILIATION_RETRY_DELETION`.

Categorías detectadas:
- `LOCAL_REFERENCE_MISSING` (referencia local sin objeto remoto ni local), `LOCAL_LEGACY_OBJECT` (archivo local legacy sin `StorageObject`), `REMOTE_OBJECT_MISSING` (StorageObject sin objeto remoto; `checkRemote` consulta metadatos/HEAD sin descargar), `REMOTE_CHECK_ERROR`, `ORPHAN_OBJECT_CANDIDATE` (StorageObject sin entidad local, **nunca se elimina automáticamente**), `PENDING_DELETION`, `FAILED_DELETION`, `REMOTE_DELETED_LOCAL_PENDING`, `INCOMPLETE_UPLOAD` (estado distinto de `ACTIVE`), `CHECKSUM_MISMATCH`, `VERSION_INCONSISTENT` (más de una o ninguna versión activa por producto).
- Filtros por visibilidad y tipo; orden por severidad; resumen por categoría; `deletionJobs` con estado/intentos/error/correlación; `history` de auditoría de eliminaciones/reintentos; `limitations`.
- Toda consulta se filtra por `tenantId + siteId`; no se consultan ni modifican otros proyectos/clientes.
- **Limitación del contrato actual:** UNYX Storage no expone un endpoint de listado paginado/completo de archivos; no se enumeran objetos remotos sin `StorageObject` local. Detectar ese caso requiere una API de listado en Storage (dependencia externa documentada); no se simula ni se usa una consulta parcial como si fuera total. Por el mismo motivo no se marcan huérfanos a partir de consultas parciales.
- La verificación remota se limita a 250 objetos por ejecución (se informa en `limitations`).
- UI en **Almacenamiento** (solo superadmin): filtros, botón **Ejecutar diagnóstico (dry-run)**, resumen, avisos, hallazgos con recomendación, reintento explícito de eliminaciones con confirmación, historial de jobs y auditoría reciente. La nueva sección de límites de carga por sitio está disponible para superadmin.

## 7. FIX-06 — Entrega digital: controles y textos reales

### Diagnóstico
- La UI mostraba “(futuro)” y “Solo administradores autorizados…” aunque pedidos, pagos, grants, tokens, versionado y portal del comprador ya existen.
- Los límites se editaban en `assetMeta` local, se enviaban al `DigitalAsset` pero el fulfillment lee `Product.attributes.digitalPolicy`; por tanto el cambio no afectaba a nuevas compras.
- El endpoint de subida usaba `meta.maxDownloads ? Number(...) : undefined`, perdiendo el valor `0`.

### Solución backend
- `resolveDigitalPolicy(attributes, assetPolicy)` exportado en `fulfillment.service.ts`:
  1. `Product.attributes.digitalPolicy` si existe (semántica: `maxDownloads`/`accessPeriodDays` `null` = ilimitado/sin vencimiento; `0` = sin descargas / acceso vence al emitirse; `N` = límite; `linkTtlMinutes` 5–1440);
  2. columnas `DigitalAsset.maxDownloads/accessPeriodDays` como compatibilidad cuando el producto no tiene política;
  3. `DEFAULT_TEST_DIGITAL_POLICY` (3 descargas / 30 días) si no hay configuración.
- `productInputSchema` valida `attributes.digitalPolicy` con `digitalPolicySchema` estricto (enteros no negativos, límites máximos); `uploadDigitalAsset` valida y conserva `0`/`null`; parseo de campos multipart corrige `0`.
- `processPaymentConfirmed` ya creaba grant único tras pago `PAID` confirmado (con transacción Serializable/reintentos de descarga); ahora usa `resolveDigitalPolicy` y congela `policySnapshot`. Se mantienen validaciones de pago/importe/entorno/incidencia/módulo.
- La descarga administrativa (`GET /admin/commerce/products/:id/assets/:assetId/download`) no crea ni consume `DownloadGrant`/`downloadsUsed`; se marca `X-Download-Kind: admin`. La descarga del comprador conserva verificación de token/expiración/límite/checksum/tenant-site y se registra en `DownloadLog`.
- `deleteDigitalAsset` bloquea versión activa (409), producto publicado (409) y versiones con grants emitidos (409) para preservar accesos adquiridos; históricos sin grants usan eliminación segura de FIX-05.
- Carga idempotente: si la versión activa ya tiene el mismo checksum no crea otra versión (reintentos/timeouts no duplican).

### Solución frontend
- Pestaña **Archivo digital**:
  - Textos reales: los archivos privados no tienen URL pública; tras pago confirmado (sandbox/producción según configuración) se emite permiso por comprador con límites validados en backend; la descarga administrativa no consume el límite.
  - Inputs reales de **Límite de descargas del comprador** y **Días de acceso desde la emisión** vinculados a `form.attributes.digitalPolicy` (se guardan con Guardar borrador/Publicar y se recargan al editar).
  - Ayuda explícita: vacío = ilimitado/sin vencimiento · 0 = sin descargas/acceso vence al emitirse · N = límite.
  - Límite dinámico de archivo mostrado según `/storage/limits`.
  - `UploadProgress` con cancelar/reintentar; al reintentar verifica si el backend ya registró el archivo antes de reenviar.
  - Lista de versiones con descarga admin y eliminación solo de versiones históricas (deshabilitada en producto publicado); error real si Storage rechaza.
  - `toInput` inicializa política efectiva por defecto en productos digitales sin política para que los controles muestren los valores vigentes (3/30) sin cambiar el comportamiento.

### Pruebas
- `digitalPolicyUpload.test.ts`: default 3/30, `null` ilimitado, `0` explícito, N, fallback a columnas de asset, validación Zod de producto/política.
- Flujo comercial E2E (crear cliente/sitio, categoría, producto, PDF, política 3/30, publicar, comprador, pedido, pago sandbox, grant, descarga, SHA-256, agotar límite, expiración, otro comprador, aislamiento) **pendiente**: requiere PostgreSQL real (no disponible local) y credenciales/entorno de pruebas; no se ejecutó sobre staging.

## 8. FIX-07/08/09/10 — Carga de archivos grandes, progreso, timeouts y errores

### Investigación del fallo de PDF de 8 MB (causa raíz)

Evidencia observada en staging: PDF ~8 MB fallaba con `NS_BINDING_ABORTED`, 0 B transferidos, sin error útil; Nginx registraba POST con body buffered a archivo temporal, respuesta HTTP 400 con 0 bytes y el backend no registraba el POST; PDF de 19 KB funcionaba.

Revisión integral realizada:
1. **Componente/cliente HTTP frontend:** `apps/frontend/src/config/api.ts` creaba axios con `timeout: 15000` global; `uploadDigitalAsset` y `uploadMedia` usaban ese cliente para `FormData`. En conexiones reales (subida móvil/VPS) 8 MB supera 15 s; axios aborta la petición en cliente. El navegador lo reporta como `NS_BINDING_ABORTED`/cancelación; el servidor puede registrar un POST truncado/400 y el handler de Express no llega a ejecutarse, explicando la ausencia de log de aplicación. **Causa raíz primaria.**
2. **Timeouts backend→UNYX Storage:** `UNYX_STORAGE_TIMEOUT_MS` por defecto 15 s se aplicaba también al `POST /api/v1/files` multipart (8–100 MB), por lo que incluso tras recibir el body, la subida a R2 podía agotar 15 s y devolver 503. **Causa secundaria.**
3. **Límites:** `MAX_UPLOAD_MB=15` único para todo y `memoryStorage` en Multer; un PDF de 100 MB no era posible y el parseo multipart mantenía todo en memoria.
4. **Nginx/Traefik:** `client_max_body_size 200M`, `proxy_read_timeout 300s`, `proxy_send_timeout 300s`, `proxy_connect_timeout 60s`; el buffering a disco es normal y 200M es suficiente para 100 MB + overhead multipart. **No era la causa raíz; no se modificó Nginx ni Traefik.** Traefik no impone límite de body adicional; no se cambió su configuración global.
5. **Middleware multipart/validación:** `validateDigitalFile` validaba tamaño/MIME/magic correctamente pero contra `MAX_UPLOAD_MB` y antes de la subida a Storage; no era la causa del 8 MB (estaba bajo 15 MB), pero impedía el objetivo de 100 MB.
6. **Ciclo de vida/cancelación:** faltaba AbortController, progreso real y reintento verificado; `onChange` no limpiaba el input (mismo archivo no redisparable) y el botón quedaba en “Cargando…”.
7. **Errores:** respuestas genéricas sin límite ni correlación; sin distinción timeout/cancelado/permisos.

### Solución
- **Frontend**
  - `utils/upload.ts`: `getUploadTimeoutMs(size)` separado del timeout normal (base 120 s + margen por tamaño, máximo 30 min; configurable `VITE_UPLOAD_TIMEOUT_MS`, mínimo 30 s si se define), `X-Request-Id`/`X-Correlation-Id`, `onUploadProgress` real, cancelación con `AbortController`, errores con correlación.
  - `cmsService`/`commerceService`: subidas usan `uploadFileWithProgress`; los `FormData` no fijan `Content-Type` manual (axios/browser añade boundary correctamente); se conserva compatibilidad de parámetros.
  - `UploadProgress`: estados preparando/subiendo/procesando/verificando/completado/cancelado/error, nombre, tamaño, porcentaje real, bytes, cancelar y reintentar. Integrado en Multimedia (subir/reemplazar) y Archivo digital.
  - Reintento: antes de reenviar consulta el listado y detecta si la operación anterior ya se registró (por nombre/tamaño/checksum/id), evitando duplicados; el archivo de selección se limpia para permitir reintentar el mismo archivo.
  - Límites dinámicos desde `GET /api/v1/admin/storage/limits`; validación previa en UI con mensaje del límite.
- **Backend**
  - `env.ts`: `MEDIA_MAX_UPLOAD_MB` (default `MAX_UPLOAD_MB` = 15), `DIGITAL_MAX_UPLOAD_MB` (default 100), `MAX_UPLOAD_MB` conservado por compatibilidad. Validación en `validate-env.sh` (1–100 MB, enteros).
  - Límites por sitio en `StorageConfiguration.mediaMaxUploadMb/digitalMaxUploadMb` (nullable = usar global; nunca puede superar el máximo global; validado en `saveStorageConfiguration`). Endpoint `/limits` y formulario en Almacenamiento.
  - Efectivos: multimedia = site/global media; PDF digital = site/global digital (objetivo 100 MB); otros formatos digitales = `min(MAX_UPLOAD_MB, digital)` (15 MB). Overhead multipart: Nginx 200M cubre 100 MB + boundary/headers con margen; Multer limita el archivo, no el body total.
  - `commerce.routes.ts`: digital usa `multer.diskStorage` en `getUploadTempRoot()` (temporal fuera del volumen persistente) con límite global `DIGITAL_MAX_UPLOAD_MB`; controller verifica límite efectivo antes de leer a memoria, lee el temporal, valida y elimina temporal en `finally`; errores multer incluyen mensaje de límite (`UPLOAD_ERROR`).
  - `media.routes.ts`: límite global `MEDIA_MAX_UPLOAD_MB`; `createMedia/replaceMedia` validan límite efectivo del sitio con mensaje `FILE_TOO_LARGE` que incluye el máximo.
  - `UnyxStorageProvider`: timeout de subida calculado por tamaño (`max(config.timeoutMs, 120 s + bytes/(20 KB/s))`, tope 30 min) en `POST /api/v1/files`, independiente del timeout de metadatos; timeout de descarga con mínimo 100 s. Por lo tanto `UNYX_STORAGE_TIMEOUT_MS=15000` existente sigue siendo válido para metadatos y no aborta PDFs grandes. No se requiere cambiar `.env.staging` existente ni añadir pasos manuales.
  - **Contrato real de Storage:** el contrato documentado de UNYX Storage no publica un límite máximo por archivo (solo cuota/estadísticas); no se modificó UNYX Storage ni su bucket. El límite efectivo de 100 MB PDF queda configurable y sujeto al rechazo real de Storage (413 se traduce a `UNYX_STORAGE_FILE_TOO_LARGE` con mensaje). Si el proveedor rechaza >X MB en pruebas reales, ajustar `DIGITAL_MAX_UPLOAD_MB` o límite por sitio; no requiere cambio de código. **Validación real de 100 MB pendiente en staging.**
  - Validación de archivos: límite exacto permitido (bytes > límite rechazado, `>` no `>=`), MIME/extensión coincidentes, magic bytes PDF/ZIP/Office/EPUB/TXT, vacío/corrupto rechazados. `GET`/`HEAD` no aplica aquí.
  - Errores y correlación: `errorHandler` incluye `requestId`/`correlationId` y headers `x-request-id`/`x-correlation-id`; mensajes de UNYX sanean API Key y URLs (`[redacted]`, `[url-redacted]`) y limitan longitud; logs Pino usan request id, no headers/secrets.
  - `apiError.ts` añade referencia `[Ref: ...]` y mensajes por código.
- **Docker/Compose:** `docker-compose.yml` añade `MEDIA_MAX_UPLOAD_MB`, `DIGITAL_MAX_UPLOAD_MB` a `x-app-env` (backend/worker), `VITE_UPLOAD_TIMEOUT_MS` como build arg; `.env.staging.example`, `.env.production.example`, `.env.development.example`, `.env.example`, `apps/backend/.env.example`, `apps/frontend/.env.example` actualizados; Dockerfile frontend declara el ARG. `envTemplates.test.ts` verifica todas las claves de `env.ts` presentes en Compose.

### Pruebas ejecutadas
- `digitalPolicyUpload.test.ts`: PDF exactamente en límite aceptado, +1 byte rechazado con mensaje del límite; límite separado no PDF; MIME inválido; corrupto; vacío.
- `upload.test.ts`: timeout separado y escalado por tamaño; cancelación; mapeo de mensajes/límite/permisos/cuota/integridad/correlación.
- **No ejecutadas**: matriz de PDF sintéticos 19 KB, 1 MB, 8 MB, 15 MB, 25 MB, 50 MB, 100 MB contra servidor real; transferencia lenta real; cancelación durante procesamiento remoto real; carga repetida concurrente real; fallo de persistencia posterior a Storage real. Requieren entorno con PostgreSQL/Storage/VPS o harness de red; quedan documentadas como pendientes en §8 y `VALIDACION_FASE9B_2.md`. Las pruebas unitarias cubren límites exactos y mapeo, no sustituyen las reales.

## 9. Cambios de esquema y compatibilidad

Migración Prisma versionada `20270101230000_phase9b2_storage_consistency_upload_limits`:
- `StorageConfiguration`: columnas nullable `mediaMaxUploadMb INTEGER`, `digitalMaxUploadMb INTEGER` (compatibles con sitios existentes: NULL = usar máximo global).
- Nueva tabla `StorageDeletionJob` con índices por tenant/site/estado, entidad y objeto. Sin pérdida de datos ni cambios destructivos.
- Aplicada automáticamente por `git pull && bash deploy.sh` (etapa 07, solo migraciones pendientes). No ejecutar `db push`, `migrate reset` ni seed.
- Compatibilidad con `.env.staging` existente: todas las variables nuevas tienen default; el archivo actual no necesita edición. Opcionalmente se pueden añadir `MEDIA_MAX_UPLOAD_MB=15`, `DIGITAL_MAX_UPLOAD_MB=100`, `VITE_UPLOAD_TIMEOUT_MS=900000` (documentadas en ejemplos). `deploy.sh` no requiere cambios de flujo.
- Frontend `MediaAssetDto` añade `optimization` obligatorio (los consumidores se actualizaron; tests de Hero actualizados). `MediaAssetDto` también admite `storageCleanupPending/Message` opcionales en reemplazo.
- Productos digitales existentes sin `attributes.digitalPolicy` conservan el comportamiento 3 descargas/30 días (ahora visible y persistible al guardar); no se alteraron datos existentes ni se reescribieron políticas.
- Archivos locales existentes sin `StorageObject` o sin metadatos de optimización siguen funcionando (`NOT_AVAILABLE`, valores originales).
- No se cambiaron `JWT_SECRET`, claves de cifrado, clientes, credenciales, dominios ni el sitio demo de Pao.

## 10. Archivos nuevos / modificados (resumen)

**Backend nuevos:** `src/storage/contentType.ts`, `src/storage/storage.deletion.ts`, `src/storage/storage.reconciliation.ts`, migración `20270101230000_phase9b2_storage_consistency_upload_limits`, tests `mediaOptimization.test.ts`, `digitalPolicyUpload.test.ts`, `storageDeletion.test.ts`, `storageReconciliation.test.ts`, `storageProviderDelivery.test.ts`.

**Backend modificados:** `config/env.ts`, `config/uploads.ts`, `middleware/errorHandler.ts`, `modules/cms/media.{controller,routes,service}.ts`, `modules/commerce/commerce.{controller,routes,schemas,service}.ts`, `modules/commerce/fulfillment.service.ts`, `modules/storage/storage.{controller,routes}.ts`, `storage/storage.{provider,routes,service}.ts`, `prisma/schema.prisma`, `tests/envTemplates.test.ts`.

**Frontend nuevos:** `components/common/SlugField.tsx`, `components/common/UploadProgress.tsx`, `modules/comun/utils/slug.ts`, `modules/commerce/components/CategoryMultiSelect.tsx`, `modules/comun/utils/slug.test.ts`, `utils/upload.ts`, `utils/upload.test.ts`.

**Frontend modificados:** `modules/clientes/pages/{ClientsPage,ClientManagementPage}.tsx`, `modules/cms/pages/{MediaLibraryPage,PagesPage}.tsx`, `modules/cms/services/cmsService.ts`, `modules/cms/utils/hero.test.ts`, `modules/commerce/pages/{CategoriesPage,ProductEditorPage}.tsx`, `modules/commerce/services/commerceService.ts`, `modules/configuracion/pages/StorageSettingsPage.tsx`, `modules/configuracion/services/storageService.ts`, `utils/apiError.ts`, `apps/frontend/Dockerfile`.

**Infra/config/docs:** `docker-compose.yml`, `.env*.example`, `apps/*/.env.example`, `infrastructure/scripts/validate-env.sh`, `packages/shared-types/src/index.ts`, documentación de esta fase, README, BACKLOG, maestro v0.19 y guías de despliegue/almacenamiento/digital.

## 11. Evidencias de pruebas (local, 2027-01-01)

- Backend unitarias/no-DB: `vitest run --exclude 'tests/*integration*'` → **123 aprobadas, 4 fallidas**; las 4 fallas son `bootstrapAdmin` (1), `health /ready` (1) y `observability` (2) por `Can't reach database server at localhost:5434`. Suite completa: **123 aprobadas / 153**, 30 fallas en 7 archivos, todas por PostgreSQL no disponible local (incluye `bookings.integration`, `phase81.integration`, `phase9b.provisioning.integration`, `storage.integration`).
- Pruebas nuevas Fase 9B.2: **28** casos (mediaOptimization 7, digitalPolicyUpload 7, storageDeletion 7, storageReconciliation 3, storageProviderDelivery 4). Suite dirigida con pruebas existentes de almacenamiento (`unyxStorage`, `storage`): **34/34**; `envTemplates` 4/4.
- Frontend: `vitest run` → **30/30** (8 archivos, incluye slug 3 y upload 3); `tsc --noEmit` OK; `eslint src` OK; `vite build` OK (1941 módulos; bundle incluye `SlugField`, `UploadProgress`, `CategoryMultiSelect`, `upload`).
- Backend: `tsc --noEmit` OK; `eslint src tests` OK; `tsc -p tsconfig.json` build OK; `prisma validate` OK; `prisma generate` OK.
- `deploy.sh`/scripts: sin cambios de flujo de despliegue; `validate-env.sh` ampliado con validación numérica de límites; `bash -n` OK y pruebas de despliegue **26/26** aprobadas tras el cambio.
- **Limitaciones:** sin daemon Docker local, sin PostgreSQL local (`localhost:5434`), sin Chromium/Playwright, sin servicio UNYX Storage/R2 real ni acceso autorizado al VPS. No se presentan pruebas simuladas como reales.

## 12. Riesgos y validaciones pendientes en staging

1. Aplicar migración real y verificar `StorageDeletionJob`/columnas en staging mediante `git pull && bash deploy.sh`; confirmar 4 contenedores healthy, health/readiness, worker heartbeat y HTTPS.
2. Ejecutar la matriz de PDFs (19 KB, 1 MB, 8 MB, 15 MB, 25 MB, 50 MB, 100 MB) con red real y confirmar que 8 MB ya no aborta y que el límite real de UNYX Storage coincide con el configurado (si Storage rechaza >X MB, ajustar `DIGITAL_MAX_UPLOAD_MB` o límite del sitio y documentar).
3. Ejecutar E2E de compra digital con base de prueba aislada (no staging real): 3 descargas/30 días, agotar límite, expiración, otro comprador, aislamiento tenant/site, SHA-256.
4. Verificar eliminación con API Key real sin `files:delete`: la referencia local debe permanecer, mostrarse el 403 real y quedar job `FAILED` reintentable; luego con scope corregido reintentar y confirmar `COMPLETED`. Probar reconciliación dry-run y ausencia de borrado automático de huérfanos.
5. Verificar en navegador: Content-Type/ETag/Cache-Control de una imagen JPEG optimizada a WebP con URL `.jpg`; metadatos original/optimizado en tarjetas; selector de categorías con creación rápida; slugs en todas las entidades; progreso/cancelación/reintento; textos y política digital al guardar/reeditar.
6. Confirmar que `deploy.sh --check`/`--status` funcionan con `.env.staging` actual sin intervención manual y que la migración se aplica sin seed/reset/db push.
7. Validar que no se tocaron Traefik global, DNS, R2 productivo, volúmenes, clientes, credenciales ni sitio demo de Pao (revisión de logs/auditoría post-despliegue).
