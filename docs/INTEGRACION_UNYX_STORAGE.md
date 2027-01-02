# Integración con UNYX Storage — Fase 9A.1

**Fecha:** 2026-12-30  
**Referencia:** repositorio local `C:\Users\jhonston.benjumea\Documents\Jhonston\Unyx\unyx-storage` (rama `s08`, commit `368e058`), documentación `docs/API.md`, `docs/ALTOSA_INTEGRATION.md`, `docs/SECURITY.md`. No se modificó el repositorio UNYX Storage ni Cloudflare R2.

## 1. Contrato real revisado (sin suposiciones)

UNYX Storage es un microservicio Fastify + PostgreSQL + Cloudflare R2 privado con API REST multiproyecto. Contrato confirmado en código y documentación S08:

| Operación | Endpoint / contrato | Autenticación |
|---|---|---|
| Subir archivo | `POST /api/v1/files` multipart: `file`, `category`, `external_module`, `external_entity_type`, `external_entity_id`, `metadata` (JSON ≤16 KB), header `Idempotency-Key` | `X-API-Key` (scopes `files:upload`); el proyecto se deriva de la clave |
| Listar / consultar | `GET /api/v1/files`, `GET /api/v1/files/:id` | `X-API-Key` (`files:list`/`files:read`) |
| Descargar | `GET /api/v1/files/:id/download?representation=primary|original|optimized|thumbnail` (streaming) | `X-API-Key` (`files:read`) |
| Miniatura / URL firmada | `GET /:id/thumbnail`, `POST /:id/signed-url` (30–604800 s) | `files:read` / `files:signed-url` |
| Metadatos / eliminar | `PATCH /:id/metadata`, `DELETE /:id` | `files:metadata` / `files:delete` |
| Estadísticas | `GET /api/v1/storage/stats` (BigInt como string; incluye `project_id`, cuota, ahorro, por categoría) | `X-API-Key` (`storage:stats`) |
| Salud | `GET /health`, `GET /ready` | Público |

Hechos relevantes del contrato:

- El proyecto se deriva de la API Key; **no debe enviarse `project_id`** en formularios/query/JSON; `X-Project-Id` solo aplica a JWT administrativo.
- Archivos almacenados con `visibility: PRIVATE` por defecto; bucket R2 privado; no hay acceso público ni PUT directo.
- Tipos aceptados por el servicio: **JPEG, PNG, WebP y PDF**. ZIP/Office/EPUB/TXT **no están soportados**.
- Categorías determinan optimización: `product_image` (WebP 1920, **descarta original**), `catalog` (imagen WebP conservador con `KEEP_ORIGINAL`; PDF original), `general_document` (original `ORIGINAL_ONLY`, sin transformación).
- Respuesta de carga incluye `id` estable, `original_sha256`, `stored_sha256`, tamaños, `original_retained`, `retention_policy`, `primary_representation`, `optimization_status`, `variants[]`, `visibility`, `status=READY`.
- Idempotencia por `Idempotency-Key` (misma clave + mismos bytes → replay mismo `id`; contenido distinto → `409 IDEMPOTENCY_CONFLICT`).
- Aislamiento: otro proyecto → `404 FILE_NOT_FOUND` con API Key; API Key inválida/revocada → `401`; permisos/roles estrictos.
- Errores estructurados `{ success:false, error:{ code, message, request_id } }`.
- No existe endpoint de actualización de contenido/versionado inmutable explícito: cada carga crea un `StoredFile` con id distinto; `PATCH` solo cambia metadatos; `DELETE` elimina principal y variantes.

## 2. Adaptador implementado (`UnyxStorageProvider`)

Ubicación: `apps/backend/src/storage/storage.provider.ts`. Implementa `StorageProvider` sin SDK externo (fetch/FormData/Blob nativos):

- `put(visibility, key, data, options)`:
  - Envía `POST /api/v1/files` multipart con `X-API-Key`, `Idempotency-Key` determinista `uc-<sha256(visibility:key:checksum)>`, `external_module=unyx-commerce`, `external_entity_type`, `external_entity_id`, `metadata` con `logical_key`/`visibility` y metadatos de negocio.
  - Categoría por defecto: imágenes públicas → **`catalog`** (KEEP_ORIGINAL; no se descarta ni modifica el original de Pao; se obtiene optimización WebP sin recorte); PDF/documentos → **`general_document`** (ORIGINAL_ONLY). Se evita `product_image` por su política `OPTIMIZED_ONLY`.
  - Verifica `status=READY` y que `original_sha256` coincida con el SHA-256 local enviado; si no, error de integridad.
  - Devuelve `remoteId` (id UNYX Storage), checksum original, tamaño, mime y metadatos de variantes/optimización.
