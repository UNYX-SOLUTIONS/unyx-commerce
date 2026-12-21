# Conciliación, Webhooks y Eventos Internos

## Webhooks
Ruta `POST /api/v1/payments/webhooks/:provider/:configId`. El cuerpo original se captura con `rawBody`; el tenant/sitio surgen de la configuración identificada por `configId` (nunca de `tenantId` del body). El adaptador verifica firma y ventana temporal (Sandbox: HMAC-SHA256 `timestamp.rawBody`, tolerancia 5 min). Firma inválida → `PaymentWebhookEvent REJECTED`, 401 y sin efectos. Evento malformado → 400. Cada recepción guarda hash SHA-256 del cuerpo y headers permitidos (sin datos sensibles). Idempotencia: único por `siteId+provider+environment+externalEventId` y registro `PaymentEvent`; duplicados responden `DUPLICATE_EVENT` sin reprocesar. Se valida pertenencia al pago/config/entorno/importe/moneda; diferencias generan `PaymentReconciliation INCIDENT`, `PENDING_RECONCILIATION` y no confirman. Eventos fuera de orden o posteriores a `PAID` se registran como `IGNORED_OUT_OF_ORDER`.

## Conciliación
`GET /admin/payments/reconciliation` lista pagos `UNCERTAIN`/`PENDING_RECONCILIATION`, reconciliaciones pendientes/incidentes y webhooks fallidos/rechazados. `POST /admin/payments/:id/reconcile` consulta al adaptador (`queryTransaction`) fuera de transacción y aplica el resultado normalizado mediante la misma máquina de estados, registrando evento/auditoría. No existe acción genérica para marcar pagado.

## Outbox transaccional
`OutboxEvent` se crea en la misma transacción Serializable que confirma el pago: `PAYMENT_CONFIRMED` (clave única `payment-confirmed:<paymentId>`) con contrato para Fase 7B: `orderId`, `orderNumber`, `paymentId`, `customerId`, `environment`, `amountCents`, `currency`, `confirmedAt`, `digitalItems[{ orderItemId, productId, productName, digitalAssetId, digitalAssetVersion, quantity }]`. Pedido cancelado con pago tardío genera `PAYMENT_LATE_ON_CANCELLED_ORDER` y no `PAYMENT_CONFIRMED`. No hay envío de correos ni entrega; el consumo del outbox queda para Fase 7B.
