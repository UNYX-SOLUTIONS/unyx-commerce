# Publicación directa desde el editor CMS

Fecha: 2026-12-21  
Alcance: optimización global del flujo de guardado/publicación del editor de
páginas CMS (no exclusiva del Hero de Pao). Sin migración de base de datos, sin
cambios al diseño público ni a la arquitectura multicliente.

## 1. Nuevo comportamiento

- **Publicar directamente**: el botón **Publicar** ya no exige pulsar antes
  *Guardar borrador*. Al confirmar el modal, el backend valida y guarda los
  cambios locales y publica en una sola operación transaccional.
- **Modal reutilizado (`Modal` de UNYX Commerce)**:
  - Título: `Publicar cambios`.
  - Mensaje: `¿Estás seguro de que deseas publicar los cambios?`.
  - Descripción: `Los cambios realizados se guardarán automáticamente y estarán
    disponibles en tu sitio web.`
  - Texto secundario: `Podrás recuperar una versión anterior desde el
    historial.`
  - Botones: `Cancelar` y `Publicar ahora` (icono `Send` y variante `success`
    verde existente).
- **Guardar borrador sigue disponible** de forma independiente para guardar
  cambios sin afectar el sitio público. Solo se habilita cuando hay cambios
  locales.
- Al publicar correctamente se muestra la notificación exacta
  `Los cambios se han publicado correctamente`.
- Si no hay cambios locales ni cambios sin publicar, **Publicar** queda
  deshabilitado.

## 2. Lógica backend (transaccional)

`POST /api/v1/admin/pages/:id/publish?siteId=&tenantId=`

Body opcional (`pagePublishSchema`, estricto):

```json
{
  "title": "Inicio",
  "blocks": [ /* secciones validadas por el registro */ ],
  "expectedDraftRevisionId": "cmx..."
}
```

- Si vienen `blocks`, se validan con Zod (incluidos `decorativeStar`, colores,
  CTA, etc.) y se comprueban referencias multimedia/páginas del mismo tenant/site
  antes de abrir la transacción.
- Dentro de una transacción `Serializable`:
  1. Se relee la página del scope tenant/site.
  2. Se verifica `expectedDraftRevisionId`; si otro administrador cambió el
     borrador se responde `409 PAGE_VERSION_CONFLICT` sin tocar nada.
  3. Si hay `blocks` y difieren del borrador actual (comparación canónica
     estable), se crea una nueva `PageRevision` inmutable. Si coinciden con el
     borrador guardado, **se reutiliza** sin duplicar.
  4. Si no vienen `blocks`, se publica exactamente la revisión de borrador
     existente.
  5. Se actualizan `status=PUBLISHED`, `draftRevisionId=publishedRevisionId`,
     título, `publishedAt` y `updatedAt`; se conserva el historial.
  6. Si la página ya está publicada con la misma revisión, la operación es
     idempotente: no crea revisiones ni modifica `publishedAt`.
- `PUT /api/v1/admin/pages/:id/draft` también acepta
  `expectedDraftRevisionId` para detectar conflictos de edición concurrente.
- Errores de validación (`400 VALIDATION_ERROR` con `details[]`,
  `INVALID_MEDIA_REFERENCE`, `INVALID_PAGE_REFERENCE`) y conflictos (`409`)
  dejan intactas la versión pública anterior y las modificaciones locales.
- El Storefront mantiene su contrato; al publicar cambia el JSON publicado y por
  tanto el `ETag` (las peticiones con el ETag anterior reciben la nueva versión;
  el nuevo ETag responde `304`).

## 3. Lógica frontend (editor)

Archivo principal: `apps/frontend/src/modules/cms/pages/EditorPage.tsx`.

- Validación local con `pageDraftSchema` y mensajes legibles por campo/sección
  (`utils/pageValidation.ts`); los errores se muestran en un `InfoBadge` y en el
  modal. `getApiErrorMessage` añade los `details` de validación del backend.
- Estados visibles con `StatusBadge` y botones:
  - `Cambios sin guardar`: hay ediciones locales (`dirty`).
  - `Cambios sin publicar`: borrador guardado distinto de la revisión publicada.
  - `Publicado`: estado de la página.
  - `Guardando borrador…` y `Publicando cambios…`: operaciones en curso.
- Durante `Guardando`/`Publicando` un `fieldset disabled` bloquea título,
  secciones, inspector, subida y restauración; los botones de acción se
  deshabilitan y refs de guardado/publicación (`useRef`) impiden solicitudes
  duplicadas por doble clic.
