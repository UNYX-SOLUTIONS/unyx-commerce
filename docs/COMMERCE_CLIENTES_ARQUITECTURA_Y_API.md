# Clientes, Carrito, Checkout y Pedidos — Arquitectura y API (Fase 6)

## Modelos
`Customer` (tenant/site, datos mínimos, `accountStatus GUEST|ACTIVE|DISABLED`, `emailVerifiedAt`, preferencias, direcciones JSON opcionales, sin tarjetas), `Cart` (`guestTokenHash` seguro no predecible, `customerId` opcional, expiración 30 días, estados ACTIVE/CONVERTED/ABANDONED), `CartItem`, `Order` (número legible único por sitio, buyer/billing snapshot JSON, importes en centavos, estados independientes, términos, idempotencyKey, token público hasheado, referencias futuras de pago), `OrderItem` (snapshot histórico inmutable con producto, SKU, tipo, imagen, precio, impuesto, asset digital/versión), `OrderStatusHistory`, `OrderEvent`, `OrderSequence` (correlativo atómico por sitio/año).

## Estados
- Pedido: `PENDING_PAYMENT`, `CONFIRMED`, `PROCESSING`, `COMPLETED`, `CANCELLED`.
- Pago: `PENDING`, `PROCESSING`, `PAID`, `FAILED`, `VOIDED`, `PARTIALLY_REFUNDED`, `REFUNDED`.
- Entrega: `PENDING`, `PROCESSING`, `DELIVERED`, `FAILED`, `NOT_APPLICABLE`.
Solo se habilita creación (`PENDING_PAYMENT`/`PENDING`) y cancelación administrativa de pedidos pendientes. No existe acción para marcar pagado ni entregar archivos.

## APIs públicas (`/api/v1/storefront/sites/:siteKey`)
- `POST/GET/DELETE /cart`, `POST /cart/items`, `PATCH/DELETE /cart/items/:itemId`, `POST /cart/validate`, `POST /cart/merge`.
- Token de invitado opaco por header `x-cart-token` (almacenado hasheado SHA-256).
- `POST /checkout` (idempotencia con `idempotencyKey`, revalidación de carrito/precios/impuestos, transacción Serializable).
- `GET /orders/:orderNumber` con `x-order-token` (token seguro derivado de idempotencia, hash en BD); errores 404 genéricos para evitar enumeración.
- `POST /customers/register|login|recover` (JWT audiencia `customer`, separado de admin; respuestas genéricas; recuperación/verificación de correo pendientes de proveedor de correo).

## APIs admin (`/api/v1/admin/commerce?siteId=&tenantId=`)
- `GET /customers`, `GET /customers/:id` (datos, pedidos, actividad; total pagado solo con pagos `PAID`).
- `GET /orders`, `GET /orders/:id`, `POST /orders/:id/cancel` (solo `PENDING_PAYMENT`, con historial/evento).

## Seguridad y aislamiento
Todo acceso filtra tenant/site. Los tokens de cliente no son válidos como admin y viceversa. Carrito/pedidos no se cachean públicamente. `OrderItem` conserva snapshot histórico aunque el catálogo cambie.
