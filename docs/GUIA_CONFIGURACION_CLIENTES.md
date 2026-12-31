# Guía del asistente de configuración de clientes

> **Actualización Fase 9B (2026-12-31):** el asistente ahora distingue **A) Incorporación de un nuevo cliente y sitio** (se realiza en Clientes → Nuevo cliente / Gestionar → Nuevo sitio) de **B) Configuración funcional de un sitio existente** (este checklist de 17 controles). Sin clientes muestra estado vacío **Crear primer cliente**; cliente sin sitios muestra **Crear primer sitio**; al crear el sitio se selecciona automáticamente y se abre este asistente. El mensaje genérico que mencionaba solo CMS fue corregido. La respuesta incluye `modules` y `moduleConfigSource`; los controles de módulos deshabilitados se marcan `NOT_APPLICABLE` con detalle del módulo requerido. Ver `docs/GESTION_CLIENTES_MULTITENANT.md` y `docs/APROVISIONAMIENTO_NUEVOS_CLIENTES.md`.

## 1. Propósito

Checklist reutilizable para cualquier cliente o sitio de UNYX Commerce. No usa indicadores manuales ni datos simulados: cada estado se calcula en el servidor a partir de la configuración real de la base de datos.

- **API:** `GET /api/v1/admin/setup/checklist?siteId=...` (requiere JWT administrativo y permiso `cms:read`; scope validado por `resolveSiteScope`).
- **UI:** `/configuracion-inicial` (sidebar: “Asistente de configuración”).
- **Código:** `apps/backend/src/modules/setup/setup.service.ts`, `apps/frontend/src/modules/configuracion/pages/SetupAssistantPage.tsx`.

## 2. Estados

| Estado | Significado |
|---|---|
| `COMPLETED` | Requisito cumplido con datos reales publicados/activos |
| `PENDING` | Aún no existe configuración del requisito |
| `ATTENTION` | Existe configuración pero está incompleta, despublicada, en pruebas o con datos pendientes |
| `NOT_APPLICABLE` | El requisito no aplica al modelo de negocio actual |

Cada elemento incluye `detail` con evidencia legible y `route` al módulo correspondiente. El resumen muestra completados, pendientes, requieren atención, no aplican, porcentaje y estado general.

## 3. Adaptación por modelo de negocio y módulos

Los módulos se configuran por sitio desde Clientes → Gestionar (perfiles `INFORMATIONAL`, `DIGITAL_STORE`, `PHYSICAL_STORE`, `SERVICES`, `BOOKINGS`, `MIXED`, `CUSTOM`). El backend bloquea con `403 MODULE_DISABLED` las operaciones de módulos apagados, tanto administrativas como Storefront; la navegación y las rutas del frontend también se filtran/bloquean.

Mapeo de no aplicables cuando el módulo está deshabilitado: CMS → identidad visual, dominio, páginas, menús, contacto, políticas; CATALOG → productos, categorías, impuestos; DIGITAL_PRODUCTS → archivos digitales; PAYMENTS → métodos de pago; NOTIFICATIONS → correo y plantillas; SERVICES/BOOKINGS → servicios, profesionales y disponibilidad. Los sitios existentes sin configuración explícita conservan compatibilidad total (`moduleConfigSource: "legacy"`).

Además, el asistente detecta el modelo a partir de productos y configuración de reservas:

- `DIGITAL_STORE`: existen productos digitales.
- `PHYSICAL_STORE`: existen productos físicos.
- `SERVICES`: existen productos de servicio o configuración de reservas.
- `BOOKINGS`: existen productos/configuraciones `BOOKABLE_SERVICE`.
- `MIXED`: más de un modelo.
- `GENERAL`: sin productos todavía.

Ejemplos de adaptación:

- Sin productos digitales → **Archivos digitales = No aplica**.
- Sin productos reservables → **Servicios, Profesionales y Disponibilidad = No aplica**.
- Sin productos → **Categorías = No aplica**; al crear el primer producto pasa a Pendiente/Requiere atención.

## 4. Controles calculados (17)

| # | Elemento | Cálculo real | Módulo |
|---|---|---|---|
| 1 | Información de empresa | `Tenant.name`, `Tenant.contactEmail`, `Site.name` | `/configuracion` |
| 2 | Identidad visual | Tema con revisión publicada y logotipo/versión configurada | `/sitio-web/identidad-visual` |
| 3 | Dominio y sitio web | `Site.domain` presente y `Site.status = ACTIVE` | `/configuracion` |
| 4 | Páginas publicadas | Página `inicio` publicada, revisiones publicadas y ausencia de borradores sin publicar | `/sitio-web/paginas` |
| 5 | Menús | Menús `HEADER` y `FOOTER` con enlaces visibles | `/sitio-web/menus` |
| 6 | Información de contacto | Global `FOOTER` publicado con `contactEmail` | `/sitio-web/globales` |
| 7 | Productos | Productos publicados vs total | `/comercio/productos` |
| 8 | Categorías | Categorías creadas y productos publicados clasificados | `/comercio/categorias` |
| 9 | Impuestos | `computeTax` sin incidencia en productos con precio | `/comercio/productos` |
| 10 | Archivos digitales | Productos `DIGITAL` con `DigitalAsset` activo | `/comercio/productos` |
| 11 | Métodos de pago | Configuración producción habilitada/validada; si solo existe Sandbox → Requiere atención | `/comercio/pagos` |
| 12 | Correo electrónico | `MailTransportConfig` habilitado con host/fromEmail/siteUrl; Sandbox-only → Requiere atención | `/gestion/notificaciones` |
| 13 | Plantillas de notificaciones | Todas las claves de `DEFAULT_TEMPLATES` publicadas | `/gestion/notificaciones` |
| 14 | Servicios | Productos reservables configurados y `computeServiceCompleteness.complete` | `/reservas/servicios` |
| 15 | Profesionales y recursos | Recursos activos | `/reservas/disponibilidad` |
| 16 | Disponibilidad | Horarios activos con reglas válidas | `/reservas/disponibilidad` |
| 17 | Políticas y condiciones | Páginas legales publicadas y políticas de cancelación/reprogramación en servicios | `/sitio-web/paginas` o `/reservas/servicios` |

## 5. Uso operativo sugerido

1. Ingresar como administrador del sitio y abrir **Asistente de configuración**.
2. Revisar primero los elementos con **Requiere atención**.
3. Usar “Ir al módulo” en cada tarjeta para corregir y volver a pulsar **Recalcular**.
4. No considerar el sitio listo mientras existan pendientes o atención en pagos/correo/impuestos/datos legales; en desarrollo los indicadores de Sandbox se muestran explícitamente como pruebas.

## 6. Validación

- Pruebas de integración `tests/phase81.integration.test.ts`: checklist vacío, con producto digital/categoría/impuesto, estados no aplicables y aislamiento entre tenants.
- Capturas: `docs/evidence/phase8_1/admin-asistente-configuracion.png` y `admin-asistente-mobile.png`.
- En el sitio Pao real el asistente señala correctamente configuración tributaria pendiente de productos reales, pagos solo Sandbox y correo Sandbox; no oculta esos pendientes.
