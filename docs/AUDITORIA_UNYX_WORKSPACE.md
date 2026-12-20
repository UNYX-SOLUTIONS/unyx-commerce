# Auditoría de UNYX Workspace

Fecha: 2026-12-20
Proyecto auditado: `D:\Trabajos\_UNYX\unyx-workspace-enterprise`
Proyecto destino: `D:\Trabajos\_UNYX\unyx_commerce` (nombre de paquete: `unyx-commerce`)

> La auditoría se realizó en modo solo lectura sobre UNYX Workspace. No se modificó,
> eliminó ni comprometió ningún archivo del proyecto original. No se copiaron
> credenciales, tokens, sesiones ni datos reales de usuarios.

## 0. Documento de referencia

Al momento de la auditoría inicial no se encontró el archivo
`UNYX_Commerce_Documento_Maestro_v0.1.md` dentro del workspace
`D:\Trabajos\_UNYX`. El documento fue incorporado posteriormente en
`docs/UNYX_Commerce_Documento_Maestro_v0.1.md` de este proyecto. Las decisiones
de esta primera entrega se basaron en el alcance de la solicitud, el `README.md`,
`ESTRUCTURA.md` y el código fuente real de UNYX Workspace. En la siguiente
iteración deberá revisarse este informe, la arquitectura y el alcance de los
módulos futuros contra el documento maestro.

## 1. Arquitectura tecnológica

| Capa | UNYX Workspace | Observación |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo | `apps/frontend`, `apps/backend`, `packages/*` |
| Frontend | React 19 + Vite 7 + TypeScript strict | Tailwind CSS v4 vía `@tailwindcss/vite` |
| Routing | React Router 7 (`createBrowserRouter`) | Carga perezosa (`lazy` + `Suspense`) en páginas de negocio |
| Formularios | React Hook Form + Zod | Login y módulos de negocio |
| HTTP | Axios con interceptor JWT | `baseURL` desde `VITE_API_URL` (por defecto `/api`) |
| Estado | Context API | `AuthContext`, `ThemeContext`, `ToastContext` |
| Backend | Node.js + Express 5 + TypeScript strict | Módulos routes/controller/service/validation |
| ORM | Prisma 6 + PostgreSQL 16 | `schema.prisma` + migraciones SQL |
| Validación | Zod + `@unyx/shared-schemas` | Esquemas compartidos frontend/backend |
| Seguridad | JWT (jsonwebtoken), bcryptjs, Helmet, CORS, rate limiting | Token 8h con verificación de usuario en BD |
| Logs | pino + pino-http | `LOG_LEVEL` configurable |
| Infra | Docker Compose + Nginx | Contenedores `unyx-frontend`, `unyx-backend`, `unyx-workspace-db`, `unyx-redis` |
| CI/CD | GitHub Actions | `ci.yml`, `docker.yml` |

## 2. Estructura de carpetas (real)

```text
unyx-workspace-enterprise/
├── apps/
│   ├── frontend/src/
│   │   ├── app/            router, ProtectedRoute, navigation, App
│   │   ├── components/     common/ y layout/
│   │   ├── config/         api (axios), env, i18n
│   │   ├── contexts/       Auth, Theme, Toast
│   │   ├── hooks/          useAuth, useTheme, useToast, useClickOutside, useDebouncedValue
│   │   ├── layouts/        MainLayout
│   │   ├── modules/        autenticacion, clientes, common, configuracion,
│   │   │                   dashboard, errors, mantenimientos, productos, proformas
│   │   ├── styles/         index.css (Tailwind + tokens)
│   │   └── utils/
│   └── backend/
│       ├── prisma/         schema.prisma, migrations, seed.ts, migrate-firestore.ts
│       ├── tests/          vitest + supertest
│       └── src/
│           ├── config/     env (Zod), prisma
│           ├── middleware/ auth, errorHandler
│           ├── modules/    auth, clientes, productos, proformas, mantenimientos, health
│           ├── types/      express.d.ts
│           └── utils/      logger
├── packages/
│   ├── shared-types/
│   ├── shared-schemas/
│   └── eslint-config/
├── infrastructure/         nginx, database, scripts
├── docker-compose.yml
├── pnpm-workspace.yaml
└── turbo.json
```

Nota: `README.md` y `ESTRUCTURA.md` mencionan `apps/web` y `apps/api`, pero la
estructura real es `apps/frontend` y `apps/backend`.

