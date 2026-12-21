# Validación CMS completo — Pao Barzallo

Fecha: 2026-12-21 · Entorno local Docker · Sin cambios a producción.

## 1. Páginas y secciones integradas

**Landing `inicio`** (orden publicado y editable):

1. `hero` — Hero existente (sin cambios de diseño).
2. `wordsBar` — TRAVEL · BUSINESS · LIFESTYLE · EXPLORE MORE · LIVE FULLY; palabras, orden, separador, colores, degradado, animación controlada y visibilidad.
3. `about` — etiqueta, título, biografía, dos imágenes con foco/encuadre, CTA y sello.
4. `advisory` — etiqueta, título, descripción, destacado, estrella, 4 pasos y selección/orden/imágenes de servicios (Impulsa tu negocio, Estrategia de marca personal, Asesorías de visas). Precios/duración siguen en la fuente actual de Comercio/Reservas.
5. `shop` — etiqueta, título, subtítulo, descripción, CTA y selección/orden/imágenes de guías New York / Eurotrip / Panamá. La información comercial sigue en `shopGuides`/productos.
6. `newsletter` — encabezado, título, descripción, placeholder, botón y enlaces de contacto globales.

**Páginas editoriales/informativas creadas por seed idempotente**: `sobre-mi`, `shop`, `asesorias` con bloque `pageIntro` (contenido editorial superior) y SEO propio. **Legales**: `politica-de-privacidad` y `terminos-y-condiciones` con bloque `legalDocument` que conserva íntegro el Markdown aprobado (22 056 / 22 054 bytes) y lo renderiza con el parser seguro existente. Rutas comerciales dinámicas (`/shop/:slug`, `/asesorias/:slug`, `/asesorias/visas`, checkout, cuenta) permanecen con sus componentes especializados.

## 2. Componentes globales y modelo

- Nuevas tablas Prisma: `GlobalContent`, `GlobalContentRevision`, `ThemeRevision`; `Page.seo` JSONB; campos de tema `backgroundColor`, `textColor`, `mutedTextColor`, `draftData`. Migración `20261221010000_pao_full_cms` (no destructiva).
- Claves globales versionadas con borrador/publicación/historial: `HEADER` (marca, logotipo, accesos cuenta/carrito/menú), `FOOTER` (textos, contacto, redes, columnas vía Menú FOOTER, legales, derechos y atribución UNYX SOLUTIONS https://www.unyxsolutions.com/) y `SEO` (título, descripción, OG, canónica, indexación).
- API admin `/api/v1/admin/globals` (GET, PUT borrador, POST publish, restore) y `/api/v1/admin/theme/publish` (borrador + publicación + historial). El Storefront incluye `globals` en `/sites/:siteKey` y `seo` por página; mantiene ETag, 304, revalidación y exclusión de borradores/ocultos.
- Tema con tokens reales: vino `#390c0e`, mantequilla `#F5ECC7`, durazno `#fed8a8`, marfil `#f6f2eb`, tinta `#282322`, texto suave `#524342`, Fraunces/Manrope.
- Panel admin **Globales** (`/sitio-web/globales`) para Header/Footer/SEO con guardar borrador y publicar; **Identidad visual** ahora guarda borrador y publica explícitamente.

## 3. Editor y multimedia

- Registro ampliado a 8 tipos (`hero`, `wordsBar`, `about`, `advisory`, `shop`, `newsletter`, `legalDocument`, `pageIntro`), con inspector genérico para los nuevos bloques y HeroInspector existente.
- La vista previa usa el renderer real de Pao con las 6 secciones, header/footer globales publicados, viewport virtual, zoom, ampliado, paneles contraíbles y selección por clic; sin recargar el iframe al editar.
- Seed importa imágenes originales sin duplicar (`seed-pao-*` upsert por `siteId_fileName`): about-newyork, about-dunes, advisory-laptop, advisory-visas, guías NY/Eurotrip/Panamá, featured-newyork, además del Hero WebP existente. Todas con alt, dimensiones, formato y checksum.

## 4. Migración y respaldo

- Respaldo previo: `backups/unyx_commerce_20261220-195511.dump` (`pg_dump -Fc`; no se borraron volúmenes).
- Procedimiento: `pnpm migrate:local && pnpm seed:local`. El seed es idempotente: conserva el Hero y sus revisiones existentes, añade solo bloques faltantes en una nueva revisión publicada sin sobrescribir cambios existentes, crea páginas/globales solo si no existen y conserva todo el historial.
- Se ejecutó el seed dos veces sin duplicar bloques, páginas, globales ni assets.

## 5. Pruebas ejecutadas

- `pnpm lint`, `pnpm type-check`, `pnpm build` OK.
- Backend 44 pruebas, frontend UNYX 17 pruebas, Pao 12 pruebas; `prisma validate` OK.
- Verificación funcional: Storefront devuelve 6 bloques en orden, 8 assets, `globals {header, footer, seo}`, tema mantequilla correcto, legal publicado con Markdown completo y SEO; Pao `/demo` renderiza todas las secciones con header/footer/contacto/firma UNYX sin errores; captura `docs/evidence/full-pao-desktop.png`.
- Aislamiento, borradores, publicación directa, historial y restauración se mantienen por las suites y validaciones previas; la nueva migración no altera el aislamiento tenant/site.

## 6. Limitaciones pendientes

- Las páginas internas `sobre-mi`, `shop`, `asesorias` exponen su contenido editorial superior (`pageIntro`) y SEO en CMS; el resto de sus bloques especializados conserva datos estáticos existentes (sin duplicar catálogo/precios/reservas).
- El inspector de servicios/guías usa filas de referencia (slug/id de imagen) reutilizables; una selección visual asistida queda en backlog.
- Historial/restauración de globales y tema existe en API; la UI de Globales muestra revisiones pero no incluye aún restauración visual completa.
- Sin cambios en producción, VPS, checkout, pagos, carrito o reservas.

## 7. Archivos principales

Backend: `packages/shared-schemas/src/index.ts`, `packages/shared-types/src/index.ts`, `prisma/schema.prisma`, migración `20261221010000_pao_full_cms`, `prisma/seed.ts`, `modules/cms/{blocks,globals.*,theme.*,pages.*}.ts`, `modules/storefront/storefront.service.ts`.
Frontend UNYX: `preview/*`, `EditorPage.tsx`, `GenericBlockInspector.tsx`, `IdentityVisualPage.tsx`, `GlobalesPage.tsx`, `cmsService.ts`, `router.tsx`, `navigation.ts`, `Modal.tsx`.
Pao: `src/cms/{paoLanding,paoHero,usePaoHero,PaoCmsProvider,PaoCmsPreview,paoHero.test}.tsx/ts`, `DemoApp/DemoHeader/DemoFooter/DemoHero/IdentityStrip/AboutSection/AdvisorySection/ShopSection/NewsletterSection/DemoLegalPage`, `styles/demo.css`. Documentación actualizada en `README.md`, `BACKLOG.md`, `CMS_ARQUITECTURA_Y_API.md`, `INVENTARIO_PAO_BARZALLO.md`, `INTEGRACION_STOREFRONT_PAO.md`, `PREVIEW_EDITOR_CMS.md`, `PRIMERA_ENTREGA.md` y documento maestro v0.5.
