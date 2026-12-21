# UNYX Commerce CMS — Arquitectura, contratos y propuesta visual

Fecha: 2026-12-20
Alcance: Fase 2 — CMS (Páginas, Editor visual Hero, Multimedia, Identidad visual y Menús).

## 1. Validación de la primera entrega y contraste con el documento maestro

Se revisó `docs/UNYX_Commerce_Documento_Maestro_v0.1.md` y se contrastó con la
implementación real. Las decisiones abiertas se resolvieron manteniendo el stack
solicitado para este proyecto:

| Tema | Documento maestro (propuesta) | Implementado / decisión | Motivo |
|---|---|---|---|
| Backend | NestJS, monolito modular | **Express 5 + TypeScript**, módulos routes/controller/service | Requisito explícito de mantener Express; se conserva la separación modular y contratos Zod compartidos |
| Frontend | React + TypeScript | **React 19 + Vite 7 + Tailwind 4** | Stack de la primera entrega |
| Monorepo | `apps/admin`, `apps/api`, `apps/worker` | `apps/frontend`, `apps/backend`, `packages/*` | Estructura real existente; no se renombró para no romper la entrega |
| Persistencia | PostgreSQL + Prisma | PostgreSQL 16 + Prisma 6 | Alineado |
| Objetos | MinIO / S3 compatible | **Disco local por tenant/site** (`UPLOAD_DIR`, volumen Docker `uploads_data`) | Suficiente para el piloto; la interfaz de servicio permite migrar a S3/MinIO sin cambiar contratos |
| Cola / Redis | Redis + cola de trabajos | No incorporado aún | Evitar dependencia sin consumidores reales; queda en backlog |
| Roles | Superadmin, Admin cliente, Editor CMS, Operador, Gestor reservas | `SUPER_ADMIN`, `CLIENT_ADMIN` con matriz de permisos CMS centralizada (`authorization.ts`) | No alterar la primera entrega; los roles futuros se agregan a la matriz y al enum |
| Membership / Domain / Store | Entidades futuras | No implementadas en esta fase | Pendientes en backlog; `Tenant`, `Site` (con `slug`, `locale`, `timezone`) y `User` están operativos |
| CMS | Secciones editables, borrador, publicación, historial, tema, multimedia, menús | **Implementado** con `Page`, `PageRevision`, `Theme`, `MediaAsset`, `Menu`, `MenuItem` | Alineado con el modelo lógico del documento |
| Bloques | Registro de componentes con esquema | Registro `hero` v1 con validación Zod estricta | Primer componente funcional; el registro es extensible |
| Publicación | Atómica; el público solo ve revisión publicada | `draftRevisionId` / `publishedRevisionId`; publicación en transacción; storefront filtra `status = PUBLISHED` y revisión publicada | Alineado con el ciclo editorial |
| Revisión | Historial inmutable; restaurar crea nueva revisión | Revisiones inmutables; restaurar copia bloques a una nueva versión en borrador | Alineado |
| Contratos API | `/v1/admin/...`, `/v1/storefront/...` | Bajo el prefijo existente `/api`: `/api/v1/admin/...` y `/api/v1/storefront/...` | Compatible con el proxy actual `/api` |
| Seguridad de edición | Sin HTML/JS/CSS arbitrario | Esquemas Zod strict, colores hex, URLs HTTPS, sin SVG/HTML/JS en uploads, nombres generados y validación MIME/magic bytes | Alineado |
| Docker | Verificación real de contenedores | **Validado** en Fase 3: Docker Desktop iniciado, stack completo levantado, migraciones/seed aplicados y persistencia verificada tras reinicio | Ver `docs/VALIDACION_CMS_HERO_PAO.md` |

### Notas operativas

- Las credenciales del seed (`superadmin@unyxsolutions.com` y
  `admin@pao-barzallo.demo`) son exclusivamente de desarrollo/documentación demo.
  En producción deben definirse `SEED_SUPERADMIN_PASSWORD` y
  `SEED_CLIENT_ADMIN_PASSWORD` con valores propios y no versionados.
