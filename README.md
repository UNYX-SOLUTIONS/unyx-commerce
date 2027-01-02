# UNYX Commerce

Plataforma propia de **UNYX SOLUTIONS** para administrar sitios web, contenidos,
ecommerce, productos digitales, reservas, pagos y clientes. Diseñada como
plataforma **multicliente** y reutilizable. El primer cliente demo es
**Pao Barzallo**.

Proyecto independiente de UNYX Workspace: base de datos, variables de entorno,
Docker y servicios propios. No reutiliza credenciales, tokens ni datos de
Workspace.

## Documentación

- [Documento maestro funcional v0.27](docs/UNYX_Commerce_Documento_Maestro_v0.27.md)
- [Fase 10D.1 — Estabilización checkout y storefront Pao](docs/FASE10D1_ESTABILIZACION_CHECKOUT.md)
- [Fase 10D — Datafast y checkout del flujo comercial](docs/FASE10D_DATAFAST_CHECKOUT.md)
- [Auditoría Datafast Luxviajes (solo lectura)](docs/AUDITORIA_DATAFAST_LUXVIAJES.md)
- [Contrato proveedor Datafast](docs/CONTRATO_PROVEEDOR_DATAFAST.md)
- [Fase 10C — correcciones derivadas de la validación real en staging](docs/FASE10C_CORRECCIONES_STAGING.md)
- [Fase 10B — rectificación: Pao Barzallo independiente y limpieza selectiva de Commerce](docs/FASE10B_RECTIFICACION_PAO_INDEPENDIENTE.md)
- [Plan de lanzamiento Pao Barzallo (Fase 10A consolidada)](docs/PLAN_LANZAMIENTO_PAO_BARZALLO.md)
- [Matriz de incidencias Pao/Commerce INC-01..38](docs/MATRIZ_INCIDENCIAS_PAO_COMMERCE.md)
- [Validación MVP Pao](docs/VALIDACION_MVP_PAO.md)
- [Progreso lanzamiento Pao](docs/PROGRESO_LANZAMIENTO_PAO.md)
- [Despliegue producción Pao (preparado)](docs/DEPLOY_PRODUCTION_PAO.md)
- [Checklist go-live Pao](docs/CHECKLIST_GO_LIVE_PAO.md)
- [Fase 10A.2: UNYX Storefront BFF y conexión real del catálogo](docs/FASE10A_2_STOREFRONT_BFF.md)
- [Validación Fase 10A.2](docs/VALIDACION_FASE10A_2.md)
- [Despliegue staging Pao Barzallo (BFF + frontend)](docs/DEPLOY_STAGING_PAO.md)
- [Reutilización UNYX Storefront BFF](docs/UNYX_STOREFRONT_BFF_REUTILIZACION.md)
- [Fase 9B.4: seguridad y descarga de archivos digitales](docs/FASE9B_4_SEGURIDAD_DESCARGAS_DIGITALES.md)
- [Validación Fase 9B.4](docs/VALIDACION_FASE9B_4.md)
- [Fase 9B.3: consistencia de imagen y migraciones en el despliegue](docs/FASE9B_3_CONSISTENCIA_MIGRACIONES.md)
- [Validación Fase 9B.3](docs/VALIDACION_FASE9B_3.md)
- [Fase 9B.2: estabilización funcional, integración Storage y UX](docs/FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md)
- [Validación Fase 9B.2](docs/VALIDACION_FASE9B_2.md)
- [Fase 9B.1: automatización definitiva del despliegue](docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md)
- [Fase 9A.2: correcciones derivadas del despliegue real](docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md)
- [Gestión de clientes y aprovisionamiento multitenant (Fase 9B)](docs/GESTION_CLIENTES_MULTITENANT.md)
- [Aprovisionamiento de nuevos clientes y actualización VPS](docs/APROVISIONAMIENTO_NUEVOS_CLIENTES.md)
- [Validación Fase 9B](docs/VALIDACION_FASE9B.md)
- [Despliegue VPS UNYX Commerce](docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md)
- [Instalación y actualizaciones](docs/INSTALACION_Y_ACTUALIZACIONES.md)
- [Validación Docker real](docs/VALIDACION_DOCKER_REAL.md)
- [Integración UNYX Storage](docs/INTEGRACION_UNYX_STORAGE.md)
- [Almacenamiento multitenant](docs/STORAGE_MULTITENANT.md)
- [Migración de archivos](docs/MIGRACION_ARCHIVOS.md)
- [Validación Docker Fase 9A.1](docs/VALIDACION_DOCKER_FASE9A_1.md)
- [Infraestructura UNYX Commerce](docs/INFRAESTRUCTURA_UNYX_COMMERCE.md)
- [Despliegue staging](docs/DESPLIEGUE_STAGING.md)
- [Configuración Traefik](docs/CONFIGURACION_TRAEFIK.md)
- [Almacenamiento y storage providers](docs/ALMACENAMIENTO_Y_STORAGE_PROVIDERS.md)
- [Monitoreo y observabilidad](docs/MONITOREO_Y_OBSERVABILIDAD.md)
- [Validación Docker Fase 9A](docs/VALIDACION_DOCKER_FASE9A.md)
- [Auditoría integral Fase 8.1](docs/AUDITORIA_INTEGRAL_UNYX_COMMERCE.md)
- [Guía del asistente de configuración](docs/GUIA_CONFIGURACION_CLIENTES.md)
- [Seguridad y aislamiento](docs/SEGURIDAD_Y_AISLAMIENTO.md)
- [Despliegue Docker/VPS](docs/DESPLIEGUE_DOCKER_VPS.md)
- [Respaldos y recuperación](docs/BACKUP_Y_RECUPERACION.md)
- [Validación integral Fase 8.1](docs/VALIDACION_INTEGRAL_FASE8_1.md)
- [Reservas: arquitectura y API](docs/BOOKINGS_ARQUITECTURA_Y_API.md)
- [Reservas: servicios y recursos](docs/BOOKINGS_SERVICIOS_Y_RECURSOS.md)
- [Reservas: disponibilidad y concurrencia](docs/BOOKINGS_DISPONIBILIDAD_Y_CONCURRENCIA.md)
- [Reservas: pagos y notificaciones](docs/BOOKINGS_PAGOS_Y_NOTIFICACIONES.md)
- [Validación de reservas Pao](docs/VALIDACION_RESERVAS_PAO.md)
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

