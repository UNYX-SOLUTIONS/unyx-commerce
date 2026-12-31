# Validación integral Fase 8.1

**Fecha:** 2026-12-30  
**Entorno local:** Windows, PostgreSQL real local (puerto 5434), backend `http://localhost:3001`, admin `http://localhost:5173`, Pao `http://localhost:5174`, Mailpit real `127.0.0.1:1025/8025`.  
**Docker:** no instalado en esta máquina; validación Docker/VPS y `docker compose config` quedan pendientes y **no se afirman ejecutadas**.

## 1. Calidad y pruebas automatizadas

| Verificación | Resultado |
|---|---|
| `pnpm --filter @unyx-commerce/backend exec prisma validate` | Válido |
| `pnpm type-check` (monorepo) | Aprobado |
| `pnpm lint` (monorepo) | Aprobado |
| `pnpm build` (monorepo) | Aprobado |
| Backend tests (`pnpm --filter @unyx-commerce/backend test`) | **100/100 pruebas aprobadas** en 14 archivos (incluye 19 de integración de reservas/concurrencia y 2 de Fase 8.1) |
| Frontend admin tests | Aprobadas 24/24 |
| Pao type-check / tests / build | Aprobados (12/12 pruebas Pao) |
| Restauración aislada local | 63 tablas restauradas, base temporal eliminada, base principal intacta (`docs/evidence/phase8_1-restore-test.json`) |

## 2. Pruebas de concurrencia real (PostgreSQL, no mocks)

En `apps/backend/tests/bookings.integration.test.ts` (Suite Fase 8.1):

- Dos holds simultáneos sobre el mismo recurso/horario → exactamente uno gana; el otro `409 SLOT_UNAVAILABLE`.
- Hold sobre reserva confirmada y reserva directa sobre hold activo → rechazados por `BookingOccupancy_resource_no_overlap` (restricción unificada).
- Reprogramación concurrente vs nueva reserva sobre el mismo horario → una sola gana.
- Reserva administrativa concurrente vs hold público → una sola gana.
- Expiración de hold/reserva vs confirmación de pago simultánea → estado final `CONFIRMED` o `PENDING_RESOLUTION`, sin duplicar reserva ni historia.
- Además: reprogramaciones concurrentes entre dos reservas, pago tardío con recurso ocupado, liberación de hold, buffers y solapamientos parciales.

## 3. Flujos E2E reales ejecutados (Playwright/Chromium + API + Mailpit)

Evidencias JSON y capturas en `docs/evidence/phase8_1/`.

| Flujo | Resultado | Evidencia |
|---|---|---|
| **A. CMS**: editar página interna → preview real antes de guardar → guardar borrador sin publicar → publicar → verificar sitio Pao → ETag 304 → restaurar revisión original y republicar | **Pasó** | `e2e-flow-a-cms.json`, `cms-editor-preview-interna.png`, `cms-publico-sobre-mi-actualizado.png` |
| **B. Producto digital**: catálogo con producto ficticio dev → producto → carrito/Comprar ahora → checkout → pedido pendiente → pago Sandbox firmado → confirmación → correo Mailpit → descarga PDF segura con token → Mis descargas → intento sin token rechazado | **Pasó** | `e2e-flow-b-digital.json`, `e2e-flow-b-*.png`, `e2e-flow-b-archivo-descargado.pdf` |
| **C. Asesoría**: servicio dev → calendario público → hold → checkout → pago Sandbox → confirmación → Mis asesorías → detalle → descarga ICS → calendario administrativo y detalle | **Pasó** | `e2e-flow-c-asesoria.json`, `e2e-flow-c-*.png`, `e2e-flow-c-reserva.ics` |
| **D. Administración**: pedido digital (PAID/DELIVERED), cliente, fulfillment con email SENT, reserva confirmada/pagada, historial, recordatorios, plantillas, diagnóstico worker + capturas de pedido/reserva/diagnóstico | **Pasó** | `e2e-flow-d-admin.json`, `e2e-flow-d-admin-*.png` |
| **E. Gestión de cuenta**: registro → correo verificación → verificación → login bloqueado antes/verificado después → perfil real editado → cambio de contraseña con rechazo de anterior → recuperación por correo → restablecimiento → login con nueva contraseña | **Pasó** | `e2e-flow-e-cuenta.json`, `e2e-flow-e-*.png` |
| **F. Aislamiento multicliente**: 23 intentos cruzados entre Pao y tenant B (páginas, productos, pedidos, assets, fulfillment, reservas, grants, configuraciones, tokens de distinta audiencia, orden pública sin token) con controles positivos | **Pasó** (todos bloqueados; tenant B eliminado tras la prueba) | `e2e-flow-f-aislamiento.json` |

Capturas adicionales: `admin-asistente-configuracion.png`, `admin-asistente-mobile.png`.

## 4. Hallazgos corregidos durante la validación

- Preview CMS fallaba por hooks condicionales en `EditorPage` (detectado al ejecutar Flujo A y corregido).
- Scope de notificaciones devolvía 200 en cruce de sitio/tenant (detectado en Flujo F y corregido a 403).
- FK de `BookingOccupancy` impedía eliminar tenant/recursos (detectado en limpieza de Flujo F y corregido con migración cascade).
- Flujo digital Pao sin pago/entrega y páginas demo duplicadas (corregido y validado en Flujo B).
- Carrera de “Comprar ahora” (corregida esperando la API de carrito).
- Confirmaciones nativas `window.confirm` reemplazadas por `ConfirmDialog` compartido.

## 5. Limitaciones y pendientes declarados

- **No se ejecutó Docker** (`docker compose config`, build/up, restored con pg_dump): preparado y documentado en `DESPLIEGUE_DOCKER_VPS.md`; validar en VPS/host con Docker.
- Fase 7C pasarela real pendiente; no se conectó ningún proveedor real ni se enviaron correos externos.
- Los datos comerciales reales de Pao con impuestos/precios/visas pendientes no se modificaron ni inventaron; los servicios resultantes permanecen incompletos. La validación funcional usó productos/servicios ficticios `devTest`.
- No se validó aún SMTP productivo real, proveedores externos de reunión, calendarios bidireccionales, reembolsos reales, capacidad >1 ni carritos mixtos.
- Por lo anterior, **la plataforma no se declara lista para producción**.
