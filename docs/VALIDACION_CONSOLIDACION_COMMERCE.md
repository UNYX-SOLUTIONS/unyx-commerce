# Validación de Consolidación de Comercio (Fase 5.1)

Fecha: 2026-12-21 · Entorno local Docker · Producción no conectada.

## Componentes y decisiones

- **ProductSelector genérico** (`apps/frontend/src/modules/commerce/components/ProductSelector.tsx`): búsqueda nombre/SKU, filtros tipo/categoría/estado/disponibilidad, miniatura, nombre, tipo, categoría, precio, estado, disponibilidad, selección individual/múltiple, contador, paginación, cancelar/confirmar, carga, error y vacío; scope obligatorio del sitio activo y `allowedTypes` configurable.
- **Integración CMS**: inspectores `advisory` y `shop` usan el selector visual; permiten agregar, quitar y reordenar; conservan imagen editorial alternativa y la tarjeta fija «Asesorías de visas» (acceso a categoría, sin producto artificial). Los bloques guardan `productId` estable además de los campos heredados.
- **Referencias estables**: `productId` opcional en `advisoryServiceSchema`/`shopGuideSchema` con validación backend de pertenencia tenant/site y estado no archivado; seed idempotente enriqueció la revisión publicada existente creando una nueva revisión compatible (preservando historial, imágenes, foco, orden y ediciones). Referencias antiguas por slug siguen funcionando.
- **Relacionados**: pestaña del editor comercial usa `ProductSelector`, excluye el propio producto, deduplica, permite reordenar/quitar y conserva recomendaciones Pao.
- **Publicación (`publishedData`)**: Storefront filtra por `status=PUBLISHED` y luego aplica el snapshot publicado (`visible`, `featured`, `sortOrder`, `categoryIds`, `precios`, `variantes`, `atributos`, `impuestos`, `SEO`); cambios en borrador de producto o categoría ya no alteran el catálogo público. Categorías publicadas/visibles se leen desde su snapshot; productos referencian solo categorías públicas. `publishProduct` ejecuta actualización de borrador + snapshot + estado en una transacción `Serializable`, con conflicto `409` ante concurrencia/colisión.
- **Contrato comercial**: `evaluateProductOffer` (producto publicado/visible/disponible/precio confirmado/moneda y precio promocional válidos) se adjunta como `offer` a productos y relacionados del Storefront para el futuro checkout; el precio del navegador no es fuente de verdad. Precio pendiente nunca es gratuito.
- **Archivos digitales**: almacenamiento movido a `PRIVATE_UPLOAD_DIR` (`/data/private`, volumen dedicado `unyx_commerce_private_uploads_data`), fuera del estático `/api/uploads` (verificado 404). Validación de extensión+MIME+magic bytes (PDF real, ZIP/Office/EPUB, TXT sin binarios), escritura exclusiva (`wx`), checksum SHA-256 verificado en descarga, sin rutas internas en respuestas, descarga solo admin del tenant, eliminación de versión activa/publicada bloqueada (`409`) para preservar versiones futuras.
- **PaoCatalogProvider**: estados `loading/fresh/cached/error/empty`; caché local marcado como desactualizado y aviso visible; `ProductPage` bloquea agregar al carrito cuando el catálogo está stale/API caída. El checkout futuro deberá validar contra backend. Precio/stock se actualizan al publicar; ETag/304 del catálogo y productos se mantienen.
- **Restauración global**: UI de Globales añadió restauración de revisiones reutilizando historial existente. La restauración visual del tema queda como tarea independiente documentada (endpoints backend existentes).

## Pruebas añadidas y resultados

- Backend: `commercePricing.test.ts` (15 pruebas) — contrato de precio/disponibilidad, 4 tipos, precios negativos/promocionales/moneda, validación de archivos mágicos. Suites backend **59** pruebas OK.
- Frontend: `ProductSelector.test.ts` (3 pruebas) — selección múltiple/individual sin duplicados y reordenamiento preservando referencias. Suites frontend UNYX **20** pruebas OK.
- Pao: type-check, **12** pruebas y build OK; prueba funcional previa de precio 2400→2750→2400 reflejada en Shop y detalle; flujo de categorías/recomendaciones validado por API y CDP en fases previas.
- Funcional Docker: `offer` true para guía publicada con precio y false `PRICE_PENDING` para visa sin precio; borrador de orden Shop no cambió Storefront hasta publicar y se restauró orden/imágenes originales; aislamiento segundo tenant `403` en listado y detalle; archivo PDF falso rechazado `400`, PDF válido `201` sin ruta expuesta, descarga admin OK con checksum, descarga cruzada `403`, ruta estática privada `404`, eliminar versión activa `409`.
- `lint`, `type-check`, `test`, `build`, `prisma validate`, `docker compose config`: ejecutados OK.

## Limitaciones pendientes

- Restauración visual de tema en UI (backend listo).
- Motor de reservas/servicios y asociación formal de `BOOKABLE_SERVICE` con duración/disponibilidad.
- Checkout/carrito/pedidos/pagos y entrega de archivos digitales.
- Las pruebas UI del selector son unitarias de lógica; la validación de selector en navegador se apoyó en API/renderer reales.