## 3. Navegación, rutas, sidebar y header

- **Rutas actuales**: `/login`, `/dashboard`, `/proformas`, `/proformas/nueva`,
  `/proformas/:numero/editar`, `/clientes`, `/productos`, `/mantenimientos`,
  `/mantenimientos/nuevo`, `/mantenimientos/:numero/editar`, `/configuracion`, `*`.
- **Protección**: `ProtectedRoute` valida sesión con `useAuth`; no existe
  restricción de rutas por rol en el frontend (`requireRole` solo en backend).
- **Navegación**: `app/navigation.ts` define una lista plana de ítems con icono
  Lucide; el Sidebar la recorre directamente. No hay grupos ni filtro por rol.
- **Sidebar**: ancho 240px, colapsable a 76px, fondo negro (`bg-black`,
  `dark:bg-slate-800`), estado activo `bg-blue-500/15 text-gray-50`, drawer móvil,
  cabecera con logo e icono, bloque inferior con Configuración (popover con
  ThemeOptions) y Soporte. Persiste colapso en `localStorage` (`unyx_sidebar_collapsed`).
- **Header/Topbar**: 64px, sticky, fondo blanco/95 con blur, botón menú móvil,
  `WelcomeUser` (saludo + fecha), campana de notificaciones estática y `UserMenu`
  con avatar de iniciales, perfil, tema y cerrar sesión. No tiene selector de
  cliente/empresa.

## 4. Sistema de diseño

### Design tokens y paleta
Definidos en `apps/frontend/src/styles/index.css` con Tailwind CSS v4 (`@theme`):
- `--font-sans`: Inter, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial.
- `--font-display`: Hanken Grotesk, Inter, system-ui.
- `--color-unyx-blue`: `#3b82f6` (clase `text-unyx-blue`).
- Paleta de apoyo Tailwind: `slate` (fondos, bordes, textos), `blue-500`
  (primario/acción), `emerald` (éxito/activo), `amber` (pendiente/advertencia),
  `rose` (error/peligro), `violet` (apariencia).
- Modo claro: fondo `#f8fafc`, texto `#0f172a`; modo oscuro: fondo `#020617`,
  texto `#e2e8f0`.
- Radios: `rounded-lg` en controles y `rounded-xl` en tarjetas/modales.
- Sombras: `shadow-sm`, hover `shadow-md` en tarjetas.

### Tipografías e iconografía
- Google Fonts cargadas en `index.html`: Inter (400–700) y Hanken Grotesk (500–700).
- Iconografía: `lucide-react` (tamaños `h-4 w-4`, `h-5 w-5`).
- Marca: `public/logo.png`, `apple-touch-icon.png`, favicons y manifiesto PWA.

### Modo claro / oscuro
- `ThemeContext` con modos `light | dark | system`, persistido en
  `localStorage` (`unyx_theme`), clase `dark` en `<html>`, variante Tailwind
  `@custom-variant dark (&:where(.dark, .dark *))`.
- `ThemeOptions` reutilizable en menú de usuario, sidebar y configuración.

### Animaciones y microinteracciones
- `@keyframes fade-in-up` + `.animate-fade-in` para entrada de filas/tarjetas.
- `animate-pulse` para skeletons de carga; `animate-spin` para spinners.
- Transiciones de color/opacidad/transformación de 150–200ms en botones,
  sidebar, nav, menús flotantes y hover de tarjetas.
- Scrollbar personalizada WebKit.

## 5. Componentes reutilizables

### Componentes comunes (`components/common`)
`ActionButton`, `Card`, `DataTable` (tabla responsive que se convierte en
tarjetas en móvil), `EmptyState`, `FloatingMenu` (portal con posicionamiento fijo),
`InfoBadge`, `InputField`, `LoadingSpinner`, `Modal`, `PageHeader`,
`SkeletonLoader`, `StatusBadge`, `SummaryCard`, `ToastContainer`.

### Componentes de layout
`Sidebar`, `Topbar`, `WelcomeUser`, `UserMenu`, `ThemeOptions`, `SearchBar`
(este último apunta a `/proformas`, específico de Workspace).

### Contextos y hooks
`AuthContext`, `ThemeContext`, `ToastContext`; hooks `useAuth`, `useTheme`,
`useToast`, `useClickOutside`, `useDebouncedValue`.

