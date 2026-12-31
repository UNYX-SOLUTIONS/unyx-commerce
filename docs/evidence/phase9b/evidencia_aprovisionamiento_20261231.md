# Evidencia de aprovisionamiento — Fase 9B (2026-12-31)

**Entorno:** base PostgreSQL temporal limpia `unyx_commerce_phase9b_clean` (creada vacía, 15 migraciones con `prisma migrate deploy`, sin seed de contenido).  
**Script:** `apps/backend/scripts/phase9b-clean-flow.ts` con `PHASE9B_CLEAN_DB=1`.  
**Resultado:** `PHASE9B_CLEAN_FLOW: OK` (16 pasos).

## Registro de creación y verificación

- **Cliente A:** `limpio-a-9fe6a7fb` — nombre comercial, razón social, RUC, correo, teléfono, país EC, moneda USD, zona America/Guayaquil; estado ACTIVE. Auditoría `TENANT_CREATED`.
- **Sitio A:** `sitio-limpio-a-9fe6a7fb` — dominio `sitio-a-9fe6a7fb.phase9b.invalid`, orígenes autorizados HTTPS, locale `es-EC`, moneda USD, zona America/Guayaquil, entorno STAGING, estado ACTIVE. Auditoría `SITE_CREATED`.
- **Configuración modular:** perfil `MIXED`, módulos habilitados: CMS, CATALOG, DIGITAL_PRODUCTS, PHYSICAL_PRODUCTS, SERVICES, BOOKINGS, PAYMENTS, NOTIFICATIONS, BUYER_MANAGEMENT, DIGITAL_DELIVERY. Respuesta 200 y auditoría `SITE_MODULES_UPDATED`.
- **Administrador A:** invitado con correo `admin-a-<suffix>@phase9b.invalid`, `role=CLIENT_ADMIN`, `active=false`; enlace de activación manual (`delivery=MANUAL_LINK`, `emailSent=false`, 72 h); token solo persistido como hash; activación con contraseña política 12–72 bytes; login exitoso y `tenantId` correspondiente a Cliente A. Auditoría `ADMIN_INVITED` y `ADMIN_ACTIVATED_BY_LINK`.
- **Almacenamiento:** proveedor público y privado `local` configurado para Sitio A; auditoría `STORAGE_CONFIG_UPDATED` sin credenciales en metadata.
- **Asistente de configuración:** `GET /api/v1/admin/setup/checklist` devolvió 17 controles con perfil `MIXED`.
- **Página CMS:** `inicio` creada, publicada y servida por Storefront público (`GET /api/v1/storefront/sites/sitio-limpio-a-.../pages/inicio` → 200).
- **Productos:** producto digital publicado y archivo privado `.txt` cargado; producto `BOOKABLE_SERVICE` publicado y `BookingService` creado. Compra digital Sandbox: pedido `ORD-2026-000001`, total 1500 USD, `paymentStatus=PAID`. Reserva Sandbox: `bookings.integration.test.ts` 19/19 sobre la misma base temporal.
- **Cliente B:** `limpio-b-9fe6a7fb` con sitio `sitio-limpio-b-9fe6a7fb`; ambos creados en una transacción con su configuración modular informativa.
- **Aislamiento:** CLIENT_ADMIN A lista únicamente Cliente A; accesos a `/tenants/B`, `/tenants/B/sites` y `POST /tenants/B/admins` responden 403; `GET /api/tenants/meta/profiles` con A responde 403; credencial Storefront de A no autentica en B y viceversa (probado en integración).
- **Suspensión:** Cliente A suspendido bloquea Storefront (`403 TENANT_SUSPENDED`); reactivación restaura `200`. Sitio suspendido bloquea (`403 SITE_SUSPENDED`) y conserva lectura administrativa (integrado en `phase9b.provisioning.integration.test.ts`).
- **Sin duplicados:** `tenants=2`, `sites=2`, `admins=1`, `pages=1`, `products=2`, `services=1`; intento de slug/dominio duplicado responde 409; 11 eventos de auditoría del flujo limpio sin contraseñas, tokens, hashes ni claves privadas.

## Notas

- No se incluyen secretos, tokens de activación, claves privadas Storefront ni contraseñas.
- La base temporal se utilizó solo para validación local y no forma parte de staging ni producción.
- El E2E Playwright y la ejecución Docker/VPS real no se ejecutaron; ver `docs/VALIDACION_FASE9B.md`.
