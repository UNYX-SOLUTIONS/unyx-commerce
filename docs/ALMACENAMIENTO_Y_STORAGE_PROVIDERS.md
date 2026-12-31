# Almacenamiento y Storage Providers — Fase 9A

> **Nota Fase 9A.2 (2026-12-31):** el proveedor local se sirve por `/api/uploads/:tenantId/:siteId/:fileName` usando `getObject`/`normalizeStorageKey`; `UPLOAD_DIR`/`PRIVATE_UPLOAD_DIR` deben coincidir con los volúmenes `/data/uploads` y `/data/private` en Docker. La validación Docker/VPS del almacenamiento sigue pendiente (ver `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`).

## 1. Situación auditada

Antes de Fase 9A:

- Archivos públicos (imágenes/galería/medios CMS) se escribían directamente en `uploads/` y se servían con `express.static`.
- Archivos digitales privados se escribían en `commerce-private/{tenantId}/{siteId}/{productId}/` y se leían directamente con `fs` en fulfillment/commerce.
- Grants, tokens con hash, versiones de activos, límites de descargas, chevron de integridad y auditoría (`DownloadLog`) ya existían y se conservaron.

## 2. Abstracción implementada

Módulo: `apps/backend/src/storage/storage.provider.ts` + `storage.routes.ts`.

Interfaz `StorageProvider`:

- `put(visibility, key, data, { contentType? })`
- `get(visibility, key): Buffer`
- `delete(visibility, key)`
- `healthCheck()`
- `describe()` (sin secretos)

Claves normalizadas sin traversal (`normalizeStorageKey` rechaza `..`, segmentos vacíos, backslash).

### Separación de visibilidades

| Visibilidad | Contenido | Clave lógica | Servicio HTTP | Acceso |
|---|---|---|---|---|
| `public` | Imágenes, hero, fotografías, logos, galerías, recursos editoriales | `{tenantId}/{siteId}/{fileName}` | `GET /api/uploads/:tenantId/:siteId/:fileName` vía storage | Público, `Cache-Control: public, max-age=3600`, `nosniff` |
| `private` | Guías digitales, PDFs de pago, archivos adquiridos | `{tenantId}/{siteId}/{productId}/{fileName}` | **No existe ruta pública** | Solo grants/tokens autenticados y logs de descarga |

Los archivos privados nunca se exponen por URL pública permanente; se conservan creación de tokens con expiración, límites, revocación, grants y verificación SHA-256.

## 3. Proveedores

### Local persistente (`STORAGE_PROVIDER=local`, predeterminado)

- Raíces: `UPLOAD_DIR` (público) y `PRIVATE_UPLOAD_DIR` o `commerce-private` (privado).
- Compatible con archivos existentes: la clave lógica se resuelve dentro de la raíz correspondiente.
- Docker: volúmenes `unyx_commerce_uploads_data` → `/data/uploads` y `unyx_commerce_private_uploads_data` → `/data/private`.
- `healthCheck` verifica acceso/creación de directorios.

### S3-compatible (`STORAGE_PROVIDER=s3`)

- Implementado con AWS Signature V4 usando criptografía nativa de Node (sin agregar SDK/dependencia).
- Compatible con AWS S3, MinIO, Wasabi u otros S3-compatibles con path-style o virtual-host.
- Variables:
  - `STORAGE_S3_ENDPOINT`
  - `STORAGE_S3_REGION` (default `us-east-1`)
  - `STORAGE_S3_BUCKET`
  - `STORAGE_S3_ACCESS_KEY`
  - `STORAGE_S3_SECRET_KEY`
  - `STORAGE_S3_FORCE_PATH_STYLE` (default `true`)
  - `STORAGE_S3_PREFIX` (default `unyx-commerce`)
- Objetos: `{prefix}/public/{tenant}/{site}/{file}` y `{prefix}/private/{tenant}/{site}/{product}/{file}`.
- Validación de entorno: en producción/staging con `s3` exige endpoint/bucket/credenciales; `describe()` solo expone host/región/bucket configurado/booleanos, nunca keys.
- Probado con servidor HTTP local simulando S3 (`tests/storage.test.ts`): PUT/GET/DELETE, path-style, cabecera AWS4 y ausencia de secretos en describe.
- **No se migraron archivos reales ni se configuraron credenciales S3 externas** (requiere autorización).

