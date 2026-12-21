# Motor Centralizado de Pagos — Arquitectura y API (Fase 7A)

## Modelos Prisma
Migración `20261221040000_payments_engine`: `PaymentProviderConfig`, `PaymentConfigHistory`, `Payment`, `PaymentAttempt`, `PaymentEvent`, `PaymentWebhookEvent`, `PaymentStatusHistory`, `PaymentReconciliation`, `OutboxEvent`; ampliación de `PaymentStatus` (`AUTHORIZED`, `CANCELLED`, `EXPIRED`, `UNCERTAIN`, `PENDING_RECONCILIATION`). Todo aislado por tenant/site. Respaldo previo `backups/` y volúmenes preservados.

## Estados y transiciones
Internos de Payment: `PENDING`, `PROCESSING`, `AUTHORIZED`, `PAID` (capturado), `FAILED`, `CANCELLED`, `EXPIRED`, `UNCERTAIN`, `PENDING_RECONCILIATION`, `PARTIALLY_REFUNDED`, `REFUNDED`. Transiciones definidas en `payments.state.ts`; `PAID` no puede regresar; eventos tardíos quedan `IGNORED_OUT_OF_ORDER`. `AUTHORIZED` no habilita entrega. Order.paymentStatus refleja el estado financiero mapeado; Order.status solo pasa a `CONFIRMED` con captura válida. Cancelación/expiración/fallo no borran el pedido.

## APIs
Públicas (con `x-order-token` del pedido): `GET /api/v1/storefront/sites/:siteKey/orders/:orderNumber/payment-methods`, `POST .../payments` (idempotencia), `GET .../payments/:paymentId`. Webhook: `POST /api/v1/payments/webhooks/:provider/:configId` (cuerpo original, firma del adaptador, rate limit).
Admin: `/api/v1/admin/payments/providers`, `POST/PUT /configs`, `POST /configs/:id/test`, `GET /configs/:id/history`, `GET /`, `GET /reconciliation`, `GET /:id`, `POST /:id/reconcile`. Configuración/reconciliación requieren permiso de publicación; lectura requiere permiso CMS; roles granulares financieros quedan para gestión de usuarios.

## Creación e idempotencia
El importe se toma siempre del snapshot `Order.totalCents/currency`; nunca del frontend. Se valida pedido `PENDING_PAYMENT` no pagado, config habilitada, moneda admitida, entorno permitido. `idempotencyKey` único por sitio; solicitud repetida devuelve el mismo Payment; existe un solo Payment activo por pedido/config. El registro inicial del intento se confirma en BD antes de llamar al proveedor (sin transacción abierta durante la llamada externa); timeout/error de conexión se registra como `UNCERTAIN`, no como fallo, con `PaymentReconciliation` pendiente y referencia externa cuando el adaptador puede haberla creado. La conciliación consulta al proveedor antes de permitir reintentos.

## Confirmación e integración con pedidos
Solo webhooks firmados o consulta de conciliación del adaptador pueden confirmar. Se valida pago por tenant/site/provider/config/environment/referencia, importe, moneda y entorno; diferencias crean incidencia (`AMOUNT_MISMATCH`, `CURRENCY_MISMATCH`, `ENVIRONMENT_MISMATCH`) y bloquean la confirmación con `PENDING_RECONCILIATION`. Captura válida actualiza Payment `PAID`, `confirmedAmountCents`, Order `paymentStatus=PAID`, Order status `CONFIRMED` si estaba pendiente, historial, evento `PAYMENT_CONFIRMED` y Outbox idempotente `PAYMENT_CONFIRMED` con `dedupeKey`. `fulfillmentStatus` no cambia; no se entregan archivos. Pago válido sobre pedido cancelado: Payment `PAID`, Order permanece `CANCELLED`, incidencia `LATE_PAYMENT_CANCELLED_ORDER`, evento de pedido y outbox `PAYMENT_LATE_ON_CANCELLED_ORDER`, sin entrega.

## Indicadores
`GET /admin/payments` devuelve indicadores separados por entorno y moneda (`sandbox` vs `production`) con pendiente/autorizado/capturado/reembolsado/conciliación. `Orders.totalPaidCents` suma únicamente Payments `PRODUCTION` `PAID`; Sandbox nunca se suma a ventas reales. Producción permanece bloqueada en Fase 7A.
