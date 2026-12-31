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

## 6. Límites conocidos

- El modelo permite un proveedor público y uno privado por sitio; no cambia proveedor por carpeta o tipo de media.
- Si se cambia de proveedor y existen objetos en el proveedor anterior sin rollback/migración, los objetos con `StorageObject` se leen usando el proveedor registrado (requiere credenciales del sitio aún disponibles para ese proveedor); se recomienda migrar/rollback antes de retirar credenciales.
- UNYX Storage privado solo admite PDF en el contrato actual; ZIP/Office/EPUB/TXT requieren local/S3.
- La migración no elimina objetos remotos al hacer rollback ni archivos locales originales; la limpieza remota requiere procedimiento autorizado independiente.
