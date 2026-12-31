# Primera entrega de UNYX Commerce

> Actualización Fase 2: el CMS (Páginas, Editor visual Hero, Multimedia,
> Identidad visual, Menús y API pública storefront) está documentado en
> `docs/CMS_ARQUITECTURA_Y_API.md`.
>
> Actualización Fase 3: validación real con Docker y primera integración del
> Hero con el frontend de Pao Barzallo en `docs/VALIDACION_CMS_HERO_PAO.md`,
> `docs/INVENTARIO_PAO_BARZALLO.md` y `docs/INTEGRACION_STOREFRONT_PAO.md`.
>
> Actualización Fase 9A.2 (2026-12-31): correcciones del despliegue real,
> bootstrap/reset administrativo seguro y sesión/auditoría en
> `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`. El documento maestro vigente
> es `docs/UNYX_Commerce_Documento_Maestro_v0.16.md`.
> Pendientes vigentes en `docs/BACKLOG.md`.

## Alcance entregado

- Estructura base independiente de UNYX Commerce en
  `D:\Trabajos\_UNYX\unyx_commerce` (paquete `unyx-commerce`).
- Identidad visual heredada de UNYX Workspace (tokens, fuentes, iconos, layout,
  sidebar, topbar, componentes comunes, modo claro/oscuro, animaciones y
  responsive).
- Login con JWT contra backend propio.
- Dashboard del superadministrador con métricas reales.
- Listado y selector de clientes/sitios.
- Dashboard individual del cliente (Pao Barzallo como cliente demo).
- Sidebar agrupado: General, Sitio web, Comercio, Reservas, Gestión.
- Estructura inicial de las ventanas pendientes (Comercio, Reservas y Gestión),
  marcadas explícitamente como **Pendiente** y sin operaciones simuladas. Las
  ventanas de Sitio web (Páginas, Multimedia, Menús e Identidad visual) quedaron
  implementadas en la Fase 2 (ver `docs/CMS_ARQUITECTURA_Y_API.md`).
- Configuración de perfil/apariencia/seguridad funcional.
- Auditoría de UNYX Workspace en `docs/AUDITORIA_UNYX_WORKSPACE.md`.
- Decisiones de arquitectura en `docs/ARQUITECTURA_UNYX_COMMERCE.md`.

## Usuarios demo del seed

| Rol | Correo | Contraseña inicial |
|---|---|---|
| Superadministrador UNYX | `superadmin@unyxsolutions.com` | `CommerceAdmin123!` (o `SEED_SUPERADMIN_PASSWORD`) |
| Administrador de Pao Barzallo | `admin@pao-barzallo.demo` | `PaoBarzallo123!` (o `SEED_CLIENT_ADMIN_PASSWORD`) |

Estas credenciales son nuevas y exclusivas para el entorno demo de UNYX Commerce.
Deben reemplazarse en producción mediante variables de entorno.

Cliente demo: **Pao Barzallo** (`slug: pao-barzallo`), sitio **Sitio principal**
(`pao-barzallo.demo`, estado pendiente de configuración). No se modificó ninguna
página web pública de Pao Barzallo ni se conectaron pasarelas de pago.

## Estado por módulo

- **Sitio web (Fase 2, implementado)**: Páginas, Editor visual Hero, Multimedia,
  Identidad visual y Menús, con API admin y API pública storefront. Detalle en
  `docs/CMS_ARQUITECTURA_Y_API.md`.
- **Comercio (pendiente)**: Productos, Categorías, Pedidos, Clientes, Cupones,
  Pagos.
- **Reservas (pendiente)**: Calendario, Servicios, Disponibilidad.
- **Gestión (pendiente)**: Notificaciones, Reportes, Integraciones, Usuarios y
  permisos.

Las rutas pendientes muestran una pantalla de estado con la descripción de su
alcance futuro y sin operaciones simuladas. La campana de notificaciones del
Topbar es informativa y también indica que el módulo está pendiente.

## Validaciones ejecutadas

Validación de la primera entrega:

- `pnpm install` — instalación reproducible de dependencias.
- `pnpm --filter @unyx-commerce/backend prisma:generate` — cliente Prisma generado.
- `pnpm build` — compilación de paquetes compartidos, backend y frontend.
- `pnpm type-check` — TypeScript estricto sin errores.
- `pnpm lint` — ESLint sin errores.
- `pnpm test` — backend (12 pruebas: auth, aislamiento multicliente, health) y
  frontend (3 pruebas de etiquetas/estado).
- `prisma validate` — esquema Prisma válido.
- `docker compose --env-file .env.example config --quiet` — configuración Docker
  válida. El arranque real de contenedores no se ejecutó porque Docker Desktop
  no estaba iniciado en el entorno de validación.

Validación de la Fase 2 (CMS):

- `pnpm --filter @unyx-commerce/backend prisma:generate` — cliente Prisma con el
  modelo CMS generado.
- `pnpm type-check`, `pnpm lint`, `pnpm build` — sin errores.
- `pnpm test` — backend 44 pruebas (incluye bloques, permisos, aislamiento,
  borradores/publicación directa transaccional y storefront), frontend 17
  pruebas (incluye escala/device presets del preview) y Pao 12 pruebas.
