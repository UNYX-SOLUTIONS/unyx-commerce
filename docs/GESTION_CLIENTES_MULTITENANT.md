# Gestión de clientes y aprovisionamiento multitenant — Fase 9B

**Fecha:** 2026-12-31  
**Alcance:** panel SUPER_ADMIN de UNYX Commerce para incorporar y administrar clientes, sitios web, módulos, administradores, almacenamiento y credenciales Storefront sin seed ni inserciones manuales en PostgreSQL.

## 1. Modelo de datos añadido (migración `20261231233000_phase9b_multitenant_provisioning`)

- **Tenant**: `legalName`, `taxId`, `contactPhone`, `country` (default `EC`), `currency` (default `USD`), `timezone` (default `America/Guayaquil`).
- **Site**: `allowedOrigins` (`TEXT[]`), `currency`, `environment` (`DEVELOPMENT|STAGING|PRODUCTION`, default `STAGING`), `domain` único, `status` con nuevo valor `SUSPENDED`.
- **SiteModuleConfig** (1:1 con Site): `profile` y 10 columnas booleanas (`cmsEnabled`, `catalogEnabled`, `digitalProductsEnabled`, `physicalProductsEnabled`, `servicesEnabled`, `bookingsEnabled`, `paymentsEnabled`, `notificationsEnabled`, `buyerManagementEnabled`, `digitalDeliveryEnabled`).
- **AdminAccessToken**: tokens de un solo uso para activación/restablecimiento; solo se guarda `tokenHash` SHA-256, propósito, expiración (`72 h` invitación, `2 h` reset) y `usedAt`.
- **StorefrontCredential**: `keyPrefix` público, `keyHash` SHA-256 de la clave completa, `status ACTIVE|REVOKED`, `allowedOrigins`, `lastUsedAt`, `revokedAt`; la clave privada nunca se persiste en claro.
- **AdminAuditLog**: nuevas columnas opcionales `tenantId`, `siteId`, `actorUserId` además de `action`, `actor`, `targetUserId`, `metadata`.

La migración conserva datos existentes. Los sitios legados sin fila en `SiteModuleConfig` mantienen compatibilidad total (todos los módulos habilitados, `moduleConfigSource: "legacy"`). Los sitios nuevos siempre reciben configuración modular explícita.

## 2. Perfiles modulares

| Perfil | Módulos habilitados |
| --- | --- |
| `INFORMATIONAL` | CMS |
| `DIGITAL_STORE` | CMS, CATALOG, DIGITAL_PRODUCTS, PAYMENTS, NOTIFICATIONS, BUYER_MANAGEMENT, DIGITAL_DELIVERY |
| `PHYSICAL_STORE` | CMS, CATALOG, PHYSICAL_PRODUCTS, PAYMENTS, NOTIFICATIONS, BUYER_MANAGEMENT |
| `SERVICES` | CMS, CATALOG, SERVICES, PAYMENTS, NOTIFICATIONS, BUYER_MANAGEMENT |
| `BOOKINGS` | CMS, CATALOG, SERVICES, BOOKINGS, PAYMENTS, NOTIFICATIONS, BUYER_MANAGEMENT |
| `MIXED` | Todos |
| `CUSTOM` | Combinación explícita validada |

Dependencias obligatorias: `DIGITAL_PRODUCTS`/`PHYSICAL_PRODUCTS` → `CATALOG`; `DIGITAL_DELIVERY` → `DIGITAL_PRODUCTS`; `BOOKINGS` → `SERVICES`.

### Aplicación real en backend (no solo menú)

