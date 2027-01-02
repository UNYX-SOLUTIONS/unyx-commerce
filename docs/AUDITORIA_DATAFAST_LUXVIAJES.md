# Auditoría técnica — Datafast en Luxviajes (solo lectura)

**Fecha:** 2026-01-02 · **Fase:** 10D.1  
**Repositorio auditado (consulta, SIN MODIFICAR):** `D:\Trabajos\_UNYX\luxviajes\web\web_luxviajes`  
**Restricciones cumplidas:** no se modificó, commit, push ni desplegó Luxviajes; no se copiaron credenciales comerciales reales; no se leyeron secretos de `.env` reales (solo nombres en `.env.example` y constantes de código/config de ejemplo).

## 1. Componentes encontrados en Luxviajes
- **Backend:** `backend/src/config/datafast.ts`, `backend/src/services/datafast/{datafast.service.ts,datafast.client.ts,types/datafast.types.ts}`, `backend/src/modules/payments/{payment.service.ts,payment.controller.ts,payment.routes.ts}`, documentación `AUDITORIA_DATAFAST.md` y `INTEGRACION_DATAFAST_3DS.md`.
- **Frontend:** `frontend/src/app/pago/[checkoutId]/widget.tsx` (widget embebido oficial), `frontend/src/app/pago/resultado/page.tsx`, `frontend/src/hooks/useDatafastPayment.ts`, `frontend/src/services/payments.ts`.
- **Variables (solo nombres/finalidad):** `DATAFAST_ENTITY_ID`, `DATAFAST_BEARER_TOKEN`, `DATAFAST_MERCHANT_ID`, `DATAFAST_TERMINAL_ID`, `DATAFAST_SHOPPER_RESULT_URL`, `DATAFAST_TEST_BASE_URL`, `DATAFAST_PROD_BASE_URL`, `DATAFAST_CHANNEL_ID` (backend); `NEXT_PUBLIC_DATAFAST_BASE_URL`/`NEXT_PUBLIC_NODE_ENV` (frontend, solo URL pública del widget). Las credenciales viven en backend; el frontend nunca las recibe.

## 2. Creación de checkout y parámetros observados
- `POST {baseUrl}/v1/checkouts` con `application/x-www-form-urlencoded` y `Authorization: Bearer <bearerToken>`.
- Campos usados: `entityId`, `amount` decimal 2, `currency`, `paymentType=DB`, `shopperResultUrl`, `customer.givenName`, `customer.surname`, `customer.ip`, `customer.merchantCustomerId`, `customer.email`, `customer.identificationDocType` (`IDCARD` por defecto), `customer.identificationDocId` (el código previo hacía `padStart(10,"0")`), `customer.phone`, `billing.street1`, `billing.country`, `shipping.street1`/`country` fallback, `customParameters[SHOPPER_VAL_BASE0/BASEIMP/IVA]`, `customParameters[SHOPPER_MID/TID/ECI/PSERV/VERSIONDF]`, `risk.parameters[USER_DATA2]`, `cart.items[i].name/description/price/quantity`, `merchantTransactionId`, `testMode=EXTERNAL` como ayuda de ambiente de pruebas.
- Base URLs observadas: pruebas `https://eu-test.oppwa.com`, producción `https://eu-prod.oppwa.com`.
- Respuesta: `{id: checkoutId, result:{code,description}}`; el widget oficial se carga con `GET {baseUrl}/v1/paymentWidgets.js?checkoutId={checkoutId}` y un `<form class="paymentWidgets">` con marcas soportadas; el navegador es redirigido a `shopperResultUrl`.

## 3. Verificación de resultado observada
- Libre de tarjeta en backend: no hay endpoint que reciba PAN/CVV; el widget/hosted fields de Datafast captura la tarjeta.
- Consulta servidor-a-servidor: `GET {baseUrl}/v1/checkouts/{checkoutId}/payment?entityId=...` (también existen en el código `/v1/query` por `merchantTransactionId` y `/v1/query/{paymentId}`). El frontend consulta estado por `resourcePath`; la confirmación de negocio debe hacerse siempre en backend; la redirección del navegador no debe ser prueba de pago.
- Mapeo de resultados del código existente: códigos de éxito `000.000.000`, `000.100.110`, `000.100.112`; pendientes `000.200.*`; fallos `100.*`, `800.*`, `900.*`; códigos desconocidos no deben considerarse exitosos. No se debe ampliar la lista sin documentación oficial de Datafast.
- No se encontraron webhooks Datafast implementados en Luxviajes; la verificación es por consulta al proveedor. No se debe inventar endpoint ni firma de webhook.
- La conciliación dependía de `paymentId`, `merchantTransactionId`, `resourcePath` y referencias locales; no había un flujo de reconciliación por pedido fallido ni webhook auditado.

