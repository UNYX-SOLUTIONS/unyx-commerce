# Protección de archivos digitales

- Los archivos comerciales se almacenan fuera de `public`/`uploads` públicos, en `UPLOAD_DIR/commerce-private/<tenantId>/<siteId>/<productId>/<uuid>.<ext>`.
- Solo se aceptan formatos controlados: PDF, ZIP, DOCX, XLSX, PPTX, EPUB y TXT. Límite efectivo (Fase 9B.2): PDF hasta `DIGITAL_MAX_UPLOAD_MB` (default 100 MB, configurable por sitio dentro del máximo global y sujeto al límite real de UNYX Storage); otros formatos digitales hasta `min(MAX_UPLOAD_MB, digital)` (default 15 MB). Validación de tamaño exacto en backend (exacto permitido, +1 byte rechazado), MIME/extensión y magic bytes.
- Cada carga genera un registro `DigitalAsset` con checksum SHA-256, tamaño, MIME, nombre original sanitizado, versión incremental y `maxDownloads`/`accessPeriodDays` compatibles; la política efectiva del producto se guarda en `Product.attributes.digitalPolicy` y se aplica en backend al emitir grants. Se desactiva la versión anterior como activa y se conserva el historial; una carga repetida del mismo contenido no duplica la versión activa.
- La API Storefront **no devuelve** rutas, nombres, checksums ni metadatos de descarga de `DigitalAsset`.
- La descarga administrativa está disponible en `GET /api/v1/admin/commerce/products/:productId/assets/:assetId/download`, protegida por autenticación, permiso de lectura CMS y scope tenant/site, con `Cache-Control: private, no-store`, `Content-Disposition: attachment`, Content-Type detectado y `X-Download-Kind: admin`. No consume el límite de descargas del comprador.
- La descarga del comprador usa `POST /storefront/sites/:key/downloads/:grantId/file` con token, verificación de tenant/site/grant/versión adquirida/expiración/límite/checksum y registro de auditoría; la generación de grants tras pago confirmado y el portal del comprador están implementados (Fases 7B/8), no son “futuro”.
- Eliminar una versión histórica sin grants usa el flujo seguro de Fase 9B.2 (`StorageDeletionJob`): si Storage rechaza el borrado remoto (p. ej. API Key sin `files:delete`), la referencia local se conserva y se muestra el motivo; si el borrado remoto se completa y falla la limpieza local queda recuperable para reconciliación. La versión activa, un producto publicado o versiones con grants emitidos se bloquean con 409.
- Los productos digitales sin archivo cargado siguen mostrando «Archivo digital pendiente de carga»; no se generan PDFs ficticios.

## Endurecimiento Fase 5.1
- Directorio privado separado: PRIVATE_UPLOAD_DIR (Docker /data/private, volumen unyx_commerce_private_uploads_data), fuera del estático /api/uploads (404 verificado).
- Validación real de formato por extensión + MIME + magic bytes (PDF, ZIP/Office/EPUB, TXT), escritura exclusiva wx, checksum SHA-256 verificado al descargar.
- Las respuestas admin no exponen ileName/rutas internas; descarga solo con auth/tenant scope; borrado de versión activa o de versiones de producto publicado bloqueado con 409 para preservar compras futuras.