## Actualización en VPS (staging)

```bash
cd /docker/unyx-commerce
git pull
bash deploy.sh
```

`deploy.sh` es el punto único de entrada para actualizar UNYX Commerce: valida, respalda y verifica, preserva imágenes y Compose anteriores, construye secuencialmente, aplica solo migraciones Prisma pendientes, actualiza backend/worker/frontend y verifica 4 contenedores healthy, healthchecks internos y HTTPS. Usa `.env.staging` por defecto (`--env`/`--env-file` para otro entorno), no ejecuta `git pull`, seed ni bootstrap, y para producción exige `--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY`. Comandos auxiliares: `bash deploy.sh --check`, `bash deploy.sh --status`, `bash deploy.sh --help`. Detalle en [Fase 9B.1](docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md), [Fase 9B.2](docs/FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md) y [Fase 9B.3](docs/FASE9B_3_CONSISTENCIA_MIGRACIONES.md). La Fase 9B.2 aplica automáticamente la migración de límites/eliminación segura y las variables nuevas tienen defaults compatibles (`MEDIA_MAX_UPLOAD_MB=15`, `DIGITAL_MAX_UPLOAD_MB=100`, `VITE_UPLOAD_TIMEOUT_MS=900000`). La Fase 9B.3 garantiza que `migrate.sh` use siempre la imagen backend recién construida (tag explícito no sobrescribible por `.env`), valida por nombre/checksum las migraciones de repositorio, imagen y `_prisma_migrations`, y hace que `deploy.sh` no trate como no-op un commit con migraciones pendientes; `--check`/`--status` informan el estado `CONSISTENT / PENDING_MIGRATIONS / IMAGE_MISMATCH / MIGRATION_FAILED / SCHEMA_INCONSISTENT / UNVERIFIED`. La Fase 9B.4 corrige la descarga administrativa autenticada de archivos digitales privados (cliente HTTP con `Authorization: Bearer`, streaming con integrity check y headers privados), elimina JWT de sesión de las URLs y añade redacción de credenciales en logs del backend y Nginx; no requiere migraciones Prisma.

