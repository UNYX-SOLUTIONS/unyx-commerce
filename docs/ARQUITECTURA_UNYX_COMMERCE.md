# Arquitectura de UNYX Commerce

## 1. Principios

- Proyecto independiente de UNYX Workspace: repositorio/monorepo propio, base de
  datos propia, variables de entorno propias, contenedores y redes propias.
- Reutilización de la identidad visual y componentes comunes de UNYX Workspace.
- Multicliente por diseño (tenant = empresa/cliente; site = sitio web).
- Aislamiento de datos garantizado en backend, no solo en la interfaz.
- Funcionalidades no implementadas se muestran explícitamente como pendientes;
  no se simulan operaciones reales.
- Evitar dependencias innecesarias (por ejemplo, no se incluye Redis en esta
  entrega porque todavía no existe caché/colas que lo consuman).

## 2. Estructura del proyecto

```text
unyx-commerce (D:\Trabajos\_UNYX\unyx_commerce)
├── apps/
│   ├── frontend/          @unyx-commerce/frontend (React 19 + Vite 7 + Tailwind 4)
│   └── backend/           @unyx-commerce/backend (Express 5 + Prisma 6 + PostgreSQL)
├── packages/
│   ├── shared-types/      @unyx-commerce/shared-types
│   ├── shared-schemas/    @unyx-commerce/shared-schemas (Zod)
│   └── eslint-config/     @unyx-commerce/eslint-config
├── infrastructure/        nginx de referencia + scripts deploy/migrate/seed/backup
├── docs/                  auditoría, arquitectura y primera entrega
├── docker-compose.yml
├── .env.example
└── pnpm-workspace.yaml / turbo.json / package.json
```

## 3. Modelo de datos

```prisma
enum UserRole { SUPER_ADMIN CLIENT_ADMIN }
enum TenantStatus { ACTIVE PENDING SUSPENDED }
enum SiteStatus { ACTIVE PENDING }

model Tenant { id, name, slug @unique, contactEmail?, status, sites[], users[], timestamps }
model Site   { id, name, domain?, status, tenantId -> Tenant (Cascade), timestamps }
model User   { id, email @unique, passwordHash, name, role, active, tenantId? -> Tenant (SetNull), timestamps }
```

- `Tenant`: cliente/empresa administrada (Pao Barzallo es el cliente demo).
- `Site`: sitio web del cliente. Un cliente puede tener varios sitios.
- `User`:
  - `SUPER_ADMIN`: `tenantId = null`, acceso global de administración.
  - `CLIENT_ADMIN`: `tenantId` obligatorio en la práctica, acceso exclusivo a su cliente.
- `active` permite desactivar cuentas; `requireAuth` rechaza usuarios inactivos.

## 4. Roles y aislamiento

### Reglas de autorización
- `requireAuth`: valida JWT, recarga usuario desde BD e inyecta `id`, `email`,
  `name`, `role`, `tenantId`, `tenant`.
- `requireSuperAdmin`: restringe endpoints globales (`/tenants` POST/PUT,
  `/dashboard/superadmin`).
- `resolveTenantId(actor, requestedTenantId?)`:
  - `SUPER_ADMIN` debe indicar explícitamente el tenant; si no, 400.
  - `CLIENT_ADMIN` siempre opera sobre su `tenantId`; si intenta indicar otro,
    recibe 403 `FORBIDDEN_TENANT`.
  - `CLIENT_ADMIN` sin tenant asignado recibe 403 `TENANT_NOT_ASSIGNED`.

### Endpoints de la primera entrega
| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| GET | `/api/health` | Público | Healthcheck |
| POST | `/api/auth/login` | Público (rate limit) | Login, devuelve usuario + JWT |
| GET | `/api/auth/me` | Autenticado | Usuario actual con tenant |
| POST | `/api/auth/change-password` | Autenticado | Cambio de contraseña |
| GET | `/api/tenants` | Autenticado | Superadmin: todos; cliente: solo el propio |
| GET | `/api/tenants/:id` | Autenticado | Superadmin: cualquiera; cliente: solo propio (403 si no) |
| POST | `/api/tenants` | SUPER_ADMIN | Alta de cliente + sitio opcional |
| PUT | `/api/tenants/:id` | SUPER_ADMIN | Actualización de cliente |
| GET | `/api/dashboard/superadmin` | SUPER_ADMIN | Estadísticas reales + clientes |
| GET | `/api/dashboard/tenant?tenantId=...` | Autenticado | Dashboard del cliente; `tenantId` obligatorio para superadmin, forzado para cliente |

Toda consulta futura de negocio debe pasar por `resolveTenantId` y filtrar por
`tenantId` en la capa de servicio. El frontend nunca es la única barrera de
aislamiento.

## 5. Frontend

### Providers
`ToastProvider` → `ThemeProvider` → `AuthProvider` → `TenantProvider` → `App`.

- `AuthContext`: sesión con clave `unyx_commerce_token` (independiente de la
  clave `unyx_token` de Workspace, evitando colisión de sesiones).
- `TenantContext`: carga `/tenants` según el rol; mantiene cliente activo
  (`unyx_commerce_active_tenant`) y sitio activo (`unyx_commerce_active_site`).
  Para `CLIENT_ADMIN` fija su propio cliente y permite cambiar entre sus sitios.
- `ThemeContext`: `unyx_commerce_theme`, modos claro/oscuro/sistema.

