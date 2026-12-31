# Validación Fase 9B — Gestión de clientes y aprovisionamiento multitenant

**Fecha:** 2026-12-31  
**Máquina:** local Windows; PostgreSQL local puerto 5434; sin Docker local; sin acceso/modificación al VPS, DNS, Traefik, UNYX Storage productivo ni web de Pao.

## 1. Resultados de pruebas ejecutadas

| Prueba | Comando | Resultado |
| --- | --- | --- |
| Backend unitarias + integración | `pnpm --filter @unyx-commerce/backend test` | **22 archivos / 125 pruebas aprobadas** |
| Frontend | `pnpm --filter @unyx-commerce/frontend test` | **6 archivos / 24 pruebas aprobadas** |
| Pao storefront | `pnpm test` en `paola_luxviajes_demo` | **2 archivos / 12 pruebas aprobadas** |
| Type-check backend | `pnpm --filter @unyx-commerce/backend type-check` | OK |
| Type-check frontend | `pnpm --filter @unyx-commerce/frontend type-check` | OK |
| Lint workspace | `pnpm lint` | OK (backend + frontend) |
| Build workspace | `pnpm build` | 4 tareas correctas (shared-schemas, shared-types, backend, frontend) |
| Prisma validate | `prisma validate --schema prisma/schema.prisma` | Esquema válido |
| Migración 9B en PostgreSQL local | `prisma migrate deploy` + `prisma generate` | Aplicada; 15 migraciones |
| Flujo limpio sin seed | `PHASE9B_CLEAN_DB=1 tsx scripts/phase9b-clean-flow.ts` sobre `unyx_commerce_phase9b_clean` | **16 pasos OK** (evidencia en `docs/evidence/phase9b/`) |
| Reserva Sandbox sobre base temporal limpia | `vitest run tests/bookings.integration.test.ts` con `DATABASE_URL` de la base temporal | **19/19 pruebas aprobadas** (holds, pago Sandbox aprobado/rechazado/tardío, reprogramación, cancelación, ICS, recordatorios) |

Pruebas nuevas de la fase:
- `apps/backend/tests/provisioning.unit.test.ts` (4): seis perfiles modulares sin dependencias inválidas, rechazo de dependencias, normalización a columnas Prisma, política de contraseña 12–72 bytes.
- `apps/backend/tests/phase9b.provisioning.integration.test.ts` (1 caso integral, 12 bloques): alta cliente/sitio, duplicados 409, invitación/activación de administrador, desactivación/activación y reset con invalidación de sesiones, sitio CMS-only con 403 `MODULE_DISABLED` en catálogo/reservas/admin, checklist no aplicable, credenciales Storefront (secreto una vez, hash, 401 sin clave, rotación, revocación, aislamiento A/B), almacenamiento local y auditoría, suspensión cliente/sitio y reactivación, aislamiento multitenant, auditoría sin secretos y sin duplicados.

## 2. Flujo limpio ejecutado (base temporal, sin seed)

Base temporal `unyx_commerce_phase9b_clean`, creada vacía; `prisma migrate deploy` aplicó las 15 migraciones. El script verificó 0 tenants/0 usuarios/0 sitios antes de empezar.