- `get(visibility, key, options)`:
  - Requiere `remoteId` guardado en `StorageObject`.
  - Descarga `GET /api/v1/files/:id/download?representation=original` para privados (PDF byte-idéntico) o `primary` para públicos; si `original` no existe hace fallback explícito a `primary` solo si el upstream responde `REPRESENTATION_NOT_FOUND`.
  - Verifica checksum opcionalmente (`expectedSha256`) para privados.
- `delete`: `DELETE /api/v1/files/:id`; 404 idempotente.
- `stats`: normaliza `GET /api/v1/storage/stats`; valida que `project_id` coincida con el proyecto configurado (si no → `409 UNYX_STORAGE_PROJECT_MISMATCH`).
- `healthCheck`: requiere URL + API Key; verifica conexión/credenciales/proyecto vía stats; devuelve detalle seguro (sin secretos).
- `describe`: expone solo host base, proyecto configurado/API Key configurada (booleanos), categoría pública y soporte privado; nunca la clave.
- Mapeo de errores: 401/403 → `UNYX_STORAGE_AUTH_ERROR`; 404 → `FILE_NOT_FOUND`; 409 → conflicto/`UNYX_STORAGE_PROJECT_MISMATCH`; 413/415/400/422 → errores específicos; 429/5xx/timeout/red → `UNYX_STORAGE_UNAVAILABLE` (reintentable).
- UI/adaptador nunca registra la API Key; el header no se incluye en logs (Pino redacta Authorization; los logs del adaptador no imprimen headers).

## 3. Compatibilidad de archivos públicos

- Multimedia CMS (`media.service.ts`) usa `putObject(scope,"public",...)` con categoría `catalog` para imágenes; conserva `fileName`, URL `/api/uploads/:tenant/:site/:file`, encuadre/punto focal/zoom responsive del CMS (no se altera el modelo de bloques ni el diseño de Pao).
- El endpoint público sirve mediante `getObject` desde el proveedor configurado; si aún no se migró un archivo existente, hace fallback de lectura al almacenamiento local (compatibilidad con archivos actuales de Pao sin tocarlos).
- Formatos de imagen del CMS: los permitidos por UNYX Storage JPEG/PNG/WebP; otros formatos existentes no se re-suben ni convierten automáticamente.
- Imágenes nuevas se optimizan en UNYX Storage (`catalog`: WebP conservador, `KEEP_ORIGINAL`). Las fotografías originales existentes de Pao permanecen en local y **no** se modificaron.

## 4. Compatibilidad de archivos digitales privados

Requisitos evaluados contra el contrato real:

| Requisito | Estado con UNYX Storage | Decisión en UNYX Commerce |
|---|---|---|
| No accesible públicamente | Cumple: `visibility=PRIVATE`, bucket R2 privado | Soportado |
| Autorización de descarga | Cumple: API Key backend; Commerce entrega solo tras validar `DownloadGrant`/`DownloadToken` | Commerce sigue controlando grants/tokens; no expone URLs firmadas ni API Key al navegador |
| Integridad por checksum | Cumple: `original_sha256`/`stored_sha256` y `variants[].sha256`; se verifica al subir y descargar | Verificado en adaptador y en `readDigitalAsset` |
| Versionamiento inmutable o equivalente | Parcial: cada carga crea un `StoredFile` con id distinto; no hay endpoint de sobrescritura; Commerce conserva `DigitalAsset.version` y sube una nueva clave por versión; nunca reutiliza ni sobrescribe ids | Soportado por versión separada; se documenta que no existe versionado nativo con historial de reemplazo |
| Conservación de versiones adquiridas | Cumple si no se borra el `StoredFile`; Commerce no elimina versiones históricas de productos publicados y conserva grants por assetId/version | Soportado con reglas existentes |
| Aislamiento por cliente/sitio | Cumple por proyecto UNYX y API Key propia por sitio; además `StorageObject` está aislado por tenant/site y no se acepta remoteId de otro sitio | Soportado y probado |
| Tipos de archivo | **Solo PDF** entre los tipos privados actuales de Commerce (ZIP/Office/EPUB/TXT no soportados por UNYX Storage) | Se permite UNYX Storage privado solo para PDF; los demás tipos deben usar proveedor local/S3. El valor por defecto al activar UNYX público es `privateProvider=local` |
| Control de Commerce | Pedidos, pagos, `DownloadGrant`, `DownloadToken`, límites, expiración, revocación y auditoría permanecen en UNYX Commerce | Sin cambios |