### Rutas
- `/login`: acceso.
- `/`: layout protegido; redirige a `/dashboard`.
- `/dashboard`: dashboard según rol (`SUPER_ADMIN` → resumen global; `CLIENT_ADMIN`
  → dashboard individual de su cliente).
- `/clientes` y `/clientes/:tenantId`: solo `SUPER_ADMIN` (listado y dashboard
  individual); `RoleRoute` redirige a `/dashboard` a otros roles.
- `/configuracion`: perfil, apariencia, seguridad y sesión (funcional).
- **CMS (funcional)**: `/sitio-web/paginas`, `/sitio-web/paginas/:pageId/editor`,
  `/sitio-web/multimedia`, `/sitio-web/menus`, `/sitio-web/identidad-visual`.
- Rutas de estructura inicial (pendientes): `/comercio/*`, `/reservas/*`,
  `/gestion/notificaciones`, `/gestion/reportes`, `/gestion/integraciones`,
  `/gestion/usuarios-permisos`.

### Navegación lateral
Grupos: **General** (Dashboard, Clientes solo superadmin), **Sitio web**,
**Comercio**, **Reservas**, **Gestión**. Se conserva el diseño de Sidebar de
Workspace (negro/slate, activo azul, colapsable, drawer móvil, bloque inferior
con tema y soporte).

### Selector de cliente/sitio
`TenantSelector` en el Topbar muestra el cliente y el sitio activo. El
superadministrador puede cambiar entre clientes (navega a su dashboard
individual) y elegir el sitio web del cliente activo. El administrador de
cliente solo ve su cliente asignado y puede cambiar entre sus propios sitios.

## 6. Identidad visual heredada

Se mantienen sin cambios los tokens de `styles/index.css`: fuentes Inter y
Hanken Grotesk, color `unyx-blue` `#3b82f6`, paleta `slate`/`blue`/`emerald`/
`amber`/`rose`, radios, sombras, modo oscuro, scrollbar y animación
`fade-in-up`. Los componentes comunes y las clases visuales del layout son los
mismos de Workspace; solo se sustituyeron referencias de marca dentro de
UNYX Commerce.

## 7. Configuración e infraestructura independiente

- Base de datos: `unyx_commerce`, usuario `unyx_commerce_user`, contenedor
  `unyx-commerce-db`, volumen `unyx_commerce_postgres_data`, puerto host 5434.
- API: contenedor `unyx-commerce-backend`, sin publicación al host; en desarrollo
  local puerto 3001 (Workspace usa 3000).
- Frontend: contenedor `unyx-commerce-frontend`, puerto host 8090 por defecto,
  proxy `/api` → `unyx-commerce-backend:3000`.
- Redes: `unyx-commerce-front` y `unyx-commerce-back` (propias, no externas).
- Traefik: router `unyx-commerce` para `${APP_DOMAIN}` (por defecto
  `commerce.unyxsolutions.com`).
- Migraciones/seed no se ejecutan automáticamente en el contenedor; se aplican con
  `pnpm deploy:prod`, `pnpm migrate:prod`, `pnpm seed:prod` o scripts de
  `infrastructure/scripts/`.
- Secretos: ninguno proveniente de Workspace. `.env.example` solo contiene
  marcadores `CHANGE_THIS_*`.

## 8. Evaluación de librerías compartidas futuras

Los componentes comunes se copiaron inicialmente para mantener ambos proyectos
independientes y evitar romper Workspace. Candidatos a extraer cuando la API se
estabilice:

| Librería propuesta | Contenido | Beneficio |
|---|---|---|
| `@unyx/ui` | `components/common`, `ThemeOptions`, tokens CSS, layout base | Una sola fuente de verdad visual |
| `@unyx/contracts` | Tipos y esquemas Zod compartidos por dominio | Contratos únicos frontend/backend |
| `@unyx/auth-client` | `AuthContext`, interceptor Axios, almacenamiento de token configurable | Sesión consistente entre productos |

Condiciones: versionado semántico, pruebas visuales/unitarias, configuración por
props/contexto (marca, clave de token) y releases coordinados. Mientras tanto,
cada proyecto mantiene su propia copia con procedencia documentada en la auditoría.

## 9. Fase 2 — CMS

El CMS quedó implementado y documentado en `docs/CMS_ARQUITECTURA_Y_API.md`:
entidades `Page`, `PageRevision`, `Theme`, `MediaAsset`, `Menu`, `MenuItem`
(migración `20261220010000_cms`), registro de componentes Hero v1 con esquemas
Zod estrictos, editor visual de tres paneles, multimedia local aislada por
tenant/site, identidad visual, menús, API pública storefront y pruebas de
autorización, aislamiento, borradores y publicación.

Decisiones respecto al documento maestro: se mantiene Express 5 (no NestJS),
React/Vite, PostgreSQL/Prisma y almacenamiento local de multimedia con volumen
Docker, dejando S3/MinIO, colas/Redis y roles granulares en el backlog.

## 10. Pendiente para siguientes fases

- Bloques CMS restantes del registro, recorte/optimización de imágenes, S3/MinIO.
- Módulos Comercio, Reservas y Gestión restantes (13 secciones en estructura).
- CRUD de clientes/sitios y usuarios/permisos desde UI.
- Pasarelas de pago reales, integraciones, notificaciones y reportes.
- Endurecimiento de sesión (refresh/revocación), RLS y auditoría detallada.
- Integración de la página pública de Pao Barzallo con la API pública del CMS
  (fuera de alcance de esta entrega; el frontend público no se modificó).
- Verificación real del arranque Docker cuando el daemon esté disponible.
