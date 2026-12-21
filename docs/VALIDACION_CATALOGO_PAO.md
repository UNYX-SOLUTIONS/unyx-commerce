# Validación del Catálogo Comercial Pao Barzallo (Fase 5)

- **Respaldo**: `backups/unyx_commerce_20261220-201626.dump` antes de la migración comercial; volúmenes no eliminados.
- **Migración**: `20261221020000_commerce_catalog` aplicada sobre la base existente conservando CMS, páginas, revisiones y globales.
- **Seed idempotente** ejecutado dos veces: 6 categorías, 11 productos (3 digitales $24, 2 servicios reservables $85/$65, 4 asesorías de visa con precio pendiente, 2 próximamente), relaciones y assets reutilizados; sin duplicados.
- **API admin**: listado (11), estadísticas `total 11 · DIGITAL 3 · PHYSICAL 2 · SERVICE 0 · BOOKABLE_SERVICE 6`; creación/edición y publicación validadas; borradores no exponen cambios hasta publicar.
- **Storefront**: `/catalog` devuelve 6 categorías publicadas, 11 productos y mapa de assets; `/catalog/products/new-york-travel-guide` devuelve relacionados `visa-estados-unidos`; filtrado por categoría `guias` verificado; ETag/304 implementado.
- **Prueba de precio**: se modificó New York Travel Guide a `2750` centavos mediante borrador + publicación; antes de publicar el Storefront siguió en `2400`; tras publicar el catálogo y `/shop/new-york-travel-guide` de Pao mostraron `27.50`, y el Shop por categoría `guias` actualizó únicamente el catálogo. Se restauró a `2400` y se verificó el valor final.
- **Protección de archivos**: sin rutas públicas en Storefront; upload privado y descarga admin autenticada implementados.
- **Evidencias**: `docs/evidence/commerce-products.png`, `commerce-categories.png`, `commerce-editor-digital.png`, `commerce-editor-service.png`, `full-pao-desktop.png`.
- **Limitaciones**: selección visual de productos en inspectores CMS y restauración visual de globales/tema permanecen en backlog; las asesorías de visa sin precio conservan «Precio por confirmar»; no se implementaron pedidos, checkout, pagos ni reservas.