- Cancelar el modal solo lo cierra: conserva título, secciones, cambios locales
  y estado `dirty`; no llama al backend.
- Ante error de publicación no se aplica la respuesta ni se limpian los cambios
  locales; el error queda visible en el modal y en notificación.
- El payload de publicación envía `expectedDraftRevisionId` siempre y solo
  incluye `title`/`blocks` cuando hay cambios locales (si no, publica la
  revisión de borrador existente sin duplicarla).

## 4. Archivos modificados

- `packages/shared-schemas/src/index.ts`: `pageDraftSchema.expectedDraftRevisionId`,
  `pagePublishSchema`, tipo `PagePublishInput`.
- `apps/backend/src/modules/cms/pages.service.ts`: publicación transaccional
  directa, reutilización de revisions, idempotencia, conflictos y validaciones.
- `apps/backend/src/modules/cms/pages.controller.ts`: parseo del body opcional.
- `apps/frontend/src/modules/cms/services/cmsService.ts`: `publishPage` con
  payload opcional.
- `apps/frontend/src/modules/cms/pages/EditorPage.tsx`: modal, estados, bloqueo,
  validación, publicación directa y manejo de errores.
- `apps/frontend/src/modules/cms/utils/pageValidation.ts` (+ test) y
  `apps/frontend/src/utils/apiError.ts`.
- `apps/frontend/src/components/common/StatusBadge.tsx`: estilos de los nuevos
  estados.
- Tests backend y documentación.

## 5. Validaciones ejecutadas

### Automatizadas

- `pnpm lint`, `pnpm type-check`, `pnpm build` (UNYX) sin errores.
- `pnpm test`: backend **44** pruebas, frontend UNYX **12** pruebas; Pao
  Barzallo **11** pruebas (sin cambios en su frontend).
- Nuevas pruebas backend: publicación directa con cambios locales, reutilización
  de borrador guardado, idempotencia, conflicto de versión en guardado y
  publicación, referencias inválidas sin modificar la página y transacción
  `Serializable`.
- Nuevas pruebas frontend: validación por campo/sección y mensajes de error.

### Funcionales reales (Docker local, volúmenes preservados)

Suite API contra `http://localhost:8090/api` + Pao `/demo` headless:

- Publicar directamente sin guardar previamente: nueva versión, `publishedAt`
  actualizado, historial +1, Storefront y ETag actualizados, Pao `/demo` muestra
  la nueva descripción sin recompilar.
- Guardar solo borrador: Storefront y ETag sin cambios.
- Publicar borrador existente: reutiliza la revisión (historial sin duplicados).
- Segunda publicación de la misma revisión: idempotente, sin nueva revisión ni
  cambio de `publishedAt`.
- Conflicto de versiones: administrador B guarda y administrador A intenta
  publicar/guardar con revisión obsoleta → `409 PAGE_VERSION_CONFLICT`; versión
  pública intacta.
- Validación: título vacío → `400 VALIDATION_ERROR` con detalle de campos; imagen
  inexistente → `400 INVALID_MEDIA_REFERENCE`; versión pública y borrador
  intactos.
- Aislamiento multicliente: admin de `validacion-dos` recibe `403` al acceder a
  Pao Barzallo.
- Restauración: tras las pruebas se publicó nuevamente el texto original del
  Hero de Pao: `La experiencia te acompaña en esta nueva aventura.` (verificado
  en Storefront y en `/demo`).

Suite UI en navegador headless (Edge + CDP) sobre el editor real:

- Estado inicial publicado: borrador sin cambios, *Publicar* y *Guardar
  borrador* deshabilitados.
- Edición local: aparece `Cambios sin guardar`.
- Modal con todos los textos y botones requeridos; evidencia
  `docs/evidence/publish-modal.png`.
- Cancelar conserva la descripción editada, no crea revisiones ni modifica el
  borrador guardado.
- Error de validación visible en el modal (`Título de la página`), sin crear
  revisiones.
- *Publicar ahora* con doble clic: una sola revisión creada, notificación
  `Los cambios se han publicado correctamente`, Storefront actualizado,
  `Publicar` vuelve a deshabilitarse; evidencia
  `docs/evidence/publish-success.png`.
- Texto original confirmado en Storefront al finalizar: versión 14,
  `La experiencia te acompaña en esta nueva aventura.`

No se ejecutó `docker compose down -v`; la base de datos, contenidos, imágenes,
configuraciones e historial previos se mantuvieron (el flujo solo añadió
revisiones al historial de `inicio`).
