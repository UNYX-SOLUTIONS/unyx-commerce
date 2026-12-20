# Primera entrega de UNYX Commerce

> Actualización Fase 2: el CMS (Páginas, Editor visual Hero, Multimedia,
> Identidad visual, Menús y API pública storefront) está documentado en
> `docs/CMS_ARQUITECTURA_Y_API.md`. Los pendientes vigentes están en
> `docs/BACKLOG.md`.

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
- Estructura inicial de las 17 ventanas futuras, marcadas explícitamente como
  **Pendiente** y sin operaciones simuladas.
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

## Módulos pendientes (sin operaciones reales)

- **Sitio web**: Páginas, Multimedia, Menús, Identidad visual.
- **Comercio**: Productos, Categorías, Pedidos, Clientes, Cupones, Pagos.
- **Reservas**: Calendario, Servicios, Disponibilidad.
- **Gestión**: Notificaciones, Reportes, Integraciones, Usuarios y permisos.

Cada ruta muestra una pantalla de estado pendiente con la descripción de su
alcance futuro. La campana de notificaciones del Topbar es informativa y también
indica que el módulo está pendiente.

## Validaciones ejecutadas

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

## Nota sobre el documento maestro

El documento `docs/UNYX_Commerce_Documento_Maestro_v0.1.md` fue incorporado al
proyecto después de la auditoría inicial. En la siguiente iteración se deben
revisar las decisiones funcionales y el alcance de los módulos contra ese
documento y actualizar los documentos de `docs/`.