- La migración nueva es `apps/backend/prisma/migrations/20261220010000_cms`.
- El seed es idempotente: crea Pao Barzallo, su sitio activo, tema con paleta real
  del piloto, menús de encabezado/pie, el asset WebP del Hero importado desde el
  frontend de Pao y la página `inicio` publicada con el Hero editable de
  referencia (incluido `decorativeStar`, degradado desactivado y foco `0,1`).
- El backend de compose recibe `SEED_SUPERADMIN_PASSWORD` y
  `SEED_CLIENT_ADMIN_PASSWORD` para que `pnpm seed:local` use las credenciales
  definidas en `.env` y no las de demostración.

## 2. Propuesta visual de las ventanas CMS

Se mantiene estrictamente la identidad de UNYX Workspace: sidebar negro/slate,
topbar con `TenantSelector`, tokens `unyx-blue`, tipografías Inter/Hanken Grotesk,
modo claro/oscuro y componentes comunes (`ActionButton`, `Card`, `DataTable`,
`EmptyState`, `FloatingMenu`, `InfoBadge`, `InputField`, `LoadingSpinner`,
`Modal`, `PageHeader`, `SkeletonLoader`, `StatusBadge`, `SummaryCard`,
`ThemeOptions`).

### Selector empresa / sitio
`TenantSelector` muestra el cliente y el sitio activo. El superadministrador
puede cambiar de cliente; dentro del cliente activo puede seleccionar el sitio
web. El administrador de cliente solo ve su cliente y sus sitios. Las pantallas
CMS siempre envían `tenantId` + `siteId` y el backend valida la pertenencia.

### Páginas — `/sitio-web/paginas`
- Encabezado con acción **Nueva página** y **Actualizar**.
- Filtros de búsqueda y estado (Borrador / Publicado / Archivado).
- Tabla responsive (`DataTable`): página con ruta, estado + badge *Cambios sin
  publicar*, número de secciones, última modificación y acciones: Editar,
  Previsualizar, Publicar (si hay cambios) y Archivar (con confirmación).
- Modal de creación: título, slug autogenerado editable, plantilla inicial
  (`Hero` o página vacía). Se crea siempre como borrador.

### Editor visual — `/sitio-web/paginas/:pageId/editor`
- Cabecera con título, estado, ruta, última modificación, versión de borrador y
  acciones: Páginas, Historial, Guardar borrador, Publicar.
- **Panel izquierdo**: árbol de secciones del registro (Hero v1), indicador de
  visibilidad, subir/bajar, mostrar/ocultar, agregar sección Hero.
- **Panel central**: vista previa con el **renderer real del sitio** embebido
  en un iframe con dimensiones virtuales por dispositivo (Escritorio 1440×900,
  Tablet 768×1024, Móvil 390×844; configurables por renderer) y escala
  proporcional (`transform: scale`) sin alterar los breakpoints internos. Recibe
  el borrador mediante `postMessage` sin recargar el iframe; incluye zoom
  reducir/aumentar/ajustar (fit por defecto), vista ampliada en `Modal`,
  selección de sección por clic, bloqueo de navegación/CTAs, y paneles laterales
  contraíbles. Las secciones ocultas se muestran como aviso y no se renderizan en
  la vista pública. No existe una segunda implementación visual del Hero en
  UNYX. Detalle en `docs/PREVIEW_EDITOR_CMS.md`.
- **Panel derecho**: inspector tipado de propiedades del Hero: título,
  descripción, imagen principal y móvil (selección desde biblioteca o subida
  rápida), punto focal X/Y, encuadre cover/contain, estrella decorativa
  (`decorativeStar`), CTA (texto y destino interno/externo), color de fondo,
  degradado (inicio, fin, ángulo) y visibilidad.