- Middleware `requireSiteModule(module)` en rutas administrativas: CMS (páginas, multimedia, tema, menús, globales), catálogo/productos, pagos, reservas, notificaciones, compradores.
- Middleware `requireStorefrontModule(module)` en rutas públicas Storefront: CMS, catálogo/carrito/checkout, pagos, reservas, portal de compradores.
- Validaciones de tipo de producto en `commerce.service`: crear/editar/publicar `DIGITAL`, `PHYSICAL`, `SERVICE`, `BOOKABLE_SERVICE`; catálogo público filtra tipos deshabilitados; carga/descarga administrativa de archivos digitales valida `DIGITAL_PRODUCTS`; fulfillment/descargas valida `DIGITAL_DELIVERY`.
- Respuestas `403 MODULE_DISABLED` con mensaje del módulo. Frontend además oculta ítems de navegación y muestra estado bloqueado en `ModuleRoute`, pero el backend es la fuente de verdad.
- Suspensión: `SITE_SUSPENDED`/`TENANT_SUSPENDED`. Storefront público bloqueado; escrituras administrativas bloqueadas; lecturas administrativas e historial se conservan. El módulo de almacenamiento no se considera operación comercial y sigue accesible.

## 3. Endpoints de aprovisionamiento (solo SUPER_ADMIN)

Todos requieren JWT `SUPER_ADMIN`; `requireSuperAdmin` devuelve 403 a `CLIENT_ADMIN`.

| Método y ruta | Uso |
| --- | --- |
| `GET /api/tenants` / `GET /api/tenants/:id` | SUPER_ADMIN ve todos; CLIENT_ADMIN solo su tenant (403 cruzado) |
| `POST /api/tenants` / `PUT /api/tenants/:id` | Crear/editar cliente; permite `site` inicial y `status` (audita altas, cambios, suspensión, activación) |
| `GET /api/tenants/meta/profiles` | Catálogo de perfiles modulares |
| `GET/POST /api/tenants/:tenantId/sites` | Listar/crear sitios; valida slug y dominio únicos, orígenes y dependencias modulares |
| `GET/PUT /api/tenants/:tenantId/sites/:siteId` | Detalle/edición de sitio (nombre, slug, dominio, orígenes, locale, moneda, zona, entorno, estado, perfil/módulos) |
| `GET/PUT /api/tenants/:tenantId/sites/:siteId/modules` | Consultar/actualizar configuración modular |
| `GET/POST /api/tenants/:tenantId/admins` | Listar/invitar administradores `CLIENT_ADMIN` del tenant |
| `PATCH /api/tenants/:tenantId/admins/:userId` | Editar nombre/estado activo; incrementa `sessionVersion` e invalida sesiones |
| `POST /api/tenants/:tenantId/admins/:userId/reset-link` | Genera enlace de restablecimiento de un solo uso (2 h); invalida sesiones |
| `GET/POST /api/tenants/:tenantId/sites/:siteId/storefront-credentials` | Listar/emitir credencial Storefront |
| `POST .../storefront-credentials/:credentialId/rotate` | Revoca credencial actual y emite nueva clave |
| `POST .../storefront-credentials/:credentialId/revoke` | Revoca credencial |
| `POST /api/auth/accept-admin-access` | Público: acepta invitación o restablecimiento con `token` + contraseña política 12–72 bytes |

Respuestas de invitación/reset: `delivery: "MANUAL_LINK"`, `emailSent: false`, `activationUrl`, `expiresAt`, `notice`. **No se simula envío de correo**; si SMTP no está configurado, el SUPER_ADMIN entrega el enlace manualmente de forma segura. El enlace se muestra una vez; el token no aparece en logs ni auditoría.

## 4. Credenciales Storefront

- **Identificador público:** `siteId`/`slug`/`domain` del sitio y `keyPrefix` (`unyx_sf_<hex>`); se puede mostrar en frontend/configuración.
- **Credencial privada:** clave completa `unyx_sf_<prefix>.<secret>`; se muestra una sola vez al emitir/rotar. En el servidor solo se guarda `keyHash` SHA-256.
- **Uso:** backend del sitio externo envía `x-storefront-key: <clave completa>` o `Authorization: Bearer <clave>`. Nunca usar variables `VITE_`/`NEXT_PUBLIC_`.
- **Comportamiento:** si un sitio no tiene ninguna credencial, mantiene compatibilidad por `siteKey` (sitios existentes como Pao). Si tiene al menos una credencial (activa o revocada), todas las rutas públicas Storefront exigen una credencial `ACTIVE` válida; las revocadas no permiten volver al modo sin clave. `allowedOrigins` restringe el header `Origin` cuando está presente.
- **Rotación/revocación:** rotar revoca la anterior y crea una nueva; revocar invalida inmediatamente. `lastUsedAt` se actualiza en cada uso autenticado.
- Pruebas de integración comprueban aislamiento entre clientes A/B: la clave de A no autentica en B ni viceversa.

