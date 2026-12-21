# Validación Entrega Digital, Notificaciones y Portal Pao (Fase 7B)

## Migraciones y entorno
Migraciones `20261221050000_digital_fulfillment_notifications` y `20261221050001_outbox_processing_enum`; respaldo previo en `backups/`; volúmenes preservados. Servicios Docker: `backend`, `frontend`, `postgres`, `mailpit` (UI 8025/SMTP 1025), `worker`.

## Pruebas funcionales ejecutadas
Flujo real con producto ficticio `Guía Prueba Digital 7B` (`prueba-digital-7b-*`), PDF de prueba Versión 1/2, comprador `prueba.entrega@demo.invalid`, pago Sandbox y Mailpit:
- 8 plantillas publicadas, configuración SMTP Sandbox `mailpit:1025` habilitada.
- Pedido + pago capturado Sandbox → webhook `APPLIED` → worker procesa `PAYMENT_CONFIRMED` y `ORDER_RECEIVED` → crea `DownloadGrant` v1/ENABLED y `DigitalFulfillment` ENABLED → `DIGITAL_DELIVERY` **ACCEPTED** → correo capturado en Mailpit con enlace `/mi-cuenta/descargas?token=...`.
- `resolveDownload`: producto v1, entorno SANDBOX, `remaining=2`; descarga 1 HTTP 200 con contenido `% PRUEBA 7B VERSION 1`; dos descargas concurrentes → 200 y 429 (límite 2 respetado atómicamente); `admin fulfillment` muestra ENABLED, v1, descargas 2/2, correo SENT.
- Subida de v2 y publicación del producto: el grant/fulfillment del pedido conserva versión `1` (snapshot histórico).
- Reenvío/regeneración admin: `ok=true`, token anterior responde `410`, nuevo correo `DOWNLOAD_ACCESS_RENEWED` capturado.
- Registro del mismo correo tras compra invitado: `201`; verificación por correo capturado → `verify=true`; login OK; `/account` devuelve el pedido y la descarga (vinculación solo tras verificar titularidad).
- Recuperación de contraseña: correo capturado, reset `200`, contraseña anterior rechazada `401`, nueva contraseña login OK.
- Persistencia: worker y datos sobreviven reinicios de contenedores (worker recupera cola/leases; datos en PostgreSQL/volúmenes).

## Capturas
`commerce-notifications-templates.png`, `commerce-notifications-deliveries.png`, `commerce-template-editor.png`, `commerce-order-fulfillment.png`, `commerce-mailpit-delivery.png`, `commerce-portal-account.png`, `commerce-portal-downloads.png` (regenerada con sesión de cliente verificada).

## Pruebas automatizadas
`notifications.test.ts` (4 pruebas): variables autorizadas, escape HTML/URL segura, 8 plantillas y obligatoriedad de seguridad. Suites backend 71 pruebas OK; frontend UNYX 20; Pao 12. `lint`, `type-check`, `build`, `prisma validate` y `docker compose config` ejecutados OK.

## Limitaciones
- Solo SMTP Sandbox/Mailpit; producción bloqueada; SPF/DKIM/DMARC pendientes de dominio real.
- No entrega automática de guías Pao reales (sin PDF definitivo); se validó con producto/prueba claros.
- Portal Pao: pedidos/descargas reales implementados; perfil demo y “Mis asesorías” siguen informativos/preparados para reservas. UI de cambio de contraseña existe como componente pero no está enlazada aún en `AccountProfilePage` demo.
- No reembolsos/contracargos reales; revocación administrativa preparada.
- Sin seguimiento de aperturas/clics; SMTP sin garantía exactamente-una-vez (incierto no se reintenta automáticamente).
- Persistencia de descargas concurrentes y recuperación tras reinicio verificadas por API/worker; pruebas unitarias adicionales de fulfillment/pagos sobre mocks no se añadieron en esta iteración.