- **Publicación directa y borrador independiente**: *Guardar borrador* crea una
  revisión sin alterar el sitio público. *Publicar* abre el modal **Publicar
  cambios** y, si hay cambios locales sin guardar, valida y guarda el borrador
  automáticamente dentro de la misma transacción de publicación; si el borrador
  ya coincide con lo guardado, reutiliza la revisión sin duplicarla. La
  publicación es atómica, controla conflictos de versión (`expectedDraftRevisionId`)
  y expone la nueva revisión en Storefront con nuevo ETag.
- **Estados del editor**: *Cambios sin guardar*, *Cambios sin publicar*,
  *Publicado*, *Guardando borrador…* y *Publicando cambios…*. Durante el
  guardado/publicación se bloquean las acciones de edición y se evitan envíos
  duplicados; cancelar el modal conserva los cambios locales sin guardar ni
  publicar.
- **Historial**: modal con versiones inmutables, autor, fecha, indicadores de
  borrador/publicada y acción *Restaurar como borrador* (crea nueva revisión).

### Multimedia — `/sitio-web/multimedia`
- Biblioteca en tarjetas con miniatura, nombre, tipo, dimensiones, tamaño, alt
  text, fecha y estado *En uso*.
- Búsqueda por nombre/alt y filtro Imágenes / Documentos.
- Subida con modal (archivo + alt text), reemplazo conservando ID/referencias,
  edición de alt text, consulta de secciones que usan el archivo y eliminación
  solo si no tiene referencias.

### Identidad visual — `/sitio-web/identidad-visual`
- Vista previa en vivo de marca, tipografías, colores y botón.
- Selección/subida de logotipo y favicon desde multimedia.
- Colores primario, secundario y acento; tipografías aprobadas; estilo de botón
  (sólido, contorno, píldora); radio de bordes 0–32px; espaciado 16–160px.

### Menús — `/sitio-web/menus`
- Pestañas Encabezado / Pie de página con indicador de cambios sin guardar.
- Lista ordenable de elementos con etiqueta, tipo de enlace, destino,
  visibilidad y acciones editar/quitar.
- Modal para agregar/editar enlaces internos (`/ruta`, `/#ancla`) o externos
  HTTPS. Guardado por menú con incremento de revisión.

## 3. Modelo de datos CMS

Migración: `20261220010000_cms`.

```text
Site (existente) + slug?, locale, timezone

Page
  id, tenantId, siteId, title, slug, status (DRAFT|PUBLISHED|ARCHIVED)
  draftRevisionId?, publishedRevisionId?, publishedAt?, archivedAt?
  @@unique([siteId, slug])  @@index([tenantId, siteId])

PageRevision
  id, pageId, tenantId, siteId, version, schemaVersion, title
  blocks Json, createdById?, createdAt
  @@unique([pageId, version])

Theme
  id, tenantId, siteId @unique
  primaryColor, secondaryColor, accentColor
  headingFont, bodyFont, buttonStyle
  borderRadiusPx, sectionSpacingPx
  logoMediaId?, faviconMediaId?, revision, timestamps

MediaAsset
  id, tenantId, siteId, fileName, originalName, mimeType, kind (IMAGE|DOCUMENT)
  sizeBytes, width?, height?, altText, checksum, timestamps
  @@unique([siteId, fileName])

Menu
  id, tenantId, siteId, location (HEADER|FOOTER), name, revision
  @@unique([siteId, location])

MenuItem
  id, menuId, tenantId, siteId, label, linkType (INTERNAL|EXTERNAL)
  target, position, visible
```

Decisiones:

- **Las secciones viven en `PageRevision.blocks` (JSON validado)**. No existe
  una tabla de secciones separada: la revisión es la fuente de verdad histórica
  de la página. Los recursos multimedia se referencian por ID y su pertenencia
  al tenant/site se valida al guardar y publicar.
- Todos los registros CMS tienen `tenantId` y `siteId` con llave foránea e
  índices; todas las consultas internas filtran por ambos.