## 6. Autenticación, sesiones, usuarios y roles

- Login: `POST /api/auth/login` con email/password; bcryptjs; JWT firmado con
  `JWT_SECRET`, expiración 8h; payload `sub`, `email`, `role`.
- `requireAuth` verifica token y recarga el usuario desde PostgreSQL en cada
  petición (`req.user` sin `passwordHash`).
- `requireRole(...roles)` restringe por rol en backend.
- Roles actuales (`UserRole`): `ADMIN`, `COMERCIAL`, `TECNICO`, `CLIENTE`.
- Frontend guarda el token en `localStorage` bajo la clave `unyx_token`
  (la clave debe cambiar en Commerce para no compartir sesión).
- Recuperación de sesión: `GET /api/auth/me`; interceptor 401 limpia token y
  redirige a `/login`.
- Cambio de contraseña: `POST /api/auth/change-password`.
- Riesgos observados: token en `localStorage`, sin refresh token/revocación,
  usuario desactivado no contemplado, sin verificación de rol en rutas frontend.

## 7. Arquitectura multicliente

**No existe** arquitectura multicliente en UNYX Workspace:
- No hay modelo `Tenant`, `Site` ni `Empresa`.
- `User` no tiene `tenantId`; los datos (`Client`, `Product`, `Proforma`,
  `Maintenance`) son globales de una sola empresa.
- No hay middleware de aislamiento por tenant ni selector de cliente/sitio.

Para UNYX Commerce se diseñó desde cero una capa multicliente (ver
`ARQUITECTURA_UNYX_COMMERCE.md`): modelos `Tenant` y `Site`, `UserRole`
`SUPER_ADMIN | CLIENT_ADMIN`, `tenantId` en `User`, resolución obligatoria de
tenant en backend mediante `resolveTenantId`, y rutas/dashboards diferenciados
por rol.

## 8. Docker y despliegue

- `docker-compose.yml`: servicios `frontend` (Nginx), `backend`, `postgres`
  (`postgres:16-alpine`), `redis` (`redis:7-alpine`) con healthchecks.
- Redes externas `unyx-workspace-front`, `unyx-workspace-back`, `unyx-db-admin`.
- Volúmenes `unyx_workspace_postgres_data`, `unyx_workspace_redis_data`.
- Traefik labels para `workspace.unyxsolutions.com`.
- Frontend multi-stage Node 22 → Nginx; backend Node 22 con `prisma generate`
  + build; migraciones y seed no automáticos en el contenedor.
- Scripts `deploy.sh`, `migrate.sh`, `seed.sh`, `backup-db.sh` (rutas fijas
  `/docker/unyx-workspace-enterprise`).
- Inconsistencias detectadas: `README` indica PostgreSQL externo sin servicio
  en compose, mientras el compose sí define `postgres`; `redis` se configura
  en entorno pero el backend no tiene cliente Redis ni dependencia; el README
  menciona `apps/web`/`apps/api`; `.env.example` del backend usa variable
  `${UNYX_DB_PASSWORD}` que `dotenv` no interpola automáticamente.

## 9. Dependencias relevantes

- **Frontend**: react 19, react-dom, react-router-dom 7, axios, react-hook-form,
  @hookform/resolvers, zod 4, lucide-react, tailwindcss 4, @tailwindcss/vite,
  i18next/react-i18next (poca presencia real), jspdf + jspdf-autotable (solo
  para PDFs de proformas/mantenimientos), playwright, vitest.
- **Backend**: express 5, @prisma/client, prisma, bcryptjs, jsonwebtoken, zod,
  helmet, cors, express-rate-limit, pino, pino-http, dotenv, decimal.js
  (módulos de negocio), vitest, supertest, tsx.
- **Compartidos**: `@unyx/shared-types`, `@unyx/shared-schemas` (Zod),
  `@unyx/eslint-config`.

## 10. Clasificación para UNYX Commerce

