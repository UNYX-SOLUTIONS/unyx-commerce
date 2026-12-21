# UNYX Commerce

Plataforma propia de **UNYX SOLUTIONS** para administrar sitios web, contenidos,
ecommerce, productos digitales, reservas, pagos y clientes. Diseñada como
plataforma **multicliente** y reutilizable. El primer cliente demo es
**Pao Barzallo**.

Proyecto independiente de UNYX Workspace: base de datos, variables de entorno,
Docker y servicios propios. No reutiliza credenciales, tokens ni datos de
Workspace.

## Documentación

- [Documento maestro funcional](docs/UNYX_Commerce_Documento_Maestro_v0.1.md)
- [Auditoría de UNYX Workspace](docs/AUDITORIA_UNYX_WORKSPACE.md)
- [Arquitectura de UNYX Commerce](docs/ARQUITECTURA_UNYX_COMMERCE.md)
- [CMS: arquitectura, API y propuesta visual](docs/CMS_ARQUITECTURA_Y_API.md)
- [Entrega digital](docs/COMMERCE_ENTREGA_DIGITAL.md)
- [Notificaciones y SMTP](docs/COMMERCE_NOTIFICACIONES_Y_SMTP.md)
- [Plantillas de correo](docs/COMMERCE_PLANTILLAS_CORREO.md)
- [Portal del comprador](docs/COMMERCE_PORTAL_COMPRADOR.md)
- [Validación entrega digital Pao](docs/VALIDACION_ENTREGA_DIGITAL_PAO.md)
- [Pagos: arquitectura y API](docs/COMMERCE_PAGOS_ARQUITECTURA_Y_API.md)
- [Proveedores de pago](docs/COMMERCE_PAYMENT_PROVIDERS.md)
- [Conciliación y webhooks](docs/COMMERCE_CONCILIACION_Y_WEBHOOKS.md)
- [Validación motor de pagos](docs/VALIDACION_MOTOR_PAGOS.md)
- [Clientes: arquitectura y API](docs/COMMERCE_CLIENTES_ARQUITECTURA_Y_API.md)
- [Carrito y checkout](docs/COMMERCE_CARRITO_CHECKOUT.md)
- [Pedidos: arquitectura y API](docs/COMMERCE_PEDIDOS_ARQUITECTURA_Y_API.md)
- [Validación motor comercial Pao](docs/VALIDACION_MOTOR_COMERCIAL_PAO.md)
- [Catálogo comercial: arquitectura y API](docs/COMMERCE_CATALOGO_ARQUITECTURA_Y_API.md)
- [Protección de archivos digitales](docs/PROTECCION_ARCHIVOS_DIGITALES.md)
- [Validación del catálogo Pao](docs/VALIDACION_CATALOGO_PAO.md)
- [Vista previa fiel del editor CMS](docs/PREVIEW_EDITOR_CMS.md)
- [Publicación directa desde el editor CMS](docs/PUBLICACION_DIRECTA_CMS.md)
- [Validación real del CMS e integración Hero Pao](docs/VALIDACION_CMS_HERO_PAO.md)
- [Inventario del frontend de Pao Barzallo](docs/INVENTARIO_PAO_BARZALLO.md)
- [Integración Storefront — Hero Pao](docs/INTEGRACION_STOREFRONT_PAO.md)
- [Backlog](docs/BACKLOG.md)
- [Primera entrega](docs/PRIMERA_ENTREGA.md)

## Tecnologías

- **Frontend**: React 19, Vite 7, TypeScript, React Router 7, Tailwind CSS 4,
  React Hook Form + Zod, Axios, Lucide React.
- **Backend**: Node.js, Express 5, TypeScript, Prisma 6, PostgreSQL 16, JWT
  (bcryptjs), Zod, Helmet, CORS, rate limiting, Pino.
- **Monorepo**: pnpm workspaces + Turborepo.
- **Infraestructura**: Docker Compose + Nginx (multi-stage).

## Inicio rápido (desarrollo local)

Requisitos: Node 22+, pnpm 10+, PostgreSQL/Docker.

```bash
cp .env.example .env
pnpm install
pnpm --filter @unyx-commerce/backend prisma:generate
```

Opción A — solo PostgreSQL en Docker y apps en el host:

```bash
docker compose --env-file .env up -d postgres
cp apps/backend/.env.example apps/backend/.env
cp apps/frontend/.env.example apps/frontend/.env
# editar apps/backend/.env con DATABASE_URL y JWT_SECRET propios
pnpm --filter @unyx-commerce/backend prisma:deploy
pnpm --filter @unyx-commerce/backend prisma:seed
pnpm dev
```

- Frontend: `http://localhost:5173`
- API: `http://localhost:3001`

Opción B — todo en Docker:

```bash
cp .env.example .env   # editar POSTGRES_PASSWORD y JWT_SECRET
pnpm docker:up
pnpm migrate:local
pnpm seed:local
```

Aplicación: `http://localhost:8090` · API: `http://localhost:8090/api/health`.

En Linux/VPS, dar permisos de ejecución a los scripts:
`chmod +x infrastructure/scripts/*.sh`.

## Usuarios demo del seed

| Rol | Correo | Contraseña inicial |
|---|---|---|
| Superadministrador UNYX | `superadmin@unyxsolutions.com` | `CommerceAdmin123!` |
| Administrador Pao Barzallo | `admin@pao-barzallo.demo` | `PaoBarzallo123!` |