- `Page.draftRevisionId` y `Page.publishedRevisionId` apuntan a revisiones
  inmutables. Guardar borrador crea una nueva revisión y actualiza solo el
  puntero de borrador. Publicar mueve el puntero publicado dentro de una
  transacción.
- Archivar conserva el historial y excluye la página del storefront.
- Eliminar un `MediaAsset` se bloquea si está referenciado por secciones o tema.

## 4. Arquitectura de componentes editables

Contrato de sección:

```json
{
  "id": "hero-inicio",
  "type": "hero",
  "schemaVersion": 1,
  "position": 0,
  "visible": true,
  "props": {
    "headline": "Pao Barzallo.",
    "description": "La experiencia te acompaña en esta nueva aventura.",
    "desktopImageId": null,
    "mobileImageId": null,
    "focalPoint": { "x": 0, "y": 1 },
    "imageFit": "cover",
    "decorativeStar": true,
    "cta": {
      "label": "Agenda ya",
      "target": { "type": "section", "sectionKey": "asesorias" }
    },
    "backgroundColor": "#390c0e",
    "gradient": {
      "enabled": false,
      "from": "#390c0e",
      "to": "#282322",
      "angle": 135
    }
  }
}
```

Reglas del registro (`apps/backend/src/modules/cms/blocks.ts`):

- Registro inicial: `hero`, `schemaVersion: 1`. Cualquier tipo/versión no
  registrada es rechazada por Zod.
- Esquemas estrictos (`.strict()`): campos extra como `rawHtml`, `css` o
  `script` fallan la validación.
- Colores: solo `#RRGGBB`. Punto focal: 0..1. Encuadre: `cover|contain`.
  `decorativeStar` es booleano y por compatibilidad su valor por defecto es
  `true` cuando se omite.
- CTA permitido: `none`, `section` (clave slug), `page` (slug existente del
  mismo sitio) o `external` (solo HTTPS). Se rechazan `javascript:`, `http:` y
  destinos cruzados.
- Imágenes referenciadas deben existir, pertenecer al mismo tenant/site y ser
  `kind = IMAGE`.
- Las posiciones se normalizan a 0..n-1; los IDs de sección deben ser únicos.
- El frontend renderiza textos como nodos React (sin `dangerouslySetInnerHTML`);
  no existe edición libre de HTML/CSS/JS ni constructor tipo Elementor.

Para agregar un bloque futuro (Sobre mí, Galería, FAQ, etc.): definir su esquema
Zod en `shared-schemas`, agregarlo a `cmsBlockSchema`, registrarlo en
`BLOCK_REGISTRY`, implementar renderer + inspector en `modules/cms/components` y
actualizar pruebas. No requiere migración de base de datos.

## 5. Contratos de API

Autenticación: `Authorization: Bearer <JWT>` para rutas admin. Todas las rutas
admin requieren query `siteId`; `tenantId` es opcional para `SUPER_ADMIN` y
validado/forzado para `CLIENT_ADMIN`. Errores: `{ error, code, details? }`.