### UNYX Storage (`STORAGE_PROVIDER=unyx`, futuro)

- No se asume que UNYX Storage tenga API compatible S3. No existe contrato técnico oficial en el repositorio.
- `UnyxStorageProvider` está declarado como stub: `put/get/delete` responden `503 UNYX_STORAGE_CONTRACT_PENDING`, `healthCheck` devuelve no disponible y `describe` indica `implemented:false`.
- La validación de entorno bloquea `unyx` hasta recibir contrato oficial; futura implementación solo añadirá un adaptador que implemente `StorageProvider`.

## 4. Integración en código

- `cms/media.service.ts`: altas/bajas de medios públicos vía `getStorageProvider().put/delete("public", ...)`.
- `modules/commerce/commerce.service.ts`: carga/lectura/borrado de `DigitalAsset` vía `get/put/delete("private", ...)` con las mismas claves existentes.
- `modules/commerce/fulfillment.service.ts`: verificación de checksum y entrega de descargas vía `get("private", ...)`, conservando grants/tokens/límites/auditoría.
- `storage.routes.ts`: reemplaza `express.static` para archivos públicos; mantiene URLs existentes `/api/uploads/...`.
- `GET /api/health/ready` verifica el proveedor de almacenamiento activo.
- `/api/v1/admin/system/overview` muestra proveedor/estado sin credenciales.

## 5. Operación y respaldos

- **Local:** respaldar volúmenes `uploads_data` y `private_uploads_data` junto con PostgreSQL (`backup-full.sh`). El respaldo incluye manifiesto/checksums; los secretos se guardan aparte.
- **S3:** habilitar versionado/cifrado en el bucket y políticas que impidan acceso público al prefijo `private/`; definir respaldo/replicación del bucket en el proveedor. Los scripts actuales de respaldo de volúmenes locales no sustituyen el backup del bucket S3.
- **Migración futura local→S3:** no ejecutada; requerirá copiar objetos respetando claves `public/...`/`private/...` y validar checksums de `DigitalAsset` antes de cambiar `STORAGE_PROVIDER`.

## 6. Limitaciones

- `StorageProvider.get` devuelve `Buffer` (adecuado para tamaños actuales); no hay streaming/URLs firmadas para S3 en esta fase.
- S3 no fue probado contra un proveedor real (sin credenciales autorizadas).
- UNYX Storage permanece pendiente de contrato técnico.
- Archivos privados en local dependen de discos/volúmenes del VPS; para producción se recomienda cifrado de volumen y copias externas seguras.

## Fase 9A.1 — Integración real con UNYX Storage y almacenamiento multitenant

La sección 3 de este documento (UNYX Storage como stub) queda **actualizada por la Fase 9A.1**:

- `UnyxStorageProvider` implementado según el contrato real del repositorio `unyx-storage` (S08): `X-API-Key`, proyecto derivado de la clave, multipart `POST /api/v1/files` con `Idempotency-Key`, descarga por representación, eliminación, `GET /api/v1/storage/stats`, validación de `project_id` y manejo de errores.
- Categorías usadas: imágenes públicas `catalog` (KEEP_ORIGINAL, no descarta ni modifica originales de Pao); PDF privados `general_document` (ORIGINAL_ONLY). ZIP/Office/EPUB/TXT privados no están soportados por el contrato actual y permanecen en local/S3.
- Configuración por tenant/sitio en `StorageConfiguration` con credenciales cifradas AES-256-GCM; `StorageObject` conserva `remoteId`, checksum, versiones/referencias y lote de migración. Panel **Configuración → Almacenamiento** y APIs `/api/v1/admin/storage/*`; CLI/UI de migración dry-run/run/rollback.
- Pruebas con mock contractual local (`tests/unyxStorage.test.ts`, `tests/storage.integration.test.ts`); **validación contra UNYX Storage/R2 reales pendiente** de instancia/proyecto de pruebas autorizado. Ver `docs/INTEGRACION_UNYX_STORAGE.md`, `docs/STORAGE_MULTITENANT.md`, `docs/MIGRACION_ARCHIVOS.md`, `docs/VALIDACION_DOCKER_FASE9A_1.md`.