## Scripts

| Comando | Descripción |
|---|---|
| `bash deploy.sh` | Actualización/despliegue completo en VPS (respaldo, build, migraciones, healthchecks) |
| `bash deploy.sh --check` | Validaciones previas de solo lectura sin modificar servicios |
| `bash deploy.sh --status` | Versión desplegada, contenedores, healthchecks y último respaldo |
| `node infrastructure/scripts/tests/run-deploy-tests.mjs` | Pruebas automatizadas de `deploy.sh`/`migrate.sh` (38 escenarios, Docker/PostgreSQL simulado) |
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

## Fase 8 — Servicios, Disponibilidad, Calendario y Reservas (implementado)

- **Backend:** modelos Prisma `BookingService`, `BookingResource`, `BookingResourceAssignment`, `AvailabilitySchedule`, `AvailabilityRule`, `AvailabilityException`, `Booking`, `BookingHold`, `BookingStatusHistory`, `BookingEvent`, `BookingQuestion`, `BookingAnswer` y `BookingReminder`; migración `20261230195026_phase8_bookings` con `btree_gist` y restricciones `EXCLUDE USING gist` por recurso/rango de ocupación efectiva.
- **Motor de disponibilidad:** zonas horarias IANA/UTC, reglas múltiples por día, pausas, excepciones/vacaciones/bloqueos/horarios especiales, buffers, anticipación mínima, horizonte, recursos compartidos y rejilla configurable.
- **Administración:** Servicios (`/reservas/servicios`), Disponibilidad (`/reservas/disponibilidad`: horarios, profesionales/recursos, excepciones) y Calendario (`/reservas/calendario`: mensual, semanal, diaria y agenda con filtros, detalle, reprogramación, cancelación, completar/no asistió, enlace de reunión, resolución de incidencias y creación administrativa).
- **Checkout y pagos:** checkout de reserva independiente que reutiliza pedidos, impuestos, motor de pagos, `PAYMENT_CONFIRMED`, outbox y worker; bloqueo temporal configurable (`BOOKING_HOLD_TTL_MINUTES`, 15 min de desarrollo); confirmación solo tras verificación de pago; pagos tardíos/conflictos pasan a `PENDING_RESOLUTION` con conciliación; cancelación pagada marca reembolso pendiente sin ejecutarlo.
- **Notificaciones:** plantillas `BOOKING_RECEIVED`, `BOOKING_CONFIRMED`, `BOOKING_RESCHEDULED`, `BOOKING_CANCELLED`, `BOOKING_REMINDER`, `BOOKING_MEETING_LINK`, `BOOKING_FOLLOW_UP`; recordatorios 24 h/1 h de prueba configurables, cancelados/reprogramados al cambiar la cita.
- **Pao Barzallo:** botones “Agenda ya” conectados al flujo real; checkout de reserva y confirmación; portal **Mis asesorías** con reservas reales, reprogramación/cancelación/ICS/enlace de reunión; **Mi perfil** conectado a API real con cambio de contraseña; contenido demo eliminado de las vistas de cuenta.
- **Datos de desarrollo:** horario y políticas de prueba marcados explícitamente; servicio ficticio “Asesoría de prueba (desarrollo)” oculto de la landing. Los servicios reales de Pao sin configuración comercial/tributaria completa permanecen incompletos y no generan reservas.
- **Validación:** ver `docs/VALIDACION_RESERVAS_PAO.md` y `docs/evidence/phase8-validation.json`. La Fase 7C (pasarela real) sigue pendiente de proveedor/documentación/credenciales oficiales.

## Fase 8.1 — Consolidación, seguridad y preparación para producción

