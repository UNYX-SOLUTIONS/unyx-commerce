# PLAN DE LANZAMIENTO PAO BARZALLO — FASE 10A CONSOLIDADA

**Fecha:** 2026-01-02  
**Objetivo:** MVP comercial de Pao Barzallo sobre UNYX Commerce (DEV staging → validación real → PROD). Sin desplegar ni tocar VPS/DNS desde este entorno.

## Arquitectura definitiva (Fase 10B rectificada)
- Headless Commerce: UNYX Commerce expone API comercial; Pao Barzallo es repositorio y despliegue independiente (`https://github.com/UNYX-SOLUTIONS/pao-barzallo.git`, rama `main`).
- Pao contiene frontend en raíz y BFF propio en `server/`; contextos Docker `./server` y `.`; sin dependencias de `unyx_commerce` ni `demos_unyx`.
- Infraestructura definitiva: DEV `/docker/pao-barzallo-dev` (`dev.pbarzallo.unyxsolutions.com`, API `https://api.dev.commerce.unyxsolutions.com`); PROD `/docker/pao-barzallo-prod` (`www.paobarzallo.com`, API `https://api.commerce.unyxsolutions.com`). Frontend y BFF independientes por entorno, credenciales independientes, Traefik, healthchecks, readiness y rollback.
- `deploy-staging.sh` / `deploy-production.sh` en el repo Pao con check/status/rollback, locks por entorno y de build, chequeo de capacidad, `.deployed-version`; preservar `pbarzallo.unyxsolutions.com`.
- INC-18 corregido en Commerce (resolución de imagen efectiva por servicio backend). Detalle en `PROGRESO_LANZAMIENTO_PAO.md` y `FASE10B_RECTIFICACION_PAO_INDEPENDIENTE.md`; guías en `DEPLOY_STAGING_PAO.md` y `DEPLOY_PRODUCTION_PAO.md`.

## Bloques y dependencias
1. **10A.2 (completado local):** BFF reusable, catálogo/CMS/site, sesión/CSRF base, modo Commerce sin fallbacks silenciosos, rutas staging, infraestructura base.
2. **10A consolidada (implementado local):** extender BFF con auth comprador, carrito, checkout, pedidos, pagos Sandbox, cuenta, descargas streaming, reservas/asesorías/ICS; adaptar Pao sin tokens en storage ni URL; plantillas Pao existentes verificadas; portal y confirmaciones usando sesión BFF.
3. **10B (implementado local):** INC-03, INC-09, INC-10, INC-12, INC-14, INC-17 y regresiones; matriz completa en `MATRIZ_INCIDENCIAS_PAO_COMMERCE.md`.
4. **10C (preparado local):** compose DEV/PROD independientes, `deploy-staging.sh`/`deploy-production.sh`, documentación de despliegue/rollback/recursos/transferencia de contenido.
5. **Validación real staging (pendiente, requiere VPS/credenciales reales):** ejecutar checklist y corregir hallazgos antes de go-live.
6. **Producción (no iniciada):** sólo tras aprobación explícita, credenciales/base/Storage independientes y pagos/correo reales autorizados.

## Alcance incluido
Compra digital completa, asesorías/reservas con holds, cuenta/descargas, sandbox payments/webhooks, notificaciones existentes, catálogo/CMS requerido, seguridad BFF, DEV/PROD infra y automatización de despliegue.

## Fuera de alcance
Productos físicos/logística, cupones avanzados (no existen en Commerce), marketplace, fidelidad, nuevos page builders, analítica avanzada, móvil, migración Next.js, marketing no esencial, pasarela real nueva (Datafast u otra) sin aprobación.
Newsletter permanece visual sin simular suscripción exitosa (sin endpoint Commerce).
