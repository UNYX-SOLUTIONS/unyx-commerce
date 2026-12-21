# Vista previa fiel del editor CMS

Fecha: 2026-12-21  
Alcance: editor visual global del CMS de UNYX Commerce (no exclusivo de Pao
Barzallo). Sin cambios al diseño de la página pública, al flujo de guardado y
publicación, a la base de datos ni al aislamiento multicliente.

## 1. Causa del problema detectado

La vista previa anterior insertaba un `<iframe>` cuyo ancho real era el del
panel central del editor (~430 px en escritorio). El Hero de Pao Barzallo define
su composición de dos columnas en `demo.css` con
`@media (min-width: 1024px)` (`.pao-hero-content { margin-left: 61% }`). Al
tener un viewport interno menor a 1024 px, el renderer activaba el layout
responsive apilado (texto sobre la fotografía) aunque la UI del editor mostrara
«Escritorio».

**Solución**: el iframe ahora tiene siempre el viewport lógico exacto del
dispositivo (por ejemplo 1440 × 900 para escritorio) independientemente del ancho
del panel; la adaptación al espacio disponible se hace con
`transform: scale(...)` sobre un contenedor medido con `ResizeObserver`. La
escala visual no cambia el viewport lógico, por lo que los `@media` y
breakpoints internos del sitio se evalúan con las dimensiones reales.

## 2. Arquitectura reutilizable

Módulo: `apps/frontend/src/modules/cms/preview/`.

| Archivo | Responsabilidad |
|---|---|
| `devices.ts` | Presets virtuales reutilizables: Escritorio 1440×900, Tablet 768×1024, Móvil 390×844. Cada renderer puede sobrescribir dimensiones concretas (`devices`) sin duplicar el resto. |
| `scale.ts` | Cálculo puro de escala fit (`min(anchoDisp/width, altoDisp/height, 1)`), límites 10%–200%, pasos de zoom ×1.25 y formato de porcentaje. |
| `renderers.ts` | Registro de renderers por sitio/cliente (`SitePreviewRenderer`: claves, URL de preview, fondo, overrides de dispositivos, sandbox). Pao Barzallo usa `VITE_PAO_PREVIEW_URL` (`http://localhost:5174/demo?cmsPreview=1`). Futuros clientes solo agregan su entrada apuntando a su propio frontend. |
| `PreviewToolbar.tsx` | Selector Escritorio/Tablet/Móvil, dimensiones + zoom aplicado, reducir/aumentar zoom, ajustar al espacio (por defecto), abrir/cerrar vista ampliada. |
| `PreviewWorkspace.tsx` | Mide el espacio disponible, calcula la escala proporcional, mantiene un único iframe estable (sin recargarlo al cambiar zoom/dispositivo), aplica `sandbox="allow-scripts allow-same-origin"` y gestiona `postMessage` validando `event.source` y `event.origin`. |

Se eliminó `PaoHeroPreviewFrame.tsx` (específico de Pao) para que el editor
dependa solo del registro genérico.

## 3. Contrato postMessage

El renderer debe registrar su origen permitido y hablar este protocolo:

- Editor → renderer:
  `{ type: "unyx:preview:content", blocks: CmsBlock[], assets: Record<string, MediaAssetDto> }`.
  Los bloques van ordenados por `position` y solo incluyen secciones visibles.
  Se envía únicamente si el contenido serializado cambió; nunca se recarga el
  iframe al editar un campo, cambiar de dispositivo, hacer zoom o contraer
  paneles.
- Renderer → editor:
  - `{ type: "unyx:preview:ready" }` (el editor reenvía el contenido para evitar
    condiciones de carrera).
  - `{ type: "unyx:preview:section-click", blockId }` (selección de sección).
- Orígenes: el editor valida que el mensaje provenga de
  `iframe.contentWindow` y del origen exacto de `previewUrl`; Pao valida el
  origen del editor contra `VITE_UNYX_PREVIEW_ORIGINS` (por defecto
  `localhost:5173` y `localhost:8090`). El editor conserva y reenvía el origen
  permitido en los mensajes de vuelta.
- Compatibilidad: Pao sigue aceptando el mensaje legado
  `unyx:pao-hero-preview` y el editor antiguo `unyx:pao-preview-ready` durante
  la transición.

### Renderer de Pao Barzallo

- `PaoCmsPreview.tsx` mapea la lista ordenada de bloques con
  `mapPreviewBlocks()` y pinta cada Hero con el `DemoHero` real (sin duplicar
  diseño).
- Los clics dentro del preview se capturan (`onClickCapture`/`onSubmitCapture`):
  se hace `preventDefault`/`stopPropagation`, se identifica la sección por
  `data-unyx-section-id` y se envía `unyx:preview:section-click` al editor. Los
  enlaces, CTAs y botones no navegan ni ejecutan operaciones comerciales.
