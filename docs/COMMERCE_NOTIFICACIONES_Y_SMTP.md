# Notificaciones, Worker y SMTP

## Modelos
`NotificationTemplate` + `NotificationTemplateRevision`, `NotificationRule`, `NotificationJob`, `NotificationDelivery`, `NotificationEvent`, `MailTransportConfig`. `OutboxEvent` ampliado con `maxAttempts`, `lockedAt`, `lockedBy`, `lastError` y estado `PROCESSING`.

## Worker
Proceso independiente (`pnpm --filter @unyx-commerce/backend worker`, servicio Docker `worker`, `WORKER_POLL_MS`). Reclama ítems con `updateMany` condicional (`PENDING → PROCESSING`, incremento de intentos, lease timestamp), recupera leases vencidos (>2 min), reintenta con backoff exponencial hasta `maxAttempts`, deja `FAILED` recuperable tras agotar intentos. El outbox `PAYMENT_CONFIRMED` crea grants y encola notificaciones; `ORDER_RECEIVED` (solo pedidos no exclusivamente digitales), `ORDER_CANCELLED`; `PAYMENT_LATE_ON_CANCELLED_ORDER` no envía correo al comprador. Reprocesar es idempotente por dedupeKey/grant único/eventos.

## SMTP
Interfaz `SmtpMailTransport` (nodemailer) preparada para futuros adaptadores. Configuración por tenant/site/entorno en `MailTransportConfig` (host, puerto, TLS, usuario/contraseña cifrados AES-256-GCM, remitente, reply-to, URL sitio, enabled). Lista permitida `SMTP_ALLOWED_HOSTS` y puertos permitidos; producción bloqueada (`SMTP_PRODUCTION_BLOCKED`). Mailpit local en `127.0.0.1:8025` UI y `mailpit:1025` SMTP. Botón de prueba usa destinatarios de prueba locales; no se reclama SPF/DKIM/DMARC.

## Entregas y limitaciones
`NotificationDelivery` registra destinatario, plantilla/versión, evento, pedido, entorno, fecha, intentos, estado (`PENDING/PROCESSING/ACCEPTED/FAILED/UNCERTAIN/CANCELLED`), ID de transporte y error sanitizado; no guarda cuerpos ni tokens activos. Un mensaje `ACCEPTED` por SMTP no implica recibido/leído. Ante respuesta SMTP incierta tras posible envío se marca `UNCERTAIN` y no se reintenta automáticamente para evitar duplicados; no existe garantía de entrega exactamente-una-vez con SMTP. Fallo de correo no revoca pagos ni grants. No hay seguimiento de aperturas/clics.