## 5. Almacenamiento

Se reutiliza `StorageConfiguration`/`StorageObject` de Fase 9A.1. Desde la gestión del sitio, el botón **Almacenamiento** selecciona el sitio y abre `/configuracion/almacenamiento`, donde se elige proveedor público/privado (`local`, `s3`, `unyx`), proyecto UNYX Storage existente, API Key cifrada, prueba de conexión, validación de `projectId` y estadísticas. La configuración local es la opción inicial y no requiere credenciales externas. Los cambios se auditan (`STORAGE_CONFIG_UPDATED`) sin guardar secretos en auditoría. No se crean proyectos automáticamente en UNYX Storage ni se escriben proyectos productivos.

## 6. UI y experiencia

- **`/clientes`**: botón **Nuevo cliente**, búsqueda/filtro, estado vacío **Crear primer cliente**, tabla con fecha de creación, sitios, administradores, estado, acciones **Gestionar**, **Dashboard**, **Editar**, **Suspender/Activar** con `ConfirmDialog`. El modal de alta permite crear también el primer sitio y perfil modular; al hacerlo selecciona el sitio y navega al asistente de configuración.
- **`/clientes/:tenantId/gestion`**: datos del cliente, sitios (crear/editar, orígenes, moneda/idioma/zona, entorno, estado, perfil y 10 módulos con checkboxes), acciones de almacenamiento/asistente/credenciales/suspensión, administradores (invitar, activar/desactivar, enlace de restablecimiento) y credenciales Storefront (emitir/rotar/revocar, secreto mostrado una vez con copia).
- **`/configuracion-inicial`**: distingue A (incorporación: cliente/sitio) de B (configuración funcional del sitio existente). Sin clientes → estado vacío **Crear primer cliente**; cliente sin sitios → **Crear primer sitio**; sitio creado → asistente de 17 controles con módulos deshabilitados marcados `NOT_APPLICABLE`.
- **`/activar-admin?token=...`**: página pública para activar/restablecer con política de contraseña y confirmación.
- El selector superior se actualiza automáticamente mediante `TenantContext.activateTenantSite` tras crear cliente/sitio.
- Componentes reutilizados de UNYX Workspace: `Card`, `PageHeader`, `ActionButton`, `ConfirmDialog`, `EmptyState`, `InfoBadge`, `InputField`, `Modal`, `StatusBadge`; responsive y modo claro/oscuro.

## 7. Auditoría y consistencia

Acciones registradas: `TENANT_CREATED`, `TENANT_AND_SITE_CREATED`, `TENANT_UPDATED`, `TENANT_AND_SITE_UPDATED`, `TENANT_SUSPENDED`, `TENANT_ACTIVATED`, `SITE_CREATED`, `SITE_UPDATED`, `SITE_AND_MODULES_UPDATED`, `SITE_MODULES_UPDATED`, `SITE_SUSPENDED`, `SITE_REACTIVATED`, `ADMIN_INVITED`, `ADMIN_UPDATED`, `ADMIN_ACTIVATED`, `ADMIN_DEACTIVATED`, `ADMIN_RESET_LINK_CREATED`, `ADMIN_ACTIVATED_BY_LINK`, `ADMIN_PASSWORD_RESET_BY_LINK`, `STOREFRONT_CREDENTIAL_CREATED/ROTATED/REVOKED`, `STORAGE_CONFIG_UPDATED`.

- Creaciones de cliente+sitio+módulos y sitio+módulos se ejecutan en transacción.
- Unicidad de slug de tenant, slug/dominio de sitio protegida en servicio e índices únicos; conflictos → 409.
- Auditoría probada sin contraseñas, tokens, hashes ni claves privadas.
- No existe eliminación física de clientes con información comercial en la UI/API.
- Endpoints de aprovisionamiento exclusivos `SUPER_ADMIN`; CLIENT_ADMIN mantiene lectura de su propio tenant.
