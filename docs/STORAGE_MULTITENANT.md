# Almacenamiento multitenant — Fase 9A.1

## 1. Modelo de configuración

Nuevas tablas (migración `20261230230000_phase9a1_storage_multitenant`):

- `StorageConfiguration` (1:1 por `Site`):
  - `provider`: proveedor de archivos públicos (`local`, `s3`, `unyx`).
  - `privateProvider`: proveedor de archivos privados opcional. Si es `null`: mismo proveedor público, salvo que el público sea `unyx`, en cuyo caso privados usan `local` por defecto (los tipos privados actuales no son todos compatibles con UNYX Storage).
  - `projectId`, `projectName`: asociación al proyecto de UNYX Storage (validada contra `project_id` que devuelve `/api/v1/storage/stats`).
  - `credentialsCiphertext`: credenciales cifradas AES-256-GCM usando `PAYMENT_ENCRYPTION_KEY` (helper existente `encryptSecretJson/decryptSecretJson`); nunca se devuelven al navegador.
  - `lastCheckedAt/lastCheckStatus/lastCheckMessage`, `updatedById`.
- `StorageObject`:
  - Referencia lógica por `tenantId + siteId + visibility + key` única.
  - `provider`, `remoteId` (id estable UNYX Storage), `originalName`, `mimeType`, `sizeBytes`, `checksum`, `sourceProvider`, `migrationBatchId`, `status`, `metadata`.
  - Conserva referencias y versiones; los archivos locales originales no se borran al migrar.

Si un sitio no tiene `StorageConfiguration`, se usan los valores globales de entorno (`STORAGE_PROVIDER`, S3/env o UNYX URL/API Key) para compatibilidad con el despliegue existente.

## 2. Resolución y aislamiento

`apps/backend/src/storage/storage.service.ts`:

- `resolveProviderFor(scope, visibility)` obtiene la configuración del sitio (validando `tenantId`) y crea el proveedor correspondiente:
  - Local: raíces persistentes `UPLOAD_DIR`/`PRIVATE_UPLOAD_DIR`.
  - S3-compatible: credenciales del sitio cifradas o fallback entorno; prefijo por visibilidad.
  - UNYX Storage: `UNYX_STORAGE_API_URL` global + API Key del sitio descifrada + `projectId` del sitio.
- `putObject/getObject/deleteObject` operan siempre con `tenantId + siteId` y clave normalizada; `StorageObject` se consulta por la clave compuesta del sitio.
- UNYX Storage deriva el proyecto de la API Key (no se envía `projectId` al API); `projectId` configurado se usa para validar pertenencia. Dos sitios con API Keys/proyectos distintos quedan aislados en R2 y en `StorageObject`.
- No se acepta `remoteId` desde el cliente/navegador; se obtiene de `StorageObject` del sitio.
- Claves normalizadas rechazan `..`, segmentos vacíos y backslash; las rutas públicas usan `/api/uploads/:tenantId/:siteId/:fileName` y storage resuelve el proveedor del sitio.
- Los archivos privados no tienen ruta pública; solo se sirven mediante `DownloadGrant`/`DownloadToken`/límites/expiración/auditoría de Commerce.

## 3. Credenciales y permisos

- **Superadmin:** único rol que puede `PUT /api/v1/admin/storage/config`, `GET /migration/plan`, `POST /migration/run`, `POST /migration/rollback`.
- **Administrador de cliente:** `GET /overview` y `POST /test-connection` dentro de su sitio; ve proveedor activo, estado, proyecto, espacio/estadísticas si la API lo provee, cantidad de archivos, última comprobación e incidencias; **no** ve credenciales ni formulario de configuración/migración.
- **API Keys UNYX:** scopes mínimos recomendados: `files:upload`, `files:read`, `files:list`, `storage:stats`; añadir `files:delete` solo si se requiere borrado remoto; `files:signed-url`/`files:metadata` no necesarios para el flujo actual. El adaptador no solicita signed URLs ni expone URLs de R2.
- Credenciales cifradas en `StorageConfiguration.credentialsCiphertext`; auditoría `STORAGE_CONFIG_UPDATED` sin secretos. La UI muestra solo “Credenciales configuradas / origen” y permite reemplazar la API Key dejando el campo vacío para conservar la actual.
- Logs redactan `Authorization`, cookies y claves; el adaptador no registra `X-API-Key` ni respuestas con secretos.

## 4. Panel administrativo

