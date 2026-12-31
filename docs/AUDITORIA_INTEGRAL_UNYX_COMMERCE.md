# Auditoría integral UNYX Commerce — Fase 8.1

**Fecha:** 2026-12-30  
**Base auditada:** documento maestro v0.11, código backend/frontend, Storefront Pao Barzallo, infraestructura Docker, scripts y pruebas.  
**Resultado:** los hallazgos **críticos y altos fueron corregidos** dentro del alcance de la fase. Las validaciones que requieren Docker real o proveedores externos quedan declaradas como pendientes y bloquean declarar producción lista.

## 1. Metodología

Se revisaron módulos implementados (CMS, comercio, pagos, entrega digital, notificaciones, reservas, portal), se ejecutaron pruebas unitarias/de integración contra PostgreSQL real, pruebas E2E reales con Playwright/Chromium contra los servidores locales, Mailpit real, revisión de scopes/tokens/permisos y revisión de Docker/Compose/scripts. Los problemas encontrados se corrigieron y se volvieron a validar.

## 2. Estado funcional por módulo

| Módulo | Estado | Observaciones |
|---|---|---|
| CMS / editor visual / páginas / menús / globales / tema | **Operativo consolidado** | Preview por página con componentes reales, ETag/caché, publicación, historial y restauración verificados en Flujo A |
| Catálogo / productos / categorías / clientes | **Operativo** | Productos digitales y reservables comparten fuente comercial; productos `devTest` ocultos de la landing salvo `?devTest=1` |
| Carrito / checkout / pedidos | **Operativo** | Flujo digital E2E con pago Sandbox, entrega y descarga segura |
| Motor de pagos Sandbox | **Operativo en pruebas; producción pendiente** | Fase 7C pendiente de pasarela real; Sandbox local firmado y simulador documentado |
| Entrega digital / descargas seguras | **Operativo** | Grants, tokens, límites, correo y portal validados; Flujo B |
| Notificaciones / plantillas / worker | **Operativo consolidado** | Plantillas de reservas y comercio, reintentos, diagnóstico y leases revisados |
| Reservas / disponibilidad / calendario | **Operativo consolidado** | Concurrencia unificada Booking+Hold en PostgreSQL real; E2E Flujo C |
| Portal Pao (pedidos, guías, asesorías, perfil) | **Operativo consolidado** | Páginas demo duplicadas eliminadas; perfil y contraseña reales; Flujos B/C/E |
| Asistente de configuración | **Implementado** | 17 controles reales, adaptable a modelo de negocio; documentado en `GUIA_CONFIGURACION_CLIENTES.md` |
| Docker/VPS | **Preparado, no validado en Docker** | Sin daemon Docker en esta máquina; ver `DESPLIEGUE_DOCKER_VPS.md` |
| Respaldos/restauración | **Scripts preparados + prueba local aislada** | pg_dump/restore vía Docker pendiente de validar en host con Docker; restauración lógica local verificada |

## 3. Hallazgos clasificados y correcciones

### Críticos (corregidos)

| ID | Hallazgo | Evidencia | Corrección | Verificación |
|---|---|---|---|---|
| C-01 | Las restricciones de exclusión estaban separadas por tabla (`Booking` y `BookingHold`); podían coexistir un hold activo y una reserva confirmada sobre el mismo recurso/rango. | Migración Fase 8 original: dos constraints independientes | Tabla unificada `BookingOccupancy` con `EXCLUDE USING gist` única + triggers `sync_booking_occupancy` / `sync_hold_occupancy`; backfill de activos; cascada de recurso corregida | Pruebas concurrentes reales: dos holds, hold vs reserva, reprogramación vs nueva reserva, admin vs pública, expiración vs pago; todas pasan (`bookings.integration.test.ts`). E2E Flujo C |
| C-02 | Scope de API administrativa aceptaba tokens de comprador si compartían secreto y no exigía audiencia admin; el token legacy de comprador no validaba cuenta activa/versión de sesión. | `middleware/auth.ts`, `commerce.orders.service.ts` | `signToken` emite `aud=admin`; `requireAuth` rechaza audiencia distinta; tokens de comprador incluyen `sv`; API storefront verifica cliente `ACTIVE` y `sessionVersion` | Flujo F: token de comprador en admin → 401; token admin en portal → 401; sesiones invalidadas al cambiar contraseña (Flujo E) |

### Altos (corregidos)