**Conclusión:** UNYX Storage es compatible con PDF privados si se configura `privateProvider=unyx`; para tipos no soportados se mantiene el proveedor local existente. El adaptador y la configuración permiten `privateProvider=local` independiente del proveedor público.

## 5. Configuración y variables

Globales backend (sin secretos):

- `UNYX_STORAGE_API_URL` (servicio desplegado en el VPS: `https://storage-api.unyxsolutions.com`, verificar `health`/`ready`/`info`; HTTPS obligatorio en producción)
- `UNYX_STORAGE_TIMEOUT_MS` (default 15000)
- `UNYX_STORAGE_API_KEY` (fallback opcional de entorno; la configuración recomendada es API Key cifrada por sitio en `StorageConfiguration`)
- `STORAGE_PROVIDER=unyx` como proveedor global por defecto si no existe configuración por sitio (requiere URL; privados globales caen a local por defecto)

Por sitio, desde **Configuración → Almacenamiento** (solo superadmin): proveedor público, proveedor privado, `projectId`, `projectName` y credenciales cifradas. La API Key debe pertenecer al proyecto configurado; la prueba de conexión valida `project_id` contra `/api/v1/storage/stats` y falla explícitamente si no coincide.

## 6. Pruebas ejecutadas y limitaciones

- **Pruebas del adaptador** (`tests/unyxStorage.test.ts`) contra servidor HTTP mock contractual: multipart, `X-API-Key`, `Idempotency-Key`, `catalog`/`general_document`, replay idempotente, descarga, stats, delete, error de autenticación, proyecto incorrecto, upstream 503 y host caído. El mock implementa el contrato S08 leído del repo local; **no es el servicio UNYX Storage real ni Cloudflare R2**.
- **Pruebas de integración** (`tests/storage.integration.test.ts`): configuración cifrada por sitio, prueba de conexión, aislamiento entre dos proyectos/tenants, PDF privado, rechazo ZIP privado, migración dry-run/run/rollback, checksums, duplicados, reintentos, permisos HTTP superadmin/cliente.
- **Pendiente real:** no hay instancia local de UNYX Storage en ejecución ni credenciales de un proyecto de pruebas autorizado; no se probó contra el servicio desplegado ni contra Cloudflare R2. No se usó ni tocó el bucket productivo. Se requiere URL del ambiente de pruebas y API Key de un proyecto de pruebas autorizado para validar de extremo a extremo.
- **Docker:** sigue bloqueado en esta máquina (ver `VALIDACION_DOCKER_FASE9A_1.md`); no se sustituyó la validación Docker por pruebas locales.

## 7. Conexión con UNYX Storage desplegado en el VPS (Fase 9A.2 / preparación de despliegue)

- **Reutilizar el servicio existente** `unyx-storage` ya desplegado (API esperada `https://storage-api.unyxsolutions.com`). **No crear una segunda instancia de UNYX Storage, otro Traefik ni otro bucket R2 innecesario.**
- Verificación de solo lectura antes de integrar:
  ```bash
  curl -fsS https://storage-api.unyxsolutions.com/health
  curl -fsS https://storage-api.unyxsolutions.com/ready
  curl -fsS https://storage-api.unyxsolutions.com/api/v1/info
  ```
- **Confirmar con el administrador del VPS si el servicio desplegado usa el bucket productivo** (`unyx-storage-prod`). Si es así, **solicitar aprobación explícita antes de cualquier escritura**, incluso en un proyecto de pruebas. No tocar R2 productivo ni proyectos de otros clientes.
- Crear/reutilizar un **proyecto exclusivo de pruebas para UNYX Commerce** (solo con autorización) y una **API Key con scopes mínimos**: `files:upload`, `files:read`, `files:list`, `storage:stats`; añadir `files:delete` solo si se autoriza limpieza de archivos de prueba. La API Key se muestra una sola vez en UNYX Storage; no imprimirla ni guardarla en Git/logs.
- En UNYX Commerce (staging/dev), iniciar sesión como SUPER_ADMIN y configurar **Configuración → Almacenamiento**:
  - Proveedor público: `UNYX Storage (Cloudflare R2)`; proveedor privado: `Local persistente` inicialmente (o `UNYX Storage` solo si se decide PDF privado y el proyecto de pruebas lo permite).
  - `projectId` (UUID del proyecto UNYX Storage) y nombre; API Key en el campo seguro (se cifra en `StorageConfiguration` con `PAYMENT_ENCRYPTION_KEY`).
  - Pulsar **Probar conexión** y verificar `project_id`, estadísticas, cuota y archivos.
