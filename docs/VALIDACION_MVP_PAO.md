# VALIDACIÓN MVP PAO BARZALLO — Evidencias locales

**Fecha:** 2026-01-02  
**Naturaleza:** pruebas locales con upstream simulado/mocks; **no sustituyen** validación real en staging (Docker/PostgreSQL/UNYX Storage/navegador no disponibles localmente). No se conectó al VPS.

## Ejecutado
- **BFF:** `pnpm --dir server type-check`, `build`, `test`: **34/34** (26 base 10A.2 + 8 flujos comerciales: sesión/cookies/CSRF, login sin JWT expuesto, carrito con token server-side, checkout/pedidos/pagos sandbox, descarga comprador streaming, reservas hold/checkout/confirmación/ICS, auth obligatoria).
- **Pao frontend:** `type-check`, `build`, `test`: **57/57** (23 frontend + 34 BFF por descubrimiento Vitest), incluyendo routing/modos, BFF client, precios, slug, hero/DemoHero.
- **Commerce backend:** `type-check`, `lint`, `build` OK; suite no-DB: **165 aprobadas / 4 fallidas** (169); las 4 fallas son exclusivamente por PostgreSQL local ausente (`bootstrapAdmin`, `health /ready`, `observability` ×2). Nuevas: `publishState.test.ts` (3) y `portalDownload.test.ts` (13, incluye streaming comprador y límites/concurrencia).
- **Commerce frontend:** `type-check`, `lint`, `build` OK; `money.test.ts` (3) OK; suite completa **39/39**.
- **Compose:** `docker compose -f docker-compose.staging.yml --env-file <ficticio> config --quiet` OK; `docker-compose.production.yml` ídem OK.
- **Scripts despliegue:** `bash -n` OK; `deploy-staging.sh --help`, `deploy-production.sh --help` OK; producción sin autorización se rechaza.
- **Seguridad:** bundle Pao sin `x-storefront-key`/`UNYX_STOREFRONT_KEY`; BFF no devuelve JWT/tokens; cookies HttpOnly/Secure/SameSite; CSRF/Origin probados; 401/403/500 no cacheados; proxy confiable restringido a CIDR y spoof izquierdo ignorado.

## No ejecutado / limitaciones
- Sin daemon Docker: no `docker build`/`compose up` reales ni prueba de Nginx/Traefik reales.
- Sin PostgreSQL local en `localhost:5434`: integraciones backend que requieren DB y E2E compra/reserva real no ejecutadas.
- Sin UNYX Storage/R2 real ni credencial Storefront real: `/ready`, catálogo, imágenes, PDFs y correos reales quedan pendientes en staging.
- Sin Playwright/Chromium: verificación visual/responsive, almacenamiento del navegador y flujos reales E2E pendientes.
- Pasarelas reales: auditar provisión/configuración en Commerce; sólo Sandbox validado por diseño; Datafast no asumida ni habilitada.
- Notificaciones: plantillas Pao y motor outbox/worker existentes; envío SMTP real sólo tras configuración/autorización.

## Checklist mínimo staging
Ver `CHECKLIST_GO_LIVE_PAO.md`; cubre despliegue DEV con `deploy-staging.sh`, compra digital Sandbox, pago rechazado/pendiente, webhook duplicado, descarga autorizada/límite/expiración/otro comprador, reserva/doble reserva/hold expirado, aislamiento, sesiones/CSRF, logs sin secretos, modo demo, regresión visual y rollback.