### Administración — Páginas

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/v1/admin/pages?siteId=&search=&status=` | Lista páginas del sitio con estado y cambios sin publicar |
| POST | `/api/v1/admin/pages?siteId=` | Crea página borrador (`{ title, slug, template: "hero" \| "blank" }`) |
| GET | `/api/v1/admin/pages/:id?siteId=` | Detalle: página, borrador, publicada, revisiones, assets |
| PATCH | `/api/v1/admin/pages/:id?siteId=` | Actualiza título/slug |
| PUT | `/api/v1/admin/pages/:id/draft?siteId=` | Guarda borrador `{ title?, blocks, expectedDraftRevisionId? }` → nueva revisión |
| POST | `/api/v1/admin/pages/:id/publish?siteId=` | Publica; body opcional `{ title?, blocks?, expectedDraftRevisionId? }`. Con `blocks` guarda y publica en una transacción; sin `blocks` publica la revisión de borrador existente. `409 PAGE_VERSION_CONFLICT` si el borrador cambió desde la carga. |
| POST | `/api/v1/admin/pages/:id/archive?siteId=` | Archiva la página |
| GET | `/api/v1/admin/pages/:id/revisions/:revisionId?siteId=` | Revisión específica con bloques y assets |
| POST | `/api/v1/admin/pages/:id/revisions/:revisionId/restore?siteId=` | Restaura copiando a nueva revisión borrador |

Respuesta de detalle (`PageDetailDto`): `page`, `draftRevision`,
`publishedRevision`, `hasUnpublishedChanges`, `revisions[]`, `assets`.

Publicar valida todos los campos con Zod y las referencias de imágenes/páginas
antes de abrir la transacción; si algo falla responde `400 VALIDATION_ERROR`
(con `details[]` de campos) o `400 INVALID_MEDIA_REFERENCE` /
`INVALID_PAGE_REFERENCE`, sin crear revisiones ni alterar la versión publicada.
La transacción usa aislamiento `Serializable`; los conflictos de concurrencia o
de `expectedDraftRevisionId` devuelven `409 PAGE_VERSION_CONFLICT` y la
publicación repetida de la misma revisión es idempotente (no crea una nueva ni
cambia `publishedAt`).

### Administración — Multimedia

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/v1/admin/media?siteId=&search=&kind=` | Lista assets con referencias (`references`) |
| POST | `/api/v1/admin/media?siteId=` | Subida multipart (`file`, `altText`) |
| PUT | `/api/v1/admin/media/:id?siteId=` | Actualiza alt text `{ altText }` |
| POST | `/api/v1/admin/media/:id/replace?siteId=` | Reemplaza manteniendo ID y referencias |
| GET | `/api/v1/admin/media/:id/references?siteId=` | Secciones/tema que usan el archivo |
| DELETE | `/api/v1/admin/media/:id?siteId=` | Elimina solo si no tiene referencias (409 si está en uso) |
| GET | `/api/uploads/:tenantId/:siteId/:fileName` | Archivo público con nombre generado |

Límites: JPG, PNG, WebP, GIF y PDF; 15 MB (configurable `MAX_UPLOAD_MB`);
validación de MIME, magic bytes y dimensiones; nombre aleatorio; sin SVG/HTML/JS.

### Administración — Identidad visual

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/v1/admin/theme?siteId=` | Tema del sitio (crea valores por defecto si no existe) |
| PUT | `/api/v1/admin/theme?siteId=` | Guarda tema y incrementa `revision` |

Campos: `primaryColor`, `secondaryColor`, `accentColor`, `headingFont`,
`bodyFont`, `buttonStyle` (`solid|outline|pill`), `borderRadiusPx` (0–32),
`sectionSpacingPx` (16–160), `logoMediaId`, `faviconMediaId`.
Tipografías permitidas: Fraunces, Manrope, Hanken Grotesk, Inter, Georgia.

### Administración — Menús

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/v1/admin/menus?siteId=` | Devuelve `{ header, footer }` con items ordenados |
| PUT | `/api/v1/admin/menus/:menuId/items?siteId=` | Reemplaza items `{ items: [{ label, linkType, target, visible }] }` |

### API pública Storefront (sin JWT)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/v1/storefront/sites/:siteKey` | Sitio, tema y menús visibles |
| GET | `/api/v1/storefront/sites/:siteKey/pages/:slug` | Revisión **publicada** con bloques y mapa de assets |
| GET | `/api/v1/storefront/sites/:siteKey/menus/:location` | Menú visible (`header` \| `footer`) |