- `docker compose --env-file .env.example config --quiet` — configuración válida;
  el daemon de Docker Desktop no estaba disponible durante la Fase 2.

Validación de la Fase 3 (Docker real + integración Hero Pao):

- Docker Desktop iniciado; `pnpm docker:up`, `pnpm migrate:local` y
  `pnpm seed:local` ejecutados sobre PostgreSQL 16 real, con persistencia
  verificada tras reiniciar contenedores.
- Suite funcional API real: 20 comprobaciones OK (auth, aislamiento entre dos
  clientes, borradores, publicación, historial/restauración, multimedia, tema,
  menús, Storefront y ETag/304).
- Flujo editorial Hero verificado contra `/demo` de Pao sin recompilar, con
  evidencias en `docs/evidence/`.
- `pnpm test` Pao Barzallo: 11 pruebas aprobadas; `pnpm type-check` y `pnpm build`
  OK.

## Nota sobre el documento maestro

El documento `docs/UNYX_Commerce_Documento_Maestro_v0.1.md` fue contrastado con
la arquitectura real en `docs/CMS_ARQUITECTURA_Y_API.md`. Se mantuvieron Express
5, React/Vite y PostgreSQL/Prisma; los desvíos respecto de la propuesta
(NestJS, MinIO/S3, Redis, roles adicionales) están documentados con su motivo y
seguimiento en `docs/BACKLOG.md`.

## Actualización Fase 8 (2026-12-30)
- Documento maestro actualizado a v0.11 (`docs/UNYX_Commerce_Documento_Maestro_v0.11.md`).
- Implementadas y validadas Fases 5 a 7B y Fase 8 (Reservas) según `docs/VALIDACION_RESERVAS_PAO.md` y `docs/evidence/phase8-validation.json`.
- Resumen de módulos implementados: CMS, catálogo, clientes/carrito/checkout/pedidos, motor de pagos Sandbox, entrega digital, notificaciones/worker/plantillas, portal del comprador Pao (pedidos, descargas, Mis asesorías y Mi perfil real) y motor de reservas (Servicios, Disponibilidad, Calendario).
- Pendiente declarado: Fase 7C pasarela real, proveedores externos de reunión, calendarios bidireccionales, reembolsos reales, capacidad >1, carritos mixtos y validación en Docker cuando exista daemon disponible.

## Actualización Fase 8.1 (2026-12-30)
- Documento maestro v0.12 y seis documentos nuevos de auditoría/configuración/seguridad/despliegue/backup/validación.
- Corregidos hallazgos críticos y altos; E2E A–F ejecutados en local con PostgreSQL real y Mailpit; restauración aislada verificada.
- Docker/VPS pendiente de validación en host con Docker; no declarar producción lista.

## Actualización Fase 9A (2026-12-30)
- Documento maestro v0.13 y seis documentos de infraestructura/staging/Traefik/almacenamiento/observabilidad/validación Docker.
- Revalidación local: 107 pruebas backend, E2E A/B/C, restauración aislada 64 tablas, panel superadmin.
- Validación Docker bloqueada por ausencia de Docker; no se desplegó staging ni producción ni se tocó VPS/DNS.

## Actualización Fase 9A.1 (2026-12-30)
- Documento maestro v0.14 y documentos de integración UNYX Storage, storage multitenant, migración y validación Docker.
- Docker/WSL2 ausentes: validación Docker bloqueada y solicitada en host autorizado; no se sustituyó por pruebas locales.
- Adaptador UNYX Storage, panel Almacenamiento y migración implementados y probados con mock contractual; pendiente prueba real con proyecto de pruebas.

## Actualización preparación VPS (2026-12-31)
- Documento maestro v0.15 y docs de despliegue VPS, instalación/actualizaciones, integración UNYX Storage y validación Docker real.
- Nomenclatura definitiva: dev.commerce/api.dev.commerce y commerce/api.commerce (producción no activada).
- Sin cambios en VPS, DNS, Traefik ni producción; esperando autorización y host de validación.

## Actualización Fase 9B (2026-12-31)
- Documento maestro v0.17, `GESTION_CLIENTES_MULTITENANT.md`, `APROVISIONAMIENTO_NUEVOS_CLIENTES.md`, `VALIDACION_FASE9B.md` y evidencias `docs/evidence/phase9b/`.
- Panel SUPER_ADMIN completo para crear/editar clientes, sitios, módulos, administradores (enlace manual de activación/restablecimiento), credenciales Storefront y acceso a almacenamiento; estados vacíos y asistente 17 controles adaptado a módulos.
- Validación local: backend 125/125, frontend 24/24, Pao 12/12, flujo limpio 16 pasos en base temporal sin seed (compra digital y reserva Sandbox), lint/type-check/build/prisma validate.
- Pendiente no aprobado: E2E Playwright (dependencia/navegador no instalados en esta máquina) y actualización manual Docker/VPS con respaldo y migración 9B. No se modificó VPS, DNS, Traefik, Storage productivo ni Pao.
