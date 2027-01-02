# Contrato del proveedor Datafast en UNYX Commerce

**Fecha:** 2026-01-02 · **Fase:** 10D · **Estado:** adaptador implementado con pruebas simuladas; **no certificado contra Sandbox/Producción real de Datafast** (faltan credenciales propias de Pao Barzallo). No se usaron credenciales de Luxviajes.

## 1. Alcance y fuente
Contrato derivado de la auditoría de solo lectura de Luxviajes (`AUDITORIA_DATAFAST_LUXVIAJES.md`, código backend/frontend y `AUDITORIA_DATAFAST.md`/`INTEGRACION_DATAFAST_3DS.md`) y de la abstracción de pagos existente de UNYX Commerce. No se inventan endpoints ni códigos fuera de los identificados en esa referencia; cualquier ampliación requiere documentación oficial de Datafast y pruebas en su Sandbox.

## 2. Configuración multitenant
- Entidad: **PaymentProviderConfig** de Commerce (`tenantId`, `siteId`, `provider="datafast"`, `environment`, `enabled`, `currencies`, `priority`, `accountReference`, `credentialsCiphertext`, `validatedAt`, `lastConfiguredAt`). Credenciales cifradas en reposo (`encryptSecretJson`), nunca devueltas al frontend; respuestas admin muestran solo nombres de campos configurados. Cada cambio se audita en `PaymentConfigHistory` (acción/usuario/campos, sin secretos).
- Campos de credenciales Datafast (JSON guardado desde Pagos → Métodos de pago / Integraciones):
  - `entityId` (obligatorio)
  - `bearerToken` (obligatorio, secreto)
  - `merchantId` (obligatorio; también `customParameters[SHOPPER_MID]`)
  - `terminalId` (obligatorio; también `customParameters[SHOPPER_TID]`)
  - `shopperResultUrl` (obligatorio; URL https de retorno del navegador, p. ej. `https://dev.pbarzallo.unyxsolutions.com/checkout/resultado`; producción `https://www.paobarzallo.com/checkout/resultado`)
  - `baseUrl` (opcional; https; por defecto según ambiente: SANDBOX `https://eu-test.oppwa.com`, PRODUCTION `https://eu-prod.oppwa.com`)
  - `timeoutMs` (opcional 1000–60000; default 30000)
- **Prohibido** guardar `pan`, `cardNumber`, `cvv`, `cvc`, `securityCode`, `expiry*` u otros datos de tarjeta en credenciales o checkout; la validación los rechaza (`prohibited:<campo>` / `CARD_DATA_NOT_ALLOWED`). El widget oficial captura la tarjeta; Commerce nunca recibe PAN/CVV.
- **Sandbox/Producción:** `SANDBOX` requiere `PAYMENTS_SANDBOX_ENABLED=true` en el entorno; `PRODUCTION` permanece bloqueada (`PAYMENTS_PRODUCTION_BLOCKED`, HTTP 403) hasta autorización explícita. No hay credenciales productivas configuradas en esta fase.
- **Permisos:** configuración/rotación/auditoría requieren permisos financieros existentes (admin scope + permiso `cms:publish`/finance según rutas actuales); pruebas de conexión disponibles desde admin.
- **Prueba de conexión:** el contrato identificado no expone ping/health; el adaptador valida presencia de campos, https, base URL y ambiente localmente (`checkConnection`) y lo informa sin simular una conexión remota. No realiza cargos ni consultas externas.

## 3. Creación de sesión de pago (checkout alojado)
- `POST {baseUrl}/v1/checkouts`, `Content-Type: application/x-www-form-urlencoded`, `Authorization: Bearer <bearerToken>`.
- Campos enviados: `entityId`, `amount` (decimal 2 desde `totalCents` del snapshot), `currency` (ISO), `paymentType=DB`, `shopperResultUrl`, `customer.givenName`/`surname` (3–48), `customer.email`, `customer.phone` (7–25), `customer.ip` (server-side), `customer.merchantCustomerId` (server-side), `customer.identificationDocType` (`IDCARD` desde CEDULA/IDCARD/CI; `PASSPORT`, `RUC`, `DNI`, `CE`), `customer.identificationDocId` (cédula/DNI/CE/RUC 10 dígitos; pasaporte alfanumérico 3–20 sin padding), `billing.street1`/`country`, `shipping.street1`/`country`, `customParameters[SHOPPER_VAL_BASE0]`, `...BASEIMP`, `...IVA` (desde configuración fiscal del snapshot; la suma debe igualar el total), `customParameters[SHOPPER_MID]`, `TID`, `ECI=0103910`, `PSERV=17913101`, `VERSIONDF=2`, `risk.parameters[USER_DATA2]=merchantId`, `cart.items[i].name/description/price/quantity`, `merchantTransactionId` (`UNYX-<paymentId>` server-side), y `testMode=EXTERNAL` únicamente en `SANDBOX`.
- Respuesta esperada: `{id, result:{code,description}}`; si hay `id` se guarda como `Payment.externalReference` y `metadata.checkoutId`; se devuelve al BFF `checkoutId` y `widgetBaseUrl` (sin credenciales). Errores 4xx sin checkout se registran como pago fallido; 5xx/429/408/red/timeout quedan inciertos y requieren conciliación (no se reintenta el POST automáticamente para evitar doble checkout/cobro).
- **Frontend:** widget oficial `GET {baseUrl}/v1/paymentWidgets.js?checkoutId={checkoutId}` y `<form class="paymentWidgets" action="{shopperResultUrl}">`; Pao usa el widget con el diseño actual. Nunca se envían tarjetas a Commerce/Pao.