### Reutilizar directamente (copiado sin cambios funcionales)
| Elemento | Destino en UNYX Commerce |
|---|---|
| `ActionButton`, `Card`, `DataTable`, `EmptyState`, `FloatingMenu`, `InfoBadge`, `InputField`, `LoadingSpinner`, `Modal`, `PageHeader`, `SkeletonLoader`, `StatusBadge`, `SummaryCard` | `apps/frontend/src/components/common/` |
| `styles/index.css` (tokens, reset, animaciones, scrollbar) | `apps/frontend/src/styles/index.css` |
| Hooks `useAuth`, `useTheme`, `useToast`, `useClickOutside`, `useDebouncedValue` | `apps/frontend/src/hooks/` |
| `ThemeOptions` | `apps/frontend/src/components/layout/` |
| Configuración TypeScript, Vite, Tailwind, ESLint base | `apps/frontend/`, `packages/eslint-config/` |
| Patrón de logger, `prisma.ts`, `errorHandler.ts` | `apps/backend/src/` |
| Assets de marca (logo, favicons, iconos PWA) | `apps/frontend/public/` |
| Patrón Docker multi-stage, Nginx, scripts de despliegue | adaptado con nombres propios |

### Requieren adaptación
| Elemento | Adaptación realizada |
|---|---|
| `Sidebar` + `navigation.ts` | Navegación agrupada (General, Sitio web, Comercio, Reservas, Gestión), filtro por rol, marca Commerce, colapso con grupos |
| `Topbar` | Nuevo `TenantSelector` (empresa/sitio), subtítulo contextual por rol/cliente, aviso de módulo de notificaciones pendiente |
| `MainLayout` | Marca de footer `UNYX Commerce`, shell y estilos heredados |
| `WelcomeUser` | Texto y prop `subtitle` contextual; locale `es-EC` |
| `UserMenu` | Roles `SUPER_ADMIN` / `CLIENT_ADMIN`, etiquetas en español, cliente activo |
| `AuthContext` / `api.ts` | Nuevos tipos de usuario, `tenantId`/`tenant`, clave de token `unyx_commerce_token`, limpieza de tenant activo |
| `ThemeContext` / `ToastContext` | Claves `localStorage` propias (`unyx_commerce_theme`); mismo comportamiento |
| `ToastContainer`, `common/index.ts` | Reexportación con `FloatingMenu` y `ToastContainer` |
| `LoginPage` | Marca UNYX Commerce, validación Zod compartida, sin credenciales precargadas |
| `DashboardPage` | Reemplazado por dashboard de superadministrador y dashboard individual de cliente |
| `SettingsPage` | Agrega rol, alcance multicliente y aviso de configuración general pendiente |
| `NotFoundPage` | Estilo con componentes comunes y enlace a `/dashboard` |
| Docker Compose / Nginx / env / scripts | Servicios, contenedores, redes, volúmenes, base `unyx_commerce`, dominio y credenciales propias |
| `shared-types` / `shared-schemas` | Nuevos tipos y esquemas para Tenant/Site/Auth/roles de Commerce |

### Desarrollar desde cero
| Elemento | Motivo |
|---|---|
| Modelo multicliente `Tenant`, `Site`, `User` con `tenantId` | Inexistente en Workspace |
| `resolveTenantId` y `getRequestedTenantId` | Aislamiento de datos en backend |
| Módulos backend `tenants` y `dashboard` | Listado/selector y dashboards reales |
| `TenantContext`, `useTenant`, `TenantSelector` | Selección de cliente/sitio y alcance activo |
| `RoleRoute` | Protección de rutas por rol en frontend |
| `SuperAdminDashboard`, `TenantDashboardPage`, `ClientsPage`, `TenantsTable` | Primera entrega funcional |
| `ModulePlaceholderPage` y rutas de los 17 módulos futuros | Estructura inicial claramente marcada como pendiente |
| Documentación de auditoría, arquitectura y primera entrega | Trazabilidad de decisiones |

## 11. Recomendaciones

1. **Librerías compartidas futuras**: una vez estabilizados ambos productos,
   extraer `@unyx/ui` (componentes comunes + tokens + layout base) y
   `@unyx/contracts` (tipos/Zod compartidos) como paquetes versionados, en lugar
   de copiar archivos indefinidamente. No extraer aún para no acoplar releases ni
   arriesgar UNYX Workspace.
2. **Seguridad**: añadir refresh token/revocación, cookies httpOnly si se requiere,
   y verificación de permisos en rutas frontend (ya iniciada con `RoleRoute`).
3. **Observabilidad**: las notificaciones son estáticas; implementarlas con datos
   reales y sin simular estados en futuras fases.
4. **Datos**: toda consulta de negocio futura debe recibir `tenantId` desde
   `resolveTenantId` y filtrar por él; considerar Row Level Security en PostgreSQL
   como defensa adicional.