`:siteKey` acepta `Site.id`, `Site.slug` o `Site.domain`. El storefront nunca
devuelve borradores, páginas archivadas, secciones ocultas, temas internos ni
datos de otro sitio. Los bloques se devuelven ordenados por posición y los
assets referenciados vienen en `page.assets`. Las respuestas envían
`Cache-Control: public, max-age=0, must-revalidate` y un `ETag` estable; si el
cliente envía `If-None-Match` coincidente se responde `304 Not Modified`. La
primera integración (solo Hero) con el frontend existente de Pao Barzallo está
documentada en `docs/INTEGRACION_STOREFRONT_PAO.md`; producción sigue sin
conectarse.

## 6. Seguridad y aislamiento

- `resolveSiteScope(actor, { siteId, tenantId })` resuelve el ámbito de cada
  petición CMS: un `CLIENT_ADMIN` nunca puede operar sobre un sitio de otro
  tenant (403 `FORBIDDEN_TENANT`); un `SUPER_ADMIN` debe indicar el sitio y, si
  envía tenant, debe coincidir con el dueño del sitio.
- `requireCmsPermission(action)` aplica la matriz `cms:read`, `cms:write`,
  `cms:publish` por rol; centralizada para futuros roles (Editor CMS, etc.).
- Servicios filtran siempre por `tenantId` + `siteId`; las referencias a
  imágenes y páginas destino se validan contra el mismo sitio.
- Las subidas no aceptan SVG (riesgo de script), HTML ni JS; el contenido se
  sirve con `X-Content-Type-Options: nosniff`.
- El seed usa claves de sesión propias (`unyx_commerce_token`) y no reutiliza
  nada de UNYX Workspace.

## 7. Pruebas añadidas

- `tests/cmsScope.test.ts`: aislamiento por tenant/site, superadmin y cliente.
- `tests/cmsPermissions.test.ts`: matriz de permisos CMS.
- `tests/cmsBlocks.test.ts`: validación estricta del Hero, colores, URLs,
  medios, páginas destino, tema y menús.
- `tests/cmsPages.test.ts`: borrador aislado, publicación directa transaccional
  con cambios locales, reutilización de borrador guardado sin duplicar
  revisiones, publicación idempotente, conflictos `PAGE_VERSION_CONFLICT`,
  validación de referencias, páginas archivadas y storefront solo publica.
- `apps/frontend/src/modules/cms/utils/hero.test.ts`: resolución de CTA,
  degradados, posición focal, selección de imagen móvil y colores.
- `apps/frontend/src/modules/cms/utils/pageValidation.test.ts`: validación de
  título/secciones y mensajes por campo para el editor.
- `apps/frontend/src/modules/cms/preview/scale.test.ts`: presets virtuales,
  overrides por renderer, escala fit, límites y pasos de zoom.
- Frontend Pao Barzallo (`demos_unyx/.../paola_luxviajes_demo`): 12 pruebas
  Vitest para mapeo Storefront/preview, `DemoHero`, ETag/304, deduplicación y
  404.
- Validación funcional real con Docker/API/navegador headless: ver
  `docs/VALIDACION_CMS_HERO_PAO.md`, `docs/PUBLICACION_DIRECTA_CMS.md` y
  `docs/PREVIEW_EDITOR_CMS.md`.

Resultado de la suite actual: backend **44** pruebas, frontend UNYX **17**
pruebas, frontend Pao **12** pruebas; `lint`, `type-check` y `build` sin
errores.

## 8. Pendientes conocidos del CMS

Ver `docs/BACKLOG.md`. Los más relevantes: bloques adicionales del registro,
recorte/optimización de imágenes y almacenamiento S3/MinIO, vista previa de
versiones antiguas sin restaurar, borrador/publicación de menús, roles
granulares (Editor CMS), auditoría detallada, RLS de PostgreSQL y conexión del
resto de secciones del frontend de Pao Barzallo (el Hero ya está conectado en
entorno local/pruebas).

## Selector de productos (Fase 5.1)
Los inspectores dvisory y shop incorporan ProductSelector visual y guardan productId estable (además de slug heredado) validado por tenant/site. La tarjeta de Asesorías de visas permanece como acceso a categoría sin producto artificial.