## 4. Verificación de resultado (servidor a servidor)
- `GET {baseUrl}/v1/checkouts/{checkoutId}/payment?entityId={entityId}` con `Authorization: Bearer`.
- Timeout configurable; se reintenta GET (idempotente) una vez ante error de red/5xx/429/408; nunca se declara éxito sin consulta válida.
- Mapeo de estados (códigos del contrato identificado; desconocido = `UNCERTAIN`, nunca `PAID`):
  - `PAID`: `000.000.000`, `000.100.110`, `000.100.112`.
  - `PENDING`: `000.200.*` (checkout creado/en espera; Pagos pendientes no generan pedido).
  - `FAILED`: prefijos `100.*`, `800.*`, `900.*` (y `000.100.*` distinto de los éxitos); rechazo no genera pedido.
  - `UNCERTAIN`: cualquier otro código/respuesta incompleta -> `PENDING_RECONCILIATION`, incidencia de conciliación.
- Validación obligatoria antes de confirmar: `amount` decimal convertido exactamente a centavos == `Payment.amountCents`/`CheckoutSession.totalCents`; moneda == `Payment.currency`; ambiente del proveedor == `Payment.environment`; referencia `checkoutId` coincide con el `Payment` del tenant/site; pertenencia al sitio mediante scope de la sesión (token opaco HMAC + hash). Cualquier mismatch genera `PaymentReconciliation` y no crea pedido.
- **Webhooks:** el contrato identificado en Luxviajes no implementa webhooks Datafast. `verifyWebhook` devuelve `{valid:false, reason:"datafast_webhook_not_supported"}` y `normalizeEvent` devuelve `null`; no se inventan firmas/rutas. La confirmación de negocio es la consulta server-to-server y/o la conciliación programada/admin.

## 5. Reintentos, conciliación e idempotencia
- Una aprobación puede llegar por verificación tras el retorno del navegador, polling, o reconciliación admin; **nunca** por confiar en el retorno ni en parámetros del navegador.
- `CheckoutSession` (token opaco determinístico HMAC por site/idempotencyKey; hash en BD) tiene `idempotencyKey` único por sitio y `orderId` único. `Payment` previo al pedido tiene `orderId=null` y `checkoutSessionId`; `Payment.idempotencyKey` único evita duplicados. `PaymentEvent` registra `verify:<paymentId>:paid` una sola vez.
- Confirmación en dos fases: (1) transacción serializable marca `Payment=PAID` con importe confirmado y persiste el evento aunque falle el pedido; (2) transacción serializable crea **un** pedido (`Order.idempotencyKey=checkout:<sessionId>`, único), vincula `Payment.orderId`, marca sesión `APPROVED`, convierte carrito, registra historial/eventos y outbox `ORDER_RECEIVED`/`PAYMENT_CONFIRMED` con `dedupeKey`. Si (2) falla, el pago queda `PAID` y la sesión `NEEDS_RECONCILIATION` con incidencia `ORDER_CREATION_FAILED`; la recuperación (`reconcileApprovedCheckoutSessions` / endpoint admin `POST /v1/admin/payments/reconciliation/checkout-sessions`) reintenta sin cobrar de nuevo y sin duplicar pedidos/correos/permisos.
- Reintento de pago: solo crea un nuevo `Payment`/`PaymentAttempt` si no existe un intento activo (`PENDING/PROCESSING/AUTHORIZED`) ni un pago `PAID`/`UNCERTAIN/PENDING_RECONCILIATION` pendiente de revisión; conserva snapshot y carrito; sesión expira a los 30 min; un pago aprobado tardío puede recuperarse por verificación/conciliación (para reservas, validar asignación de horario y revisión manual si el hold expiró).
- Si un pago aprobado llega con hold de reserva expirado: no se confirma doble asignación automáticamente; el flujo de pedido de reserva debe verificar disponibilidad y quedar en revisión manual segura (pendiente de implementación completa de reservas Datafast en esta fase).

## 6. Seguridad y PCI
- Credenciales solo backend cifradas; no se exponen en respuestas admin (solo `fields` configurados), frontend, logs (redacción existente) ni outbox. Rotación mediante actualización atómica de credenciales con historial sin valores.
- No se almacenan datos de tarjeta; widget oficial Datafast. **No se declara certificación PCI DSS**: el uso de hosted fields reduce alcance (SAQ A/A-EP según aplique), pero la certificación/validación PCI y 3DS deben confirmarse con Datafast y el adquirente antes de producción.
- Límites temporales: timeout de red configurable (default 30s), reintento solo en consultas GET; sin reintento ciego de POST; secretos y tokens nunca en URLs de salida ni logs.
- Variables de entorno propias de Pao/Commerce no contienen credenciales Datafast: se configuran desde admin cifradas. `PAYMENTS_SANDBOX_ENABLED` controla Sandbox del motor; no usar credenciales de Luxviajes.

## 7. Información pendiente que debe proporcionar Datafast / Pao
- Credenciales Sandbox propias de Pao (`entityId`, `bearerToken`, `merchantId`, `terminalId`) y URLs de retorno registradas.
- Confirmación oficial de códigos de resultado/estados (incluyendo 3DS/SCA), marcas/emisores habilitados y comportamiento de `testMode=EXTERNAL`.
- Confirmación de si el contrato actual expone webhook firmado/consulta recomendada y formato de conciliación/refund; no se asumirá nada no documentado.
- Credenciales y aprobación explícita para Producción (permanece bloqueada en código), requisitos PCI/SAQ y configuración de dominio/HTTPS.