Estas credenciales son **exclusivamente de desarrollo/demo**; no deben usarse en
producción. Definir valores propios mediante `SEED_SUPERADMIN_PASSWORD` y
`SEED_CLIENT_ADMIN_PASSWORD` (no versionados) antes de ejecutar el seed en otros
entornos. El seed es idempotente y no importa datos de UNYX Workspace.

## Scripts

| Comando | Descripción |
|---|---|
| `pnpm dev` | Arranca backend (3001) y frontend (5173) |
| `pnpm build` | Compila paquetes compartidos + backend + frontend |
| `pnpm type-check` | Typecheck estricto en todos los paquetes |
| `pnpm lint` | ESLint en backend y frontend |
| `pnpm test` | Pruebas Vitest (backend y frontend) |
| `pnpm docker:up` | Levanta todo con `.env` |
| `pnpm docker:down` | Detiene contenedores |
| `pnpm migrate:local` | Aplica migraciones Prisma en Docker local (`.env`) |
| `pnpm seed:local` | Ejecuta seed en Docker local (`.env`) |
| `pnpm deploy:prod` | Despliegue con `.env.production` |
| `pnpm migrate:prod` | Aplica migraciones Prisma en Docker (`.env.production`) |
| `pnpm seed:prod` | Ejecuta seed idempotente en Docker (`.env.production`) |

## Estructura

```text
apps/
├── frontend/        React + TypeScript + Tailwind (identidad UNYX Workspace)
└── backend/         Express + TypeScript + Prisma (multicliente)
packages/
├── shared-types/    Tipos compartidos (Tenant, Site, AuthUser, dashboards)
├── shared-schemas/  Esquemas Zod compartidos
└── eslint-config/   ESLint 9 + typescript-eslint
infrastructure/      Nginx de referencia + scripts deploy/migrate/seed/backup
docs/                Auditoría, arquitectura y primera entrega
```

## Arquitectura multicliente

Dos niveles de administración:

1. **Superadministrador UNYX** (`SUPER_ADMIN`): gestiona clientes/sitios,
   configuración general y puede entrar al dashboard de cualquier cliente.
2. **Administrador de cliente** (`CLIENT_ADMIN`): acceso exclusivo a su cliente
   y funcionalidades autorizadas.

El aislamiento se garantiza en backend mediante `resolveTenantId`
(`apps/backend/src/middleware/tenantScope.ts`): un `CLIENT_ADMIN` nunca puede
operar sobre otro tenant aunque manipule parámetros de la petición. El selector
de empresa/sitio del Topbar permite al superadministrador cambiar de cliente.

## Funcionalidades implementadas

- **Núcleo**: login JWT, dashboards superadmin/cliente, listado y selector de
  clientes y sitios, configuración de perfil/tema/contraseña.
- **CMS (Fase 2)**:
  - **Páginas** (`/sitio-web/paginas`): crear, editar, previsualizar, publicar y
    archivar; estados y cambios sin publicar.
  - **Editor visual Hero** (`/sitio-web/paginas/:pageId/editor`): panel de
    secciones, vista previa fiel con renderer real por sitio en iframe con
    viewport virtual 1440×900 / 768×1024 / 390×844, zoom, ajuste automático,
    vista ampliada, paneles contraíbles y selección por clic; inspector de
    propiedades (incluida estrella decorativa), guardar borrador independiente,
    **publicación directa con guardado automático** y modal de confirmación,
    estados de edición, conflictos de versión e historial de versiones.
  - **Multimedia** (`/sitio-web/multimedia`): biblioteca por sitio, subida,
    búsqueda/filtros, miniaturas, alt text, reemplazo y referencias de uso.
  - **Identidad visual** (`/sitio-web/identidad-visual`): logotipo, favicon,
    colores, tipografías aprobadas, botones, bordes y espaciados.
  - **Menús** (`/sitio-web/menus`): elementos de encabezado y pie, orden,
    visibilidad y enlaces internos/externos HTTPS.
  - **API pública storefront**: `/api/v1/storefront/sites/:siteKey`,
    `/pages/:slug`, `/menus/:location` (solo contenido publicado, sin secciones
    ocultas, con `ETag`/304 y assets en `page.assets`).
  - **Integración Hero Pao (entorno local/pruebas)**: `/demo` del frontend
    existente consume el Storefront sin rediseño, con caché local + ETag +
    respaldo estático; seed importa el WebP y valores originales. Evidencias en
    `docs/evidence/`.
  - **API admin CMS**: `/api/v1/admin/pages`, `/media`, `/theme`, `/menus` con
    aislamiento por tenant/site y validación estricta.
  - Multimedia local en `UPLOAD_DIR` (`uploads/` en desarrollo; volumen Docker
    `uploads_data` persistente en `/data/uploads`).

## Pendiente (sin simular operaciones)

- CMS: bloques adicionales y adaptadores del resto de secciones de Pao, recorte/
  optimización de imágenes, S3/MinIO, vista previa de versiones antiguas,
  borrador de menús, SEO y SDK tipado.
- Comercio (Productos, Categorías, Pedidos, Clientes, Cupones, Pagos), Reservas
  (Calendario, Servicios, Disponibilidad) y Gestión (Notificaciones, Reportes,
  Integraciones, Usuarios y permisos).
- Pasarelas de pago reales, checkout y reservas: fuera de alcance. Solo el Hero
  de `/demo` está conectado en entorno local/pruebas; la web pública de
  producción de Pao Barzallo no fue modificada ni conectada.
