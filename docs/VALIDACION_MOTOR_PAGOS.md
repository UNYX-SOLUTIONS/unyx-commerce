# Validación Motor de Pagos (Fase 7A)

## Migraciones y respaldo
Migración `20261221040000_payments_engine` aplicada conservando datos; respaldo previo `backups/`; volúmenes intactos. Configuración Sandbox local de prueba conservada en BD local (claramente identificada, sin secretos reales).

## Pruebas ejecutadas
- **Automatizadas backend**: `payments.test.ts` — cifrado AES-GCM/masking/sanitización sin exponer secretos, transiciones y prevención de regresiones, firma/timestamp de webhook Sandbox, normalización de eventos, sesión Sandbox y timeout. Suites backend OK (ver recuento en el informe final).
- **Funcional Docker real** (producto ficticio `prueba-pagos-*`, comprador `prueba.pagos@demo.invalid`, todo limpiado al finalizar):
  - Configuración Sandbox creada vía admin sin devolver `webhookSecret`; prueba de conexión OK.
  - Pedido real creado; métodos de pago consultados con `x-order-token`; Payment creado con importe tomado del pedido; repetición con misma idempotency key devolvió el mismo Payment (`reused=true`).
  - Webhook firmado `payment.captured` → `APPLIED`, Payment `PAID`, Order `CONFIRMED/PAID`, fulfillment `NOT_APPLICABLE`, Outbox `PAYMENT_CONFIRMED`; entrega no realizada.
  - Webhook duplicado → `DUPLICATE_EVENT`; evento `failed` tardío tras `PAID` → `IGNORED_OUT_OF_ORDER` sin regresión; webhook sin firma → `401`.
  - Diferencia de importe → `INCIDENT:AMOUNT_MISMATCH`, Payment/Order `PENDING_RECONCILIATION`, incidencia registrada.
  - Pedido cancelado + pago válido tardío → Payment `PAID`, Order `CANCELLED`, incidencia `LATE_PAYMENT_CANCELLED_ORDER`; sin activar entrega.
  - Timeout simulado → Payment `UNCERTAIN` con referencia provisional; `POST /reconcile` consultó al adaptador (estado capturado) y confirmó pago/pedido (`APPLIED`).
  - Indicadores: Sandbox separado por moneda (`capturedCents`, `reconciliationCents`); Producción vacío; `Orders.totalPaidCents=0`; aislamiento segundo tenant `403`.
- **Navegador real**: capturas de `Transacciones`, `Métodos de pago`, `Conciliación` y `Detalle de transacción` en `docs/evidence/commerce-payments-*.png` y `commerce-payment-detail.png`.
- `lint`, `type-check`, `test`, `build`, `prisma validate`, `docker compose config`: ejecutados (ver informe).

## Limitaciones
- Solo adaptador `sandbox_local`; Datafast/Bendo/Nuvei no implementados ni simulados.
- Producción bloqueada; sin cobros reales, sin tarjetas, sin reembolsos reales (capacidad declarada no soportada).
- Webhook Sandbox valida firma HMAC local; los mecanismos reales de cada pasarela deberán implementarse según su documentación oficial.
- Entrega digital/correos pendientes de Fase 7B; outbox listo.
- Indicador `totalPaidCents` de clientes queda en 0 hasta que existan pagos reales de producción (no suma Sandbox).
