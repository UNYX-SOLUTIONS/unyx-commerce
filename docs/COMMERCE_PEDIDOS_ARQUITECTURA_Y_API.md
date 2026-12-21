# Pedidos — Arquitectura y API

- **Creación transaccional** (`Serializable`): valida carrito, revalida catálogo/precios/impuestos/archivos, comprueba total/currency aceptados, crea/actualiza Customer invitado solo si no es cuenta activa (no vincula pedidos previos automáticamente), incrementa `OrderSequence` atómicamente, crea `Order`, `OrderItem` snapshot, `OrderStatusHistory`, `OrderEvent`, marca carrito `CONVERTED`.
- **Idempotencia/concurrencia**: `idempotencyKey` único por sitio; solicitudes simultáneas devuelven el mismo pedido; conflictos serializables reintentan búsqueda por clave; no quedan pedidos parciales ni se pierde el carrito si falla.
- **Snapshot histórico**: cada línea conserva productoId, variante, nombre, SKU, tipo, imagen, cantidad, precio unitario, impuesto, total, moneda, configuración fiscal, `digitalAssetId`/versión. Cambios futuros del catálogo no alteran pedidos.
- **Estados/acciones**: creación `PENDING_PAYMENT`/pago `PENDING`; fulfillment `NOT_APPLICABLE` para digital/servicio o `PENDING` para físico. Cancelación admin solo desde `PENDING_PAYMENT`, con nota/historial. Sin borrado físico ni edición de importes; sin marcar pagado/entregado sin mecanismo real.
- **Admin**: listado con filtros búsqueda/estado/pago/fechas/orden/paginación y estadísticas; `totalPaidCents` solo suma `paymentStatus=PAID` (cero mientras no haya pagos reales). Detalle con comprador, líneas, importes, historial, eventos y datos de pago/entrega.
- **Archivos digitales**: el pedido referencia asset/versión pero no expone rutas ni entrega archivos en esta fase.