- Ruta: **Gestión → Almacenamiento** (`/configuracion/almacenamiento`) y acceso desde Configuración.
- Componentes visuales existentes (`PageHeader`, `Card`, `ActionButton`, `InfoBadge`, `ConfirmDialog`, `SkeletonLoader`, `EmptyState`), soporte claro/oscuro y responsive.
- Muestra: proveedor público/privado, estado de conexión, proyecto asociado, credenciales configuradas (sin valor), última comprobación, inventario local y de objetos, estadísticas UNYX Storage (archivos, espacio usado, ahorro, cuota/disponible), lotes de migración y botón **Probar conexión**.
- Superadmin: formulario de configuración y sección de migración (dry-run, ejecutar, rollback por lote).
- Capturas: `docs/evidence/phase9a1/superadmin-almacenamiento.png` y `cliente-almacenamiento.png`.

## 5. API administrativa

Base `/api/v1/admin/storage` (JWT administrativo):

| Método | Ruta | Permiso | Descripción |
|---|---|---|---|
| GET | `/overview?siteId&tenantId` | cms:read (scope sitio) | Estado, proveedores, salud, estadísticas, inventario, lotes |
| POST | `/test-connection` | cms:read | Prueba conexión pública y privada; actualiza última comprobación; sin secretos |
| PUT | `/config` | SUPER_ADMIN | Guarda proveedor/proyecto/credenciales cifradas |
| GET | `/migration/plan?visibility=all|public|private` | SUPER_ADMIN | Inventario/dry-run sin cambios |
| POST | `/migration/run` | SUPER_ADMIN | Migra pendientes local→UNYX con reintentos/checksums |
| POST | `/migration/rollback` | SUPER_ADMIN | Retira referencias migradas del lote; originales intactos |
| GET | `/limits` | cms:read (scope sitio) | Límites efectivos de carga (multimedia/PDF digital/otros) |
| GET | `/reconciliation` | cms:read (scope sitio) | Diagnóstico dry-run Commerce↔Storage con filtros e historial |
| POST | `/reconciliation/actions` | SUPER_ADMIN | Acciones explícitas y auditadas (`retry_deletion`) |

## 6. Límites conocidos

- El modelo permite un proveedor público y uno privado por sitio; no cambia proveedor por carpeta o tipo de media.
- Si se cambia de proveedor y existen objetos en el proveedor anterior sin rollback/migración, los objetos con `StorageObject` se leen usando el proveedor registrado (requiere credenciales del sitio aún disponibles para ese proveedor); se recomienda migrar/rollback antes de retirar credenciales.
- UNYX Storage privado solo admite PDF en el contrato actual; ZIP/Office/EPUB/TXT requieren local/S3.
- La migración no elimina objetos remotos al hacer rollback ni archivos locales originales; la limpieza remota requiere procedimiento autorizado independiente.
- UNYX Storage no expone endpoint de listado completo/paginado en el contrato actual: la reconciliación no puede enumerar objetos remotos sin `StorageObject` local; se documenta como dependencia externa.

## 7. Fase 9B.2 — entrega, límites, eliminación segura y reconciliación

### 7.1 Entrega pública y Content-Type
- `GET /api/uploads/:tenantId/:siteId/:fileName` conserva la URL lógica original, pero obtiene bytes + `StorageObject`; detecta el MIME real por firma binaria (`WebP`, `JPEG`, `PNG`, `GIF`, `PDF`) y responde `Content-Type` acorde a los bytes, `Content-Length`, `ETag` fuerte (304 con `If-None-Match`), `Cache-Control` público y `X-Content-Type-Options: nosniff`.
- La representación primaria (optimizada, p.ej. WebP) se usa por defecto en público; `UnyxStorageProvider.get` hace fallback `primary → original` si la representación primaria no existe (404). Privados usan solo `original` y checksum.
- No se exponen API Keys, URLs firmadas ni URLs de R2. El bucket R2 no se hace público.

### 7.2 Metadatos de optimización
- `MediaAssetDto.optimization` incluye original/entregado (bytes, dimensiones, MIME), % reducción (transferencia), tamaño físico y ahorro/sobrecosto físico, proveedor, estado (`OPTIMIZED/ORIGINAL_ONLY/FALLBACK/PENDING/ERROR/NOT_AVAILABLE`), `originalRetained`, `fallbackReason`, `fallbackUsed` y `primaryRepresentation`.
- Almacenamiento local y archivos antiguos sin metadatos siguen funcionando con valores originales coherentes.

