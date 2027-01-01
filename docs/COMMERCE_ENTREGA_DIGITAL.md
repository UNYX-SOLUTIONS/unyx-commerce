# Entrega Digital de Productos (Fase 7B)

## Flujo
`PAYMENT_CONFIRMED` (Outbox) → worker reclama con lease atómico → revalida pedido/pago capturado/importe/moneda/entorno/incidencias → verifica `DigitalAsset` exacto del snapshot, existencia y checksum → crea `DownloadGrant` único por `orderItemId` + `DigitalFulfillment` + `FulfillmentEvent` → encola notificación de entrega → SMTP Mailpit local. La entrega se considera habilitada al existir un grant válido; un fallo de correo no revoca el acceso. Órdenes digitales pasan `fulfillmentStatus=DELIVERED` cuando todas sus líneas tienen grant habilitado; pedidos mixtos no se marcan completados.

Se rechaza entrega para pagos pendientes/autorizados/fallidos/inciertos, pedidos cancelados o con incidencias, productos sin archivo/versión/checksum inválido y Sandbox si `PAYMENTS_SANDBOX_ENABLED=false`.

## Modelos
`DownloadGrant` (tenant/site, orderId, orderItemId único, buyerEmail, productId, digitalAssetId+assetVersion, fileName, environment, `policySnapshot`, `maxDownloads` null=ilimitado, `downloadsUsed`, `accessStartsAt/ExpiresAt`, revocación), `DownloadToken` (hash SHA-256, scope DOWNLOAD, expiración, revocación), `DownloadLog`, `DigitalFulfillment`, `FulfillmentEvent`.

## Política
Por producto en `Product.attributes.digitalPolicy { maxDownloads, accessPeriodDays, linkTtlMinutes }` con validación Zod en backend y UI; `resolveDigitalPolicy` aplica la precedencia: política del producto → columnas del `DigitalAsset` (compatibilidad) → `DEFAULT_TEST_DIGITAL_POLICY` (3 descargas / 30 días, `isDefaultTestPolicy:true`). La política se congela en `policySnapshot` al habilitar el grant; cambios futuros no alteran compras previas. Vigencia del derecho (`accessExpiresAt`) separada de vigencia del enlace (`DownloadToken.expiresAt`); se puede emitir un nuevo enlace mientras el derecho siga vigente.

**Semántica de valores (Fase 9B.2):** `maxDownloads`: vacío/`null` = ilimitado; `0` = sin descargas; `N` = máximo de descargas del comprador. `accessPeriodDays`: vacío/`null` = sin vencimiento; `0` = el acceso vence al emitirse; `N` = días de acceso. `linkTtlMinutes`: 5–1440.

**UI Fase 9B.2:** la pestaña Archivo digital guarda y recarga la política del producto (borrador y publicado), muestra textos reales (sin “futuro”), límite dinámico del archivo, progreso/cancelación/reintento y ayuda explícita de valores vacío/0/N. La descarga administrativa (`GET /admin/commerce/products/:id/assets/:assetId/download`) no crea grant ni incrementa `downloadsUsed`, se identifica con `X-Download-Kind: admin` y no consume el límite del comprador. La carga digital valida límite PDF hasta 100 MB (configurable por sitio/global, sujeto al límite real de Storage) y evita versiones duplicadas si la versión activa tiene el mismo checksum.

## Descarga segura
`POST /storefront/sites/:key/downloads/resolve` valida token sin consumir descargas (seguro para previsualizadores; no entrega archivo). `POST /storefront/sites/:key/downloads/:grantId/file` exige `x-download-token`, valida tenant/site/grant/token, verifica archivo privado y checksum antes de responder, incrementa `downloadsUsed` en transacción Serializable con reintento y control atómico de límite, registra `DownloadLog` (éxito/denegado, bytes, ipHash) y responde con `Content-Disposition: attachment`, `Cache-Control: private, no-store`, `nosniff`, `Referrer-Policy: no-referrer`. Un `HEAD`/resolver no consume. Cada descarga completada autorizada cuenta como 1; transferencias interrumpidas después de iniciar respuesta no se descuentan (documentado). Archivos permanecen en `PRIVATE_UPLOAD_DIR` fuera de estáticos públicos. Versión exacta adquirida conservada aunque el producto publique v2.

## Administración de entregas
`GET /admin/commerce/orders/:id/fulfillment`, `POST .../:grantId/resend` (reenviar/regenerar enlaces revocando tokens anteriores + encolar `DOWNLOAD_ACCESS_RENEWED`), `POST .../:grantId/revoke` (revoca grant y tokens para incidencias/reembolsos futuros). Detalle de pedido muestra versión, estado, vigencia, descargas, última descarga, correo, tokens activos e historial de descargas. No existe acción genérica para conceder acceso a pedidos no pagados. Las versiones históricas con grants emitidos o productos publicados no se pueden eliminar; la eliminación de versiones históricas sin grants usa el flujo seguro de Fase 9B.2 (referencia local conservada si Storage rechaza el borrado remoto).

## Recuperación de invitados
`POST /storefront/sites/:key/downloads/recover` con correo responde genérico y envía nuevo enlace solo si existen grants vigentes; no autoriza por número de pedido+correo. Registro con mismo correo convierte cliente invitado a cuenta pendiente de verificación; pedidos anteriores solo quedan accesibles tras verificar el correo.
