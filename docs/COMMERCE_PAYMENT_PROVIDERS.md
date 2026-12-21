# Proveedores de Pago — Contrato de Adaptadores

Interfaz `PaymentProvider` (`apps/backend/src/modules/payments/payments.adapters.ts`): metadatos `id`, `displayName`, `capabilities { createSession, queryStatus, verifyWebhook, cancelSession, refunds, hostedRedirect }`; métodos `createSession`, `queryTransaction`, `verifyWebhook`, `normalizeEvent`, `cancelSession?`, `refund?`, `checkConnection`.

- **Sandbox local (`sandbox_local`)**: único adaptador implementado y listado; habilitado solo con `PAYMENTS_SANDBOX_ENABLED=true` en local/pruebas. Sin llamadas externas ni cargos. Soporta sesión pendiente, estados vía webhook firmado (`authorized/approved/failed/cancelled/expired/uncertain`), consulta de estado, cancelación lógica y verificación de conexión. `simulateCreate` en credenciales Sandbox permite `ok|timeout|connection_error|explicit_fail`; `sandboxQueryStatus` controla el resultado de conciliación.
- **Datafast, Bendo, Nuvei u otros**: no implementados en esta fase; no se muestran como funcionales ni se inventan endpoints/firmas/credenciales. Cada futuro adaptador deberá declarar capacidades reales, documentar su verificación de webhooks (firma, timestamp, replay), normalizar estados y usar mecanismos alojados/seguros del proveedor para no capturar tarjetas en UNYX Commerce.

## Credenciales
Cifradas en AES-256-GCM (`payments.crypto.ts`) con clave `PAYMENT_ENCRYPTION_KEY` (separada de la BD; sobrescribir en producción). Solo se almacenan cifradas; las APIs devuelven `{configured, fields}` sin valores. Logs/auditoría usan campos permitidos y redacción; no se guardan tarjetas, CVV, PIN ni secretos en seeds/frontend/historial. `PaymentConfigHistory` audita cambios sin secretos.

## Entornos
`PRODUCTION` bloqueado en Fase 7A (`PAYMENTS_PRODUCTION_BLOCKED`) para configuración habilitada, creación de pagos y conciliación. Sandbox se etiqueta explícitamente y no contamina indicadores reales.