- Las animaciones, tipografías y estilos originales no se modificaron.

## 4. Controles y experiencia del editor

- **Tres columnas** conservadas: secciones / vista previa / propiedades. Ambos
  paneles laterales se pueden contraer y expandir (persistiendo el estado del
  editor, la selección y los cambios locales); el botón de expandir está
  disponible también en anchos menores.
- **Toolbar de vista previa**: dispositivos, dimensiones del dispositivo
  seleccionado, porcentaje de zoom aplicado, reducir zoom, aumentar zoom,
  ajustar al espacio disponible (modo por defecto) y abrir vista previa
  ampliada.
- **Vista ampliada**: reutiliza `Modal` (nuevo tamaño `screen`) con el mismo
  `PreviewWorkspace` y estado compartido de dispositivo/zoom; el escenario tiene
  scroll propio y el iframe conserva su viewport virtual. Al cerrar, el editor
  mantiene los cambios y la selección.
- **Selección desde preview**: clic en una sección del renderer actualiza la
  sección seleccionada y el inspector derecho.
- El preview refleja en vivo textos, imágenes, colores, botones/destinos,
  visibilidad, encuadre, degradados y orden de secciones. Los cambios siguen
  siendo borrador local hasta guardar/publicar; no afectan la versión pública.

## 5. Pruebas y criterios de aceptación

Automatizadas:
- `preview/scale.test.ts` (UNYX frontend): presets, overrides, fit, límites y
  pasos de zoom.
- `paoHero.test.ts` (Pao): mapeo ordenado de bloques de preview, exclusión de
  ocultas/desconocidas.
- Suites: backend **44**, frontend UNYX **17**, Pao **12**; `lint`, `type-check`
  y `build` sin errores.

Funcionales reales (Docker local + Edge headless/CDP):

| Criterio | Resultado |
|---|---|
| Escritorio 1440×900 en preview | `innerWidth=1440`, contenido a la derecha (`contentLeft≈878px`), foto a la izquierda; coincide con público (`contentLeft≈873px`, diferencia por scrollbar) |
| Tablet 768×1024 y móvil 390×844 | Viewport lógico exacto y composición responsive idéntica al público (`marginLeft=0px`, tipografía equivalente) |
| Zoom no altera breakpoints | 29% → 37% → fit sin cambiar `innerWidth` ni layout interno |
| Cambios en vivo sin recargar | Texto, estrella y visibilidad actualizados preservando marcador JS del iframe |
| Cambio de dispositivo | Conserva cambios locales, selección y estado del iframe |
| Paneles contraíbles | Sin afectar el layout interno ni desbordamientos horizontales |
| Vista ampliada | Iframe con viewport virtual, zoom, scroll y cierre conservando estado |
| Selección y navegación | Clic selecciona la sección; CTA bloqueado sin navegación ni recarga |
| Borradores privados / historial | Versión pública intacta durante todas las pruebas; historial disponible |
| Aislamiento multicliente | Admin de `validacion-dos` recibe `403` sobre Pao |
| Texto original del Hero | Intacto al finalizar: `La experiencia te acompaña en esta nueva aventura.` |

Capturas de evidencia (público local vs preview del editor):

- `docs/evidence/preview-public-desktop.png` / `preview-editor-desktop.png`
- `docs/evidence/preview-public-tablet.png` / `preview-editor-tablet.png`
- `docs/evidence/preview-public-mobile.png` / `preview-editor-mobile.png`
- `docs/evidence/preview-expanded.png`

## 6. Archivos modificados

- UNYX Commerce:
  - `apps/frontend/src/modules/cms/preview/*` (nuevo módulo)
  - `EditorPage.tsx`, `HeroInspector.tsx`, `components/common/Modal.tsx`,
    `components/common/StatusBadge.tsx` (estados previos de publicación)
  - eliminado `modules/cms/components/PaoHeroPreviewFrame.tsx`
- Pao Barzallo (solo renderer de preview):
  - `src/cms/PaoCmsPreview.tsx`, `src/cms/paoHero.ts`,
    `src/cms/paoHero.test.ts`
- Documentación: este documento, `CMS_ARQUITECTURA_Y_API.md`,
  `INTEGRACION_STOREFRONT_PAO.md`, `BACKLOG.md`, `README.md` y documento maestro.

## Fase 4 — landing completa
El editor muestra las 6 secciones reales de Inicio (hero, wordsBar, about, advisory, shop, newsletter), con header/footer globales publicados en la vista previa y renderer Pao completo. Ver `docs/VALIDACION_CMS_COMPLETO_PAO.md`.