- **Concurrencia unificada:** `BookingOccupancy` + `EXCLUDE USING gist` + triggers sincronizan `Booking` y `BookingHold`; impide solapamientos cruzados y carreras de reprogramación/expiración. Migraciones nuevas: `20261230203714_phase8_1_unified_occupancy`, `20261230210000_phase8_1_occupancy_cascade`.
- **CMS:** preview por página con componentes reales de Pao (landing, páginas internas y legales), cambios reflejados antes de guardar, ETag/caché en páginas internas/legales, identificación clara landing vs interna, historial/restauración verificados.
- **Asistente de configuración:** `/configuracion-inicial` y `GET /api/v1/admin/setup/checklist` con 17 controles calculados desde la base y adaptados al modelo de negocio.
- **Diagnóstico de worker:** `GET /api/v1/admin/system/worker-diagnostics`, `POST /api/v1/admin/system/worker/retry` y pestaña Diagnóstico del worker con datos redactados.
- **Seguridad:** audiencia JWT admin obligatoria, sesiones de comprador con `sessionVersion`/estado activo, scope de notificaciones corregido, Pruebas E2E cruzadas entre tenants (Flujo F).
- **Pao:** flujo digital completo con pago Sandbox, entrega y descarga segura; pedidos/detalle reales; eliminadas páginas demo duplicadas; corregida carrera de “Comprar ahora”.
- **Docker/VPS:** compose base productivo sin PostgreSQL público ni Mailpit + override dev; entornos `.env.development/staging/production.example`; Traefik/healthchecks/límites/logs/no-root/cabeceras; documentado en `docs/DESPLIEGUE_DOCKER_VPS.md`.
- **Respaldos:** scripts de respaldo completo, verificación, restauración aislada y migración controlada; prueba local de restauración en base temporal independiente (63 tablas) sin alterar la principal.
- **Validación:** E2E reales A–F y capturas en `docs/evidence/phase8_1/`, resumen en `docs/VALIDACION_INTEGRAL_FASE8_1.md`. Docker real no está instalado en este host: validaciones Docker/VPS pendientes. Fase 7C sigue pendiente; no declarar producción lista.

## Fase 9A — Infraestructura, contenerización y staging (preparado)

- **Docker/VPS:** compose base con PostgreSQL privado sin puertos, sin Mailpit, salud/límites/logs/redes, labels Traefik `ADMIN_DOMAIN`/`API_DOMAIN`; override dev con Mailpit/Sandbox/loopback; entornos development/staging/production separados; validación Docker real **bloqueada en este host (sin Docker)** y documentada con comandos para host compatible.
- **Almacenamiento:** abstracción `StorageProvider` con local persistente, S3-compatible SigV4 nativo y UNYX Storage stub futuro; públicos vía storage y privados sin URL pública conservando grants/tokens/límites/auditoría; archivos existentes compatibles.
- **Observabilidad:** request-id, logs Pino redactados (sin Authorization/cookies), `/api/health/ready` DB+storage, heartbeat worker, panel superadmin `/sistema/diagnostico` con alertas de colas/incidencias/entrega/reservas y retry seguro; endpoints de sistema solo SUPER_ADMIN.
- **Datafast:** base técnica preparada (webhook HTTPS, rawBody preservado, firma/hash/idempotencia/conciliación/Sandbox separado), sin integración no confirmada.
- **Validación local:** 107 pruebas backend aprobadas (incluye storage/health/observabilidad), E2E A/B/C repetidos, restauración aislada 64 tablas; captura `docs/evidence/phase9a/`. Docker/VPS/staging/DNS pendientes; no producción.

## Fase 9A.1 — UNYX Storage, multitenant y validación bloqueada

- **Docker:** diagnóstico ejecutado: sin ejecutable Docker, sin Docker Desktop/CLI/daemon/contexto, WSL2 no instalado, sin Podman/Rancher. Validación Docker **bloqueada**, no aprobada; se requiere host autorizado con Docker. No se reinstaló ni modificó el sistema; no se tocó VPS/DNS/producción. Ver `docs/VALIDACION_DOCKER_FASE9A_1.md`.
- **UNYX Storage:** contrato real S08 revisado e implementado en `UnyxStorageProvider` (multipart X-API-Key, idempotencia, checksums, descarga, delete, stats, proyecto validado). Configuración cifrada por tenant/sitio, `StorageObject`, panel Configuración → Almacenamiento con permisos, migración dry-run/run/rollback sin borrar originales. Pruebas con mock contractual y archivos ficticios; prueba contra servicio/R2 reales pendiente de URL/API Key de proyecto de pruebas.
- **Estado:** lint/type-check/tests/build/prisma validate ejecutados localmente; validación Docker y UNYX Storage real **no** declaradas aprobadas. No producción.


