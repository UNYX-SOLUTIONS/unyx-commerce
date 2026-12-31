# Integración Storefront — Hero de Pao Barzallo

Fecha: 2026-12-20  
Alcance: primera conexión real del CMS con el frontend existente de Pao
Barzallo en entorno local/pruebas. No se conectó producción y no se modificaron
otras secciones del frontend público.

## 1. Contrato consumido

La integración consume exclusivamente la API pública de UNYX Commerce:

```http
GET /api/v1/storefront/sites/:siteKey/pages/:slug
```

`siteKey` por defecto: `pao-barzallo` · `slug` por defecto: `inicio`.

La respuesta contiene `page.revision.blocks` (solo revisión publicada, sin
secciones ocultas y ordenadas por `position`) y `page.assets` (mapa
`mediaAssetId → asset` con `url`, `altText`, dimensiones, etc.). El cliente de
Pao lee los assets desde `page.assets` y resuelve URLs relativas `/api/uploads/...`
contra el origen de la API cuando `VITE_UNYX_API_URL` es absoluto.

Campos del bloque Hero usados por el renderer:

- `props.headline`, `props.description`
- `props.desktopImageId`, `props.mobileImageId`
- `props.focalPoint {x,y}` (0..1), `props.imageFit` (`cover|contain`)
- `props.decorativeStar`
- `props.cta { label, target }` (`none`, `section`, `page`, `external https`)
- `props.backgroundColor`, `props.gradient { enabled, from, to, angle }`
- `visible` y `position` a nivel de bloque

## 2. Archivos de integración

En el frontend de Pao
(`demos_unyx/Paola Barzallo Luxviajes/paola_luxviajes_demo`):

- `src/cms/paoHero.ts`: tipos, valores por defecto (idénticos al diseño
  aprobado), mapeo seguro del bloque Storefront, resolución de CTA, cliente HTTP
  con caché local y ETag condicional.
- `src/cms/usePaoHero.ts`: carga inicial sin parpadeo (caché local o respaldo
  estático), actualización desde Storefront y conservación de la última revisión
  publicada ante errores de red.
- `src/cms/PaoCmsPreview.tsx`: modo `?cmsPreview=1` que escucha el borrador del
  editor por `postMessage` y pinta el Hero real de Pao.
- `src/demo/DemoHero.tsx`: renderer único reutilizado por la página y la vista
  previa; acepta `content` y conserva la composición original.
- `vite.config.ts`: proxy local `/api` → `http://localhost:8090`.

En UNYX Commerce:

- `apps/frontend/src/modules/cms/preview/*`: registro de renderers, presets de
  dispositivo, escala proporcional y `PreviewWorkspace` (iframe + toolbar +
  zoom + vista ampliada). Pao se registra con `VITE_PAO_PREVIEW_URL` (por
  defecto `http://localhost:5174/demo?cmsPreview=1`).
- Se eliminó `PaoHeroPreviewFrame.tsx` y el antiguo `HeroPreview.tsx` para no
  mantener dos diseños ni código específico de Pao en el editor.

### Protocolo de vista previa

1. El editor envía `{ type: "unyx:preview:content", blocks, assets }` (bloques
   visibles ordenados) solo cuando el contenido cambia; nunca recarga el iframe
   por editar, hacer zoom, cambiar de dispositivo o contraer paneles.
2. Pao acepta mensajes solo desde orígenes permitidos
   (`VITE_UNYX_PREVIEW_ORIGINS`, por defecto `localhost:5173` y `localhost:8090`).
3. Pao responde `unyx:preview:ready` y el editor reenvía el borrador para evitar
   condiciones de carrera. Mantiene compatibilidad con `unyx:pao-hero-preview`
   / `unyx:pao-preview-ready`.
4. El iframe mantiene el viewport virtual del dispositivo (1440×900, 768×1024,
   390×844) y se escala visualmente con `transform`; sus `@media` reales se
   evalúan con esas dimensiones, por lo que la composición coincide con la
   página publicada.
5. Clics en el renderer envían `unyx:preview:section-click` con `blockId` y
   bloquean navegación/CTAs para no salir del editor.
   Detalle completo en `docs/PREVIEW_EDITOR_CMS.md`.

## 3. Rendimiento, caché y respaldo

- **Una petición por carga de página**: `fetchPublishedHero` deduplica
  peticiones concurrentes (incluido StrictMode).
- **ETag condicional**: el backend responde con `Cache-Control: public,
  max-age=0, must-revalidate` y `ETag` calculado sobre el JSON publicado. Pao
  envía `If-None-Match`; un `304 Not Modified` reutiliza el contenido local. Al
  publicar cambia el cuerpo/ETag y la siguiente carga obtiene la nueva versión
  sin recompilar.
- **Caché local**: `localStorage` con clave
  `unyx:pao:storefront:pao-barzallo:inicio:hero:v1`; el primer render usa la
  última revisión válida o, si no existe, el respaldo estático idéntico al
  diseño aprobado. No hay parpadeo a blanco ni estado vacío.