| Paso | Resultado |
| --- | --- |
| 1. Migraciones | Aplicadas externamente con `prisma migrate deploy` |
| 2. Bootstrap SUPER_ADMIN | `createInitialSuperAdmin` creó el SUPER_ADMIN y la segunda ejecución fue idempotente (`created: false`) |
| 3. Login | `POST /api/auth/login` 200 para SUPER_ADMIN |
| 4. Crear cliente A | `POST /api/tenants` 201, tenant `limpio-a-9fe6a7fb`; persistidos razón social, RUC, contacto, país/moneda/zona |
| 5. Crear sitio A | `POST /api/tenants/:id/sites` 201, `sitio-limpio-a-9fe6a7fb`, dominio único, entorno STAGING |
| 6. Configurar módulos | `PUT .../modules` 200, perfil `MIXED`, 10 módulos habilitados, auditoría `SITE_MODULES_UPDATED` |
| 7. Crear administrador A | Invitación 201 con `delivery=MANUAL_LINK`, `emailSent=false`; activación por enlace de un solo uso con contraseña política; login 200 y pertenencia al tenant A |
| 8. Configurar almacenamiento | `PUT /api/v1/admin/storage/config` 200 proveedor/privado `local`; `STORAGE_CONFIG_UPDATED` en auditoría |
| 9. Asistente configuración | `GET /api/v1/admin/setup/checklist` 200, 17 controles, perfil MIXED |
| 10. Página CMS | Página `inicio` creada (201), publicada (200) y visible en Storefront público (200) |
| 11. Producto digital y servicio | Producto `DIGITAL` creado y publicado; producto `BOOKABLE_SERVICE` publicado; `BookingService` creado (201) |
| 12. Compra Sandbox | Archivo digital privado cargado (201), carrito con `canCheckout=true`, pedido `ORD-2026-000001` creado y pago Sandbox aprobado → pedido `PAYMENT_STATUS=PAID` por 1500 USD. Reserva Sandbox validada con `bookings.integration.test.ts` (19/19) sobre la misma base temporal |
| 13. Cliente B y sitio B | `POST /api/tenants` con sitio incluido 201; tenant y sitio independientes |
| 14. Aislamiento cruzado | CLIENT_ADMIN A solo lista su tenant; `GET /tenants/B/sites` 403; `POST /tenants/B/admins` con A 403; aprovisionamiento solo SUPER_ADMIN |
| 15. Suspensión/reactivación | Cliente A suspendido → Storefront 403 `TENANT_SUSPENDED`; reactivado → Storefront 200. Sitio también probado en integración (403 `SITE_SUSPENDED` / reactivación 200) |
| 16. Sin duplicados | Conteos finales: `tenants=2`, `sites=2`, `admins=1`, `pages=1`, `products=2`, `services=1`; 11 eventos de auditoría sin contraseñas, tokens ni claves |

Evidencia ampliada: `docs/evidence/phase9b/evidencia_aprovisionamiento_20261231.md` y `docs/evidence/phase9b/clean_flow_20261231.txt`.

## 3. E2E Playwright

Se añadieron `playwright.config.ts` y `e2e/phase9b.spec.ts` con el flujo de interfaz (login, estado vacío/Crear primer cliente, alta cliente+sitio, perfil modular, asistente, gestión, edición de módulos, invitación con enlace manual, credencial Storefront y navegación a almacenamiento).

**Estado de ejecución: BLOQUEADO / NO EJECUTADO en esta máquina.** El intento de instalar `@playwright/test` con `pnpm add -D -w @playwright/test` superó el tiempo límite sin completar (sin conectividad/caché disponible) y no hay navegador Chromium de Playwright instalado. No se declara aprobado el E2E Playwright. Pendiente ejecutarlo en un entorno con dependencias instaladas y backend/frontend locales levantados contra base limpia.

## 4. Docker / VPS / UNYX Storage

- **No ejecutado en Docker ni VPS:** no se modificó `/docker/unyx-commerce`; no se ejecutaron `docker compose config/build/up`, migración en contenedor, healthchecks Docker ni pruebas Traefik. La actualización queda documentada con comandos exactos en `docs/APROVISIONAMIENTO_NUEVOS_CLIENTES.md`.
- **UNYX Storage real:** no se probó contra proyecto productivo ni se crearon proyectos. La configuración local y el flujo de proveedores existentes se mantienen; la gestión por sitio enlaza con la pantalla ya implementada. No se escribió en buckets productivos.
- **SMTP real:** no configurado; la invitación/restablecimiento usan enlace manual explícito sin simular correo (probado con `emailSent=false`).
- **Pao Barzallo:** no se modificó su repositorio/diseño; pruebas Pao 12/12 sin cambios.

## 5. Limitaciones y pendientes

1. Ejecutar Playwright E2E cuando `@playwright/test` y Chromium puedan instalarse; no está aprobado aún.
2. Ejecutar la actualización manual en `/docker/unyx-commerce` con respaldo previo, conciliando el `docker-compose.yml` local; verificar migración 9B, login SUPER_ADMIN existente y worker.
3. Probar UNYX Storage/Datafast/SMTP reales solo con credenciales/proyecto de pruebas y autorización.
4. La verificación visual responsive/modo oscuro del nuevo panel no se ejecutó con navegador automatizado; el build/type-check/lint y revisión de componentes reutilizados están aprobados.