- Variables backend ya preparadas: `STORAGE_PROVIDER=unyx`, `UNYX_STORAGE_API_URL=https://storage-api.unyxsolutions.com`, `UNYX_STORAGE_TIMEOUT_MS=15000`; no colocar API Keys en el frontend.
- Validación de integración real (pendiente de autorización/proyecto de pruebas):
  1. Subir una imagen ficticia (categoría `catalog`, original conservado) y verificar optimización/estadísticas.
  2. Descargar imagen desde Commerce y verificar integridad visual/checksum original reportado.
  3. Subir PDF privado (`general_document`, PRIVATE) y descargarlo **solo** mediante DownloadGrant/DownloadToken de Commerce; verificar SHA-256.
  4. Confirmar aislamiento: un sitio con otra API Key/proyecto no accede al archivo.
  5. Simular fallo temporal y verificar errores claros sin pérdida de archivos.
  6. Migración local→UNYX solo con archivos ficticios: dry-run, run, rollback; conservar originales locales.
- **No se ejecutaron escrituras en UNYX Storage real ni se creó proyecto/API Key en esta fase**; la máquina actual no tiene Docker ni acceso SSH autorizado al VPS y no se proporcionó credencial de proyecto de pruebas. Ver `docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md` y `docs/VALIDACION_DOCKER_REAL.md`.

## Actualización Fase 9B.2 (2027-01-01)

- **Representación y Content-Type:** Commerce entrega por defecto la representación primaria optimizada en público y calcula el `Content-Type` por firma binaria real (no por la extensión `.jpg` de la URL lógica). Si `primary` no existe (404), `UnyxStorageProvider.get` hace fallback a `original`; los privados usan solo `original` con verificación de checksum.
- **Metadatos:** se conservan y exponen `original_mime_type`, `mime_type`, tamaños original/entregado/físico, dimensiones original/optimizadas, `original_retained`, `optimization_status/error`, `primary_representation`, `compression_percent` y variantes para la UI de Multimedia.
- **Timeouts:** el timeout de metadatos (`UNYX_STORAGE_TIMEOUT_MS`, default 15 s) se mantiene; las subidas (`POST /api/v1/files`) usan un timeout calculado por tamaño (mínimo 120 s, hasta 30 min) independiente, y las descargas tienen mínimo 100 s. No se requiere cambiar `.env.staging` existente.
- **Límite de archivos:** el contrato actual no publica un máximo por archivo; Commerce configura multimedia 15 MB y PDF digital hasta 100 MB por sitio/global (`MEDIA_MAX_UPLOAD_MB`, `DIGITAL_MAX_UPLOAD_MB`). El rechazo real de Storage (413) prevalece y se informa como `UNYX_STORAGE_FILE_TOO_LARGE`. Validar el límite efectivo de 100 MB en staging antes de asumirlo.
- **Errores:** 401/403 → `UNYX_STORAGE_AUTH_ERROR`/`UNYX_STORAGE_FORBIDDEN` con HTTP/código/motivo saneado (sin API Key ni URLs); 404 en DELETE es idempotente; 429 → `UNYX_STORAGE_RATE_LIMITED`; 5xx/timeout/conexión → `UNYX_STORAGE_UNAVAILABLE`. Los mensajes remotos se sanean (`[redacted]`, `[url-redacted]`).
- **Eliminación y reconciliación:** Commerce registra `StorageDeletionJob` antes de eliminar; si Storage rechaza (p. ej. falta scope `files:delete`), la referencia local se conserva y el job queda `FAILED` reintentable; si el objeto remoto se eliminó y falla la limpieza local, queda `REMOTE_DELETED`. La reconciliación es dry-run por defecto y no elimina huérfanos automáticamente. El contrato no expone listado remoto completo: no se enumeran objetos remotos sin `StorageObject` local (dependencia futura de Storage).
- **Checksum privado:** `GET` privado mantiene verificación de `original_sha256`/checksum local y falla con `UNYX_STORAGE_INTEGRITY_ERROR`/`ASSET_CORRUPTED` si no coincide.

## Actualización Fase 9B.4 — streaming privado y logs

- `UnyxStorageProvider.getStream` descarga representación `original` privada mediante la API Key del sitio, con timeout largo de stream (mínimo 30 min) y `Readable.fromWeb`; errores 401/403/404/429/5xx se mapean y sanean sin exponer API Key ni URLs firmadas. La verificación SHA-256 se realiza en streaming en Commerce antes de entregar el archivo.
- `inspectRemote`/`get`/`delete` mantienen su comportamiento; no se modificó UNYX Storage ni el bucket R2.
- Logs backend redactan tokens/credenciales y Nginx `unyx_safe` evita registrar Authorization/Referer/query sensible; las URLs de descarga admin no llevan JWT.