## 4. Manejo de estados, errores y reintentos
- El servicio previo consultaba estado y mapeaba aprobado/rechazado/pendiente, pero la creación de pedido/pago estaba acoplada al flujo web de Luxviajes (pedido antes del pago en varios caminos), no al motor genérico multitenant de UNYX Commerce.
- `AUDITORIA_DATAFAST.md` documenta riesgos y bugs: uso de `padStart(10,"0")` para identificaciones (puede alterar pasaportes/cédulas), `merchantCustomerId` derivado de datos del cliente/posible suplantación, formato de importes/impuestos calculado de forma particular (`/1.15`), manejo de Mastercard/emisores, 3DS, servicios `wpwlOptions`, polling del widget, timeout de carga y errores de Datafast que a veces se muestran como HTML dentro del formulario.
- Cliente HTTP previo con timeout/reintentos; los POST de creación no deben reintentarse ciegamente sin idempotencia para evitar checkouts/cobros duplicados.
- No se debe asumir que la implementación anterior es PCI DSS certificada: Luxviajes usa widget/hosted fields (reduce alcance PCI SAQ A/A-EP), pero no existe certificación emitida por este proyecto; debe validarse con Datafast/adquirente antes de producción.

## 5. Reutilizable / adaptación / riesgos
| Componente | Clasificación | Decisión en UNYX Commerce |
|---|---|---|
| Contrato de endpoints `/v1/checkouts`, `/v1/checkouts/{id}/payment`, widget `paymentWidgets.js`, campos y base URLs test/prod | Reutilizable como referencia técnica | Implementado en `DatafastPaymentProvider` (`payments.adapters.ts`) dentro del motor de pagos, sin copiar código de Luxviajes ni credenciales |
| Mapa de códigos de resultado | Reutilizable acotado | Solo códigos documentados arriba; desconocidos = `UNCERTAIN`, nunca éxito |
| `padStart(10,"0")` de identificación | Riesgo / no reutilizar tal cual | Validación estricta: cédula/RUC 10 dígitos, pasaporte alfanumérico 3-20 sin padding silencioso |
| `merchantCustomerId` desde frontend | Riesgo de suplantación | Generado server-side desde customerId autenticado o hash del scope/email; nunca confiado del navegador |
| Cálculo de impuestos `/1.15` hardcodeado | Riesgo fiscal | **No reutilizado**: se toma el desglose tributario configurado por el snapshot de Commerce (`base0/baseImp/iva`) y se valida que sume el total |
| Pedido antes del pago / estados acoplados al frontend | Limitación / rediseño requerido | Nuevo flujo Commerce `CheckoutSession` + Payment previo; pedido solo tras pago confirmado server-side; pagos pendientes/rechazados no generan pedido |
| Widget/estilos/marcas y `wpwlOptions` | Referencia visual/técnica | Pao usa el widget oficial con baseUrl y checkoutId entregados por Commerce; diseño Pao conservado; sin dependencias de Luxviajes en runtime |
| Webhooks | No implementados en Luxviajes | No se inventan; verificación oficial por consulta server-to-server; conciliación por job/admin |
| Conciliación/reintentos | Parcial/limitado | Nuevo flujo idempotente con `CheckoutSession`, `Payment`, `PaymentAttempt`, `PaymentEvent`, `PaymentReconciliation`, outbox y recuperación de pagos aprobados sin pedido |
| Prueba de conexión | No hay ping documentado en el código previo | Datafast valida configuración/credenciales localmente; no se afirma conexión remota sin endpoint oficial |

## 6. Conclusión de auditoría
La implementación de Luxviajes sirve como **referencia del contrato Datafast** (URLs, parámetros, widget, consulta de estado y códigos), pero **no debe copiarse literalmente**: contenía acoplamiento al pedido previo, riesgos de identificación/merchantCustomerId, impuestos hardcodeados y ausencia de webhook oficial. En UNYX Commerce se implementa un adaptador multitenant independiente, con credenciales cifradas por tenant/site, sin reutilizar credenciales de Luxviajes y con verificación/persistencia server-side.
