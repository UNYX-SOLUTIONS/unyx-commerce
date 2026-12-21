# Entrega Digital de Productos (Fase 7B)

## Flujo
`PAYMENT_CONFIRMED` (Outbox) → worker reclama con lease atómico → revalida pedido/pago capturado/importe/moneda/entorno/incidencias → verifica `DigitalAsset` exacto del snapshot, existencia y checksum → crea `DownloadGrant` único por `orderItemId` + `DigitalFulfillment` + `FulfillmentEvent` → encola notificación de entrega → SMTP Mailpit local. La entrega se considera habilitada al existir un grant válido; un fallo de correo no revoca el acceso. Órdenes digitales pasan `fulfillmentStatus=DELIVERED` cuando todas sus líneas tienen grant habilitado; pedidos mixtos no se marcan completados.

Se rechaza entrega para pagos pendientes/autorizados/fallidos/inciertos, pedidos cancelados o con incidencias, productos sin archivo/versión/checksum inválido y Sandbox si `PAYMENTS_SANDBOX_ENABLED=false`.

## Modelos
`DownloadGrant` (tenant/site, orderId, orderItemId único, buyerEmail, productId, digitalAssetId+assetVersion, fileName, environment, `policySnapshot`, `maxDownloads` null=ilimitado, `downloadsUsed`, `accessStartsAt/ExpiresAt`, revocación), `DownloadToken` (hash SHA-256, scope DOWNLOAD, expiración, revocación), `DownloadLog`, `DigitalFulfillment`, `FulfillmentEvent`.

## Política
Por producto en `Product.attributes.digitalPolicy { maxDownloads, accessPeriodDays, linkTtlMinutes }`; si no existe se guarda política de prueba explícita `DEFAULT_TEST_DIGITAL_POLICY` (`isDefaultTestPolicy:true`). La política se congela en `policySnapshot` al habilitar el grant; cambios futuros no alteran compras previas. Vigencia del derecho (`accessExpiresAt`) separada de vigencia del enlace (`DownloadToken.expiresAt`); se puede emitir un nuevo enlace mientras el derecho siga vigente.

## Descarga segura
`POST /storefront/sites/:key/downloads/resolve` valida token sin consumir descargas (seguro para previsualizadores; no entrega archivo). `POST /storefront/sites/:key/downloads/:grantId/file` exige `x-download-token`, valida tenant/site/grant/token, verifica archivo privado y checksum antes de responder, incrementa `downloadsUsed` en transacción Serializable con reintento y control atómico de límite, registra `DownloadLog` (éxito/denegado, bytes, ipHash) y responde con `Content-Disposition: attachment`, `Cache-Control: private, no-store`, `nosniff`, `Referrer-Policy: no-referrer`. Un `HEAD`/resolver no consume. Cada descarga completada autorizada cuenta como 1; transferencias interrumpidas después de iniciar respuesta no se descuentan (documentado). Archivos permanecen en `PRIVATE_UPLOAD_DIR` fuera de estáticos públicos. Versión exacta adquirida conservada aunque el producto publique v2.

## Administración de entregas
`GET /admin/commerce/orders/:id/fulfillment`, `POST .../:grantId/resend` (reenviar/regenerar enlaces revocando tokens anteriores + encolar `DOWNLOAD_ACCESS_RENEWED`), `POST .../:grantId/revoke` (revoca grant y tokens para incidencias/reembolsos futuros). Detalle de pedido muestra versión, estado, vigencia, descargas, última descarga, correo, tokens activos e historial de descargas. No existe acción genérica para conceder acceso a pedidos no pagados.

## Recuperación de invitados
`POST /storefront/sites/:key/downloads/recover` con correo responde genérico y envía nuevo enlace solo si existen grants vigentes; no autoriza por número de pedido+correo. Registro con mismo correo convierte cliente invitado a cuenta pendiente de verificación; pedidos anteriores solo quedan accesibles tras verificar el correo.