### 7.3 Límites configurables
- Variables globales: `MAX_UPLOAD_MB` (compatibilidad, default 15), `MEDIA_MAX_UPLOAD_MB` (default `MAX_UPLOAD_MB`), `DIGITAL_MAX_UPLOAD_MB` (default 100, objetivo PDF).
- Por sitio en `StorageConfiguration.mediaMaxUploadMb` / `digitalMaxUploadMb` (nullable = global; máximo global como tope). Efectivos expuestos en `GET /api/v1/admin/storage/limits` y en `overview.uploadLimits`.
- PDF digital usa `digitalPdfMaxUploadMb`; otros formatos digitales usan `min(MAX_UPLOAD_MB, digital)`. Multimedia usa `mediaMaxUploadMb`. El límite real de UNYX Storage prevalece: un 413 se traduce a `UNYX_STORAGE_FILE_TOO_LARGE`. No se modificó UNYX Storage.

### 7.4 Eliminación segura (FIX-05)
Nuevo modelo `StorageDeletionJob` (`PENDING → REMOTE_DELETED → COMPLETED`, `FAILED`) y flujo `storage.deletion.ts`:
1. Validación de permisos/scope, referencias y dependencias (Multimedia: secciones/identidad; Digital: versión activa, producto publicado, grants emitidos).
2. Registro de intención + auditoría `STORAGE_DELETE_REQUESTED`.
3. Borrado remoto (`deleteObject`); 404 remoto es idempotente; 401/403/429/5xx/timeout devuelven error real saneado y dejan job `FAILED` **sin eliminar la referencia local**.
4. Limpieza local solo tras confirmar remoto; si falla, job queda `REMOTE_DELETED` recuperable.
5. `COMPLETED` + auditoría `STORAGE_DELETE_COMPLETED`.
- Reemplazos de multimedia no revierten el archivo nuevo si falla la limpieza del anterior; devuelven `storageCleanupPending`.
- No se amplían permisos de API Keys; si falta `files:delete` se muestra el error y no se pierde información.

### 7.5 Reconciliación (FIX-11)
- `GET /api/v1/admin/storage/reconciliation` (`cms:read`, scope sitio): dry-run de solo lectura con filtros `visibility` y `entityType` y verificación remota por objeto (`checkRemote`), sin listado remoto.
- Detecta: referencias locales sin objeto/archivo, legacy local, objeto remoto ausente/error de verificación, candidatos a huérfano (nunca se borran), eliminaciones `PENDING/FAILED/REMOTE_DELETED`, cargas incompletas, checksum divergente y versiones digitales inconsistentes.
- `POST /api/v1/admin/storage/reconciliation/actions` (solo `SUPER_ADMIN`): `{ action: "retry_deletion", jobId }` explícito, con confirmación en UI y auditoría `STORAGE_RECONCILIATION_RETRY_DELETION`. Idempotente: `COMPLETED` no llama a Storage; `REMOTE_DELETED` no repite DELETE remoto.
- UI en Almacenamiento (superadmin): filtros, diagnóstico, resumen, hallazgos/recomendaciones, reintento confirmado, historial de jobs y auditoría reciente. Todo acotado a `tenantId + siteId`; no interviene otros clientes/sitios.
- Limitaciones explícitas en el reporte: no hay listado remoto total en el contrato actual; verificación remota limitada a 250 objetos por ejecución; no elimina huérfanos automáticamente.

## 8. Fase 9B.4 — descarga privada en streaming y seguridad

- `StorageProvider.getStream` implementado en local, S3 y UNYX Storage; `storage.service.openObjectStream` resuelve el `StorageObject` privado del tenant/site y su proveedor/configuración cifrada, con fallback local legacy; `streamObjectToTempFile` escribe en temporal `0700/0600` y calcula SHA-256 en streaming O(1) de memoria, verificando integridad antes de entregar y limpiando siempre.
- El controlador administrativo entrega por streaming desde el temporal con `Content-Disposition` RFC 5987, `Content-Type` por firma binaria, `Cache-Control: private, no-store` y `Referrer-Policy: no-referrer`; errores de Storage (401/403/404/429/5xx/timeout) se propagan saneados antes de fijar headers. No se exponen API Keys, rutas locales ni URLs firmadas.
- La API Key/credenciales utilizadas son siempre las del sitio propietario del asset (`getStorageConfiguration(scope)`/`StorageObject` del tenant/site); no se amplían permisos. La descarga admin no modifica `DownloadGrant`/`DownloadLog`.