| ID | Hallazgo | Corrección | Verificación |
|---|---|---|---|
| H-01 | Preview CMS enviaba solo bloques/assets sin página; `PaoCmsPreview` renderizaba únicamente bloques de landing. Páginas internas/legales no tenían preview real por página. | `PreviewWorkspace` envía `page {slug,title,kind}`; `PaoCmsPreview` renderiza landing, páginas internas reales (`AboutPage`, `ShopPage`, `AdvisoryPage`) y `DemoLegalPage` con datos del borrador; editor/listado muestran badge Landing/Interna/Legal. | E2E Flujo A: preview real y cambio visible antes de guardar; guardar no publica; publicar actualiza sitio; ETag 304; restauración |
| H-02 | Páginas internas de Pao (`sobre-mi`, `shop`, `asesorias`) usaban títulos/descripciones estáticos que sobrescribían/sustituían el CMS `pageIntro`; textos demo desactualizados. | Se conectaron a CMS con `mapPaoPageIntro` + `usePaoPage` (ETag/caché local); fallback solo si no hay contenido publicado; notas/CTAs/imagen desde CMS. | E2E Flujo A + revisión visual |
| H-03 | Flujo digital Pao no permitía pagar ni entregar tras checkout; `ConfirmationPage` no tenía pago Sandbox; `AccountOrdersPage`/`AccountGuidesPage`/`AccountOverviewPage` contenían datos demo duplicados. | `ConfirmationPage` con pago Sandbox, polling de estado, entrega y enlace a descargas; `AccountOrdersPage` y `OrderDetailModal` reales; eliminadas páginas demo duplicadas; `AuthModal` sin textos demo ni simulación de enlace expirado. | E2E Flujo B: compra → pago → entrega → correo → PDF seguro → Mis descargas |
| H-04 | “Comprar ahora” navegaba a checkout antes de que la API de carrito terminara; podía generar checkout vacío/erróneo. | `addToCart` devuelve promesa; `ProductPage` espera éxito antes de abrir carrito/navegar. | E2E Flujo B |
| H-05 | `adminScope` de notificaciones no verificaba que `siteId` perteneciera al tenant del administrador. | Reemplazado por `resolveSiteScope`; responde 403 `FORBIDDEN_TENANT` en cruce de sitio/tenant. | Flujo F: `/admin/notifications/templates?siteId=tenantB` → 403 |
| H-06 | Eliminar un tenant con reservas activas fallaba por FK `BookingOccupancy_resourceId_fkey` (Restrict). | FK de recurso en `BookingOccupancy` cambiada a `ON DELETE CASCADE` (migración `phase8_1_occupancy_cascade`). | Limpieza de fixture tenant B y pruebas de integración |
| H-07 | No existía asistente de configuración por cliente ni diagnóstico administrativo de worker. | Endpoints y UI de checklist real + diagnóstico/retry de fallidos; redacción de secretos y enmascarado de correos. | Pruebas `phase81.integration.test.ts`; capturas `admin-asistente-*`, `e2e-flow-d-admin-diagnostico.png` |
| H-08 | Docker/Compose mezclaba desarrollo y producción (Mailpit siempre activo, PostgreSQL publicado, sin límites/logs/healthcheck de worker, backend root, secretos de producción sin validación estricta). | Compose base productivo + override dev; PostgreSQL sin puertos públicos; Mailpit/Sandbox solo dev; healthchecks, límites, logs, redes, labels Traefik, usuario no-root, cabeceras nginx, validación de entorno productivo, ejemplos de entornos separados. | `docker compose config` pendiente (sin Docker); validación estática de archivos y `pnpm` build/lint/test |

### Medios (corregidos o mitigados)

| ID | Hallazgo | Acción |
|---|---|---|
| M-01 | Páginas de reservas usaban `window.confirm` mientras el resto del panel usaba modales. | Componente compartido `ConfirmDialog` y reemplazo en Servicios, Disponibilidad y Calendario. |
| M-02 | Texto de ProductEditor indicaba que Servicios era “módulo futuro”. | Actualizado a Reservas → Servicios. |
| M-03 | Etiqueta de impuesto en editor de servicios mostraba “Configurado” con configuración incompleta. | Corregida a Configurado/Incompleto/No gravado/Sin configurar según datos reales. |
| M-04 | Páginas legales internas no usaban caché ETag. | `usePaoPage` con ETag + `If-None-Match` + caché local para páginas internas y legales. |
| M-05 | Backend Docker sin usuario no-root; nginx sin cabeceras de seguridad/caché de assets. | Dockerfile con `USER node` y directorios `/data`; nginx con cabeceras, gzip y cache inmutable de assets. |
| M-06 | `restore-backup.sh`/`backup-full.sh` no cubrían multimedia/privados/verificación/restauración aislada. | Scripts completos + `verify-backup.sh` + `restore-backup.sh` + `migrate.sh` con confirmación y respaldo previo. |
| M-07 | `.gitignore` con entradas duplicadas de respaldos tras la preparación. | Normalizado. |
| M-08 | `docker-compose` sin `BOOKING_HOLD_TTL_MINUTES` ni SMTP productivo por defecto seguro. | Variable añadida y defaults productivos sin Mailpit/Sandbox. |

### Bajos / deuda técnica declarada

- Los productos reales de Pao mantienen su configuración comercial/tributaria existente (no se sobrescribió); mientras siga incompleta, los servicios aparecen incompletos y no aceptan reservas. No se inventaron precios/impuestos/horarios.
- El servicio/producto ficticio de validación (`Asesoría de prueba (desarrollo)`, `Guía de prueba (desarrollo)`) está marcado `devTest` y oculto de landing/catálogo salvo `?devTest=1`; debe permanecer fuera de producción.
- El límite local de login se elevó solo en `apps/backend/.env` local para pruebas masivas; no se cambió el valor por defecto del repositorio.
- Faltan aún: pasarela real (Fase 7C), SMTP productivo real, proveedores externos de reunión, calendarios bidireccionales, reembolsos reales, capacidad >1, carritos mixtos, expedientes migratorios y validación Docker real.
- La rama `AccountOverviewPage/AccountGuidesPage` demo fue eliminada; los archivos de datos de Pao que no participan en flujos reales permanecen solo como fallback editorial aprobado.

## 4. Dependencias específicas de Pao y datos estáticos

- El motor de reservas, asistente, diagnóstico, seguridad y comercio son genéricos por tenant/sitio. Pao solo aparece en seed/configuración del sitio piloto y en su frontend externo.
- Los textos estáticos de Pao que actuaban como contenido editorial de páginas internas fueron reemplazados por contenido CMS con fallback; la landing aprobada conserva su diseño y sus componentes reales.
- El contenido demo de cuentas (descargas, pedidos, perfil, notas de demostración) fue eliminado o conectado a API real.

## 5. Conclusión de auditoría

No quedan hallazgos críticos o altos abiertos dentro del alcance local. La plataforma **no debe declararse lista para producción** hasta ejecutar la validación Docker/VPS real, configurar pasarela/SMTP productivos y completar los datos comerciales reales del cliente.
