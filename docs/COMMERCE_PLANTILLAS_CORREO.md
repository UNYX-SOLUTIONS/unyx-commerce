# Plantillas de Correo

## Esquema controlado
`templateDataSchema`: subject, preheader, heading, body, secondaryText, buttonLabel, buttonVariable (`NONE|ORDER_URL|DOWNLOAD_URL|VERIFY_URL|RESET_URL|SITE_URL`), footerText, signature, contactEmail, colors (4 hex validados), logoMediaId/headerImageMediaId opcionales. Sin HTML/CSS/JS arbitrario: el HTML se genera en backend con layout tabular compatible con clientes de correo; se produce versión texto plano.

## Variables autorizadas
`CUSTOMER_NAME`, `ORDER_NUMBER`, `ORDER_DATE`, `PRODUCT_NAME`, `TOTAL`, `CURRENCY`, `PAYMENT_STATUS`, `PRODUCTS_LIST`, `DOWNLOAD_LINKS`, `ORDER_URL`, `DOWNLOAD_URL`, `VERIFY_URL`, `RESET_URL`, `STORE_NAME`, `SUPPORT_EMAIL`, `SITE_URL`. Variables desconocidas bloquean guardar/publicar (`INVALID_TEMPLATE_VARIABLE`). Valores escapados; solo `PRODUCTS_LIST`/`DOWNLOAD_LINKS` son HTML confiable generado por backend. La vista previa usa datos ilustrativos y nunca crea tokens reales; los enlaces reales se generan al enviar desde backend con URL configurada. Tokens de verificación/reset se guardan cifrados en el job y hasheados en Customer; no se incluyen en historial de entregas.

## Plantillas iniciales Pao
8 plantillas publicadas por seed con tokens Pao (`#390c0e`, `#F5ECC7`, `#f6f2eb`, `#282322`): Pedido recibido, Confirmación de pago, Entrega digital («Tu próxima aventura comienza aquí.»), Cancelación, Bienvenida/verificación, Recuperación de contraseña, Confirmación de cambio de contraseña, Renovación de acceso. El correo de entrega incluye productos, total confirmado, número de pedido y enlace protegido; no adjunta PDF. Remitente Sandbox local `sandbox@pao-barzallo.invalid`; `info@paobarzallo.com` se usa como contacto editorial/reply-to, sin asumir autorización de dominio.

## Editor y publicación
Pestañas Plantillas / Historial / Automatizaciones / Configuración de correo. Editor estructurado con vista previa escritorio/móvil, envío de prueba local, guardar borrador, publicar, historial de versiones y restauración. Reglas por evento; las esenciales (`DIGITAL_DELIVERY`, `ACCOUNT_VERIFICATION`, `PASSWORD_RESET`, `PASSWORD_CHANGED`, `PAYMENT_CONFIRMED`) no pueden deshabilitarse. `PAYMENT_CONFIRMED` permite combinar confirmación + entrega en pedidos exclusivamente digitales (por defecto activo), enviando un solo correo de entrega.
