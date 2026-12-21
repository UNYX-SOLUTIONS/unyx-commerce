# Validación Motor Comercial Pao (Fase 6)

## Datos y migraciones
- Respaldo: `backups/unyx_commerce_20261220-225637.dump`; migración `20261221030000_commerce_orders`; volúmenes preservados.
- Datos de prueba claramente identificados: producto `prueba-motor-fase6-*`, comprador `prueba.motor@demo.invalid`, pedidos de validación. Se eliminaron al finalizar (productos 11, pedidos 0, clientes 0).

## Pruebas ejecutadas
- **Funcional API real**: producto test digital con asset privado PDF y `taxConfig {pricesIncludeTax:true, taxRateBps:0}`; carrito invitado; límite cantidad 1 (`400 QUANTITY_EXCEEDED`); cambio de precio 1000→1200 detectado (`priceChanged=true`, total 1200); checkout con total viejo `409 CART_PRICE_CHANGED`; dos checkouts simultáneos con misma clave → ambos `201` mismo pedido `ORD-2026-000003`; consulta pública con token OK y token inválido `404`; admin lista/detalle; cliente listado; cruce entre tenants `403`; cambio de producto a 9999 después del pedido conserva snapshot `1200`; cancelación `200 CANCELLED` y segundo intento `409`; persistencia verificada tras `docker compose restart` (pedido `PENDING_PAYMENT` persistente).
- **Navegador real (Edge/CDP)**: Pao Barzallo agrega producto al carrito backend, drawer con contador/cantidad/total, checkout como invitado, confirmación con número de pedido, estado Pendiente de pago, mensaje de pago no realizado y sin entrega digital. Capturas: `commerce-cart.png`, `commerce-checkout.png`, `commerce-confirmation.png`, `commerce-customers.png`, `commerce-orders.png`, `commerce-order-detail.png`.
- **Backend automatizado**: `commerceCheckout.test.ts` (4 pruebas: impuesto agregado/incluido/redondeo, configuración incompleta, digital sin archivo, cambio de precio y bloqueos reserva/físico). Suites backend 63 pruebas OK. Frontend UNYX 20 pruebas OK; Pao 12 pruebas OK.
- `lint`, `type-check`, `test`, `build`, `prisma validate`, `docker compose config`: ejecutados OK.

## Limitaciones
- Los tres guides Pao no tienen PDF definitivo ni tarifa fiscal confirmada: el checkout real queda bloqueado con `DIGITAL_ASSET_PENDING`/`TAX_CONFIG_INCOMPLETE` hasta que se carguen archivos y configure impuestos; el flujo se validó con producto de prueba. No se inventaron PDFs ni tarifas.
- Registro/recuperación de cuentas de cliente: endpoints y JWT separados implementados; verificación/recuperación por correo pendiente de proveedor SMTP (no simulado). UI Pao mantiene modal demo informativo; el checkout validado es invitado.
- No hay pasarela de pago, Pedidos/Checkout no realizan cobros, no se marca pagado ni se entregan archivos, no reservas, no cupones/envíos/facturación.