- **Respaldo ante fallos**: si la API no responde, se mantiene la última versión
  publicada en caché (o el respaldo estático); un borrador nunca llega a la
  caché ni al público.
- **Fallback de assets**: si el ID de imagen no existe en `page.assets` se usa
  `/pao/hero-cafe.jpg`; si el administrador elimina explícitamente la imagen
  (ID `null`) no se muestra imagen.
- **Imágenes**: el seed usa un WebP optimizado de 1600×816 (59 KB) con
  `loading="eager"` y `fetchpriority="high"`; el renderer conserva `PaoImage`
  para el respaldo local con `srcSet` optimizado; soporta `<picture>` con imagen
  móvil cuando se configure.
- **Responsive verificado**: a 390 px el Hero no presenta desbordamiento
  horizontal (`scrollWidth = clientWidth = 390`) y conserva título, descripción,
  CTA e imagen.

## 4. Variables de entorno

UNYX Commerce (`apps/frontend/.env.example` y `.env` local):

```dotenv
VITE_PAO_PREVIEW_URL=http://localhost:5174/demo?cmsPreview=1
```

Pao Barzallo (`.env.example` y `.env` local):

```dotenv
VITE_UNYX_API_URL=/api
VITE_UNYX_SITE_KEY=pao-barzallo
VITE_UNYX_PAGE_SLUG=inicio
VITE_UNYX_DEV_PROXY_TARGET=http://localhost:8090
VITE_UNYX_PREVIEW_ORIGINS=http://localhost:5173,http://localhost:8090
```

## 5. Cómo probar el flujo local

1. Levantar UNYX Commerce: `pnpm docker:up && pnpm migrate:local && pnpm seed:local`
   (o `pnpm dev` en el host con PostgreSQL local).
2. Levantar Pao Barzallo en `demos_unyx/.../paola_luxviajes_demo`: `pnpm dev`
   (puerto 5174).
3. Abrir `http://localhost:8090`, entrar como administrador de Pao Barzallo,
   seleccionar el sitio y abrir **Páginas → Inicio → Editar**.
4. Editar el Hero; la vista previa usa el renderer real de Pao. Guardar
   borrador: `/demo` no cambia. Publicar: recargar `/demo` muestra la nueva
   versión sin recompilar. Restaurar la versión anterior desde Historial y
   publicar: `/demo` vuelve al contenido previo.

## 6. Pruebas

- Pao (`pnpm test` en el proyecto): 11 pruebas (mapeo Storefront, URLs, assets,
  CTA, visibilidad, estrella, título, render `DemoHero`, ETag/304, deduplicación
  y 404).
- UNYX backend: 38 pruebas; frontend: 8 pruebas.
- Validación funcional E2E real ejecutada con Docker, API y navegador headless:
  ver `docs/VALIDACION_CMS_HERO_PAO.md` y `docs/evidence/`.

## 7. Límites vigentes

- Solo el Hero está conectado; el resto de secciones siguen con datos estáticos.
- El editor admite otras secciones en el registro, pero todavía no existen
  renderers/inspectores para ellas.
- La web de producción de Pao Barzallo no fue modificada ni conectada.
- No se implementaron carrito, pagos ni reservas.

## 8. Fase 8 — Reservas reales de Pao (2026-12-30)
- Los botones “Agenda ya” de asesorías y visas abren `BookingModal` conectado a `/api/v1/storefront/sites/pao-barzallo/bookings/*`; el modal consulta servicio/precio/duración desde Productos, disponibilidad real con zona horaria, crea `BookingHold`, valida preguntas/formulario y genera pedido de reserva.
- Nuevas rutas Pao: `/checkout/reserva` (pago Sandbox cuando existe método habilitado o aviso de pago pendiente) y `/checkout/reserva/confirmacion` (estado verificado, enlace autorizado e invitación `.ics`).
- `AccountAdvisoriesPage` y `ReservationManageModal` usan reservas reales (`GET /bookings/mine`, reprogramación/cancelación según política, descarga ICS, enlace de reunión privado); se eliminó el contenido demo de reservas.
- `AccountProfilePage` usa la API real del portal (`getPortalAccount`, `updatePortalProfile`, `changePortalPassword`) y el formulario de cambio de contraseña; se eliminaron campos/datos demo engañosos.
- El cliente de API (`src/commerce/bookingApi.ts`) centraliza reservas, pagos Sandbox y almacenamiento temporal del checkout. `PaoCatalogProvider` excluye de la landing los productos `attributes.devTest=true` para que el servicio ficticio de validación no altere el diseño público.
- Los servicios reales de Pao sin configuración completa (por ejemplo configuración tributaria pendiente o visas sin precio/duración) muestran un mensaje claro de indisponibilidad y no generan reservas comerciales; los horarios/políticas de prueba están marcados como datos de desarrollo.
- Confirmación: los correos y enlaces se validan en servidor; `BookingModal` no afirma confirmación hasta recibir estado `CONFIRMED`/`RESCHEDULED` desde el backend. La Fase 7C (pasarela real) sigue pendiente.
