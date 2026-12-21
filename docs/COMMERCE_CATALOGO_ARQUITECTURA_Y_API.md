# Catálogo Comercial — Arquitectura y API (Fase 5)

## Modelo de datos
Entidades Prisma (tenantId + siteId en todas; sin referencias cruzadas): `ProductCategory` (árbol con `parentId`, orden, visibilidad, estado editorial y `publishedData`), `Product` (tipo, SKU, descripciones, imágenes, precios en centavos, moneda, `taxConfig`, estado editorial, disponibilidad comercial, atributos JSON, `publishedData`, SEO), `ProductCategoryAssignment` (N:M producto-categoría), `ProductImage` (galería reutilizando `MediaAsset`), `ProductVariant`, `ProductAttribute`, `DigitalAsset` (archivo privado versionado con límites futuros) y `ProductRelation` (relacionados ordenados).

Separan estado editorial (`DRAFT|PUBLISHED|ARCHIVED`) de disponibilidad comercial (`AVAILABLE|COMING_SOON|OUT_OF_STOCK|UNAVAILABLE`). Los precios se guardan en unidades menores (`priceCents`, `compareAtPriceCents`), nunca en punto flotante. `publishedData` conserva el último estado público mientras se preparan cambios de un producto/categoría publicado.

## Permisos y aislamiento
APIs admin bajo `requireCmsPermission` existente (`SUPER_ADMIN` y `CLIENT_ADMIN` con lectura/escritura/publicación); `resolveSiteScope` fuerza tenant/site en todas las consultas y mutaciones. Storefront resuelve el sitio por id/slug/dominio y solo expone `PUBLISHED`, visibles, sin archivos privados ni costos internos. El archivo digital se guarda en `UPLOAD_DIR/commerce-private/<tenant>/<site>/<product>` y solo se descarga por el endpoint admin autenticado.

## Endpoints
Admin (`/api/v1/admin/commerce?siteId=&tenantId=`):
- `GET/POST /products`, `GET/PUT /products/:id`, `POST /products/:id/publish|archive|duplicate`
- `GET /products/:id/assets`, `POST /products/:id/assets` (multipart archivo privado), `GET /products/:id/assets/:assetId/download`, `DELETE .../assets/:assetId`
- `GET/POST /categories`, `PUT /categories/:id`, `POST /categories/:id/publish`, `DELETE /categories/:id` (409 si tiene productos/subcategorías)

Storefront (`/api/v1/storefront/sites/:siteKey`, ETag + 304 + `Cache-Control: public, max-age=0, must-revalidate`):
- `GET /catalog?category=&search=&sort=&page=&pageSize=` (categorías publicadas/visibles, productos publicados, assets)
- `GET /catalog/products/:slug` (producto + relacionados publicados + assets)
- `GET /catalog/categories`, `GET /catalog/featured`, `GET /catalog/products/:slug/related`

## Migración y seed
Migración `20261221020000_commerce_catalog` (solo nuevas tablas/enums). Respaldo previo en `backups/`. Seed idempotente crea 6 categorías (Travel Guides, Asesorías personalizadas, Asesorías de visas, Infoproductos, Travel Essentials, Everyday Lifestyle) y 11 productos: 3 guías digitales $24, 2 servicios reservables (Impulsa tu negocio 60 min $85; Estrategia de marca personal 45 min $65), 4 asesorías de visa sin precio/duration inventados (precio pendiente), y 2 productos Próximamente; relaciones New York→Visa EE.UU., Eurotrip→Visa Schengen, Panamá→ambas. No sobrescribe registros existentes.

## Integración con Pao y CMS
Pao consume el catálogo publicados con caché local/ETag en `PaoCatalogProvider`; `ShopPage`, `ProductPage`, `VisaRecommendations`, `VisaAdvisoriesPage`, `AdvisoryPage` y la tarjeta de Asesorías de la landing usan la información publicada. Se conserva el flujo «Ver opciones» → Shop con categoría Visas y las recomendaciones. Ante error de red se muestra un aviso de respaldo local, distinguiendo del catálogo vacío. El CMS aún conserva referencias por slug/imagen para servicios/guías y la selección visual asistida de productos queda como mejora incremental del inspector.

## Dependencias futuras
Carrito, checkout, pagos, pedidos, entrega/descarga de archivos digitales, cupones, envíos, facturación y motor de reservas/servicios.

## Consolidación 5.1
- Selector visual reutilizable ProductSelector (búsqueda/filtros/miniatura/paginación/selección múltiple) integrado en CMS advisory/shop y relacionados.
- Referencias estables productId opcionales en bloques CMS, validadas por tenant/site/estado; seed migra referencias legacy por slug conservando revisiones, orden e imágenes.
- Storefront añade offer por producto (evaluateProductOffer: PUBLICADO+visible+disponible+precio confirmado+moneda/promoción válidas). Borradores/categorías no publicadas no afectan el catálogo público. publishProduct es transaccional (Serializable).
