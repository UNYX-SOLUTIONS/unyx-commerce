# Protección de archivos digitales

- Los archivos comerciales se almacenan fuera de `public`/`uploads` públicos, en `UPLOAD_DIR/commerce-private/<tenantId>/<siteId>/<productId>/<uuid>.<ext>`.
- Solo se aceptan formatos controlados: PDF, ZIP, DOCX, XLSX, PPTX, EPUB y TXT; tamaño máximo `MAX_UPLOAD_MB`.
- Cada carga genera un registro `DigitalAsset` con checksum SHA-256, tamaño, MIME, nombre original sanitizado, versión incremental y metadatos de límites futuros (`maxDownloads`, `accessPeriodDays`). Se desactiva la versión anterior como activa y se conserva el historial.
- La API Storefront **no devuelve** rutas, nombres, checksums ni metadatos de descarga de `DigitalAsset`.
- La descarga solo está disponible en `GET /api/v1/admin/commerce/products/:productId/assets/:assetId/download`, protegida por autenticación, permiso de lectura CMS y scope tenant/site, con `Cache-Control: private, no-store` y `Content-Disposition: attachment`.
- Eliminar un asset borra el registro y su archivo privado; no afecta el catálogo público.
- Entrega automática y descargas post-pago quedan pendientes del módulo de Pedidos/Pagos. No se inventaron PDFs comerciales para Pao: los productos digitales muestran «Archivo digital pendiente de carga» hasta que el administrador cargue el archivo definitivo.

## Endurecimiento Fase 5.1
- Directorio privado separado: PRIVATE_UPLOAD_DIR (Docker /data/private, volumen unyx_commerce_private_uploads_data), fuera del estático /api/uploads (404 verificado).
- Validación real de formato por extensión + MIME + magic bytes (PDF, ZIP/Office/EPUB, TXT), escritura exclusiva wx, checksum SHA-256 verificado al descargar.
- Las respuestas admin no exponen ileName/rutas internas; descarga solo con auth/tenant scope; borrado de versión activa o de versiones de producto publicado bloqueado con 409 para preservar compras futuras.
