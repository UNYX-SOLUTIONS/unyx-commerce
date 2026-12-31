# Seguridad y aislamiento multicliente — UNYX Commerce

## 1. Autenticación administrativa

- JWT firmado con `JWT_SECRET`; `signToken` emite `audience: "admin"`.
- `requireAuth` exige usuario existente/activo, rol válido y rechaza tokens con audiencia distinta de `admin` (en particular tokens de comprador `aud=customer`).
- El scope de sitio/tenant se resuelve con `resolveSiteScope`: un `CLIENT_ADMIN` no puede indicar otro tenant/sitio aunque conozca IDs. API administrativa devuelve `403 FORBIDDEN_TENANT`/`404` según corresponda.
- Login administrativo tiene rate limiting (`LOGIN_RATE_LIMIT_MAX`, valor productivo por defecto 10).
- Fase 9A.2: los JWT administrativos incluyen `sv` (`sessionVersion`); `requireAuth` rechaza 401 si no coincide con `users.sessionVersion`. El reseteo de contraseña incrementa la versión (invalida tokens previos) y registra `AdminAuditLog` (`ADMIN_PASSWORD_RESET`); el bootstrap audita `ADMIN_BOOTSTRAPPED`/`ADMIN_BOOTSTRAP_VERIFICATION_FAILED` sin guardar contraseña ni hash.
- Bootstrap/reset administrativo exigen TTY interactiva, no aceptan contraseñas por variables/argumentos, aplican política 12–72 bytes (mayúscula/minúscula/número, sin caracteres de control), confirmación oculta y verificación bcrypt antes/después de persistir; en Docker usar `docker compose run --rm --no-deps -it ...`.

## 2. Autenticación de compradores

- Tokens `aud=customer` firmados con el mismo secreto pero **no aceptados** en API administrativa.
- `requirePortalCustomer` valida cliente `ACTIVE`, sitio/tenant y `sessionVersion`; cambio de contraseña incrementa `sessionVersion` e invalida sesiones/tokens previos.
- La API Storefront de pedidos/carrito valida además `accountStatus = ACTIVE` y `sessionVersion` en base; un token admin no es aceptado como comprador.
- Registro, verificación por correo, recuperación y cambio de contraseña fueron probados E2E (Flujo E).

## 3. Aislamiento por tenant y sitio

Todas las consultas administrativas y storefront relevantes filtran por `tenantId` + `siteId` (o resuelven el sitio por `siteKey` y usan su tenant). Se corrigió específicamente el controlador de notificaciones que no verificaba la pertenencia del `siteId` al tenant (ahora usa `resolveSiteScope` y responde 403).

Prueba cruzada real (Flujo F, `docs/evidence/phase8_1/e2e-flow-f-aislamiento.json`) con tenant/sitio B aislado y administrador/comprador de Pao:

| Intento | Resultado |
|---|---|
| Admin Pao con `siteId` de tenant B en páginas/setup/diagnóstico/plantillas/pedidos | `403 FORBIDDEN_TENANT` |
| Admin Pao con su sitio intentando página/producto/pedido/reserva/asset/fulfillment por ID de B | `404` |
| Búsqueda de cliente de B desde Pao | No devuelve datos de B |
| Comprador Pao intentando grant token/file/reserva de B | `404`/`400` |
| Comprador Pao usando sitio B en `/account` | `401 INVALID_TOKEN` |
| Token admin en portal de comprador / token comprador en admin / admin en bookings mine | `401` |
| Pedido público de B sin token o con token inválido | `404` |
| Controles positivos (página pública B y setup Pao) | `200` |

## 4. Archivos privados, tokens y reuniones

- Archivos digitales privados se guardan fuera de `uploads` público; la descarga usa grants/tokens con hash, expiración, límite de descargas, auditoría (`DownloadLog`) y verificación de entorno/estado.
- Tokens de pedidos y descargas se almacenan como hash; no se registran en claro.
- Enlaces de reunión: solo se configuran manualmente URLs HTTPS autorizadas sin credenciales embebidas; se devuelven únicamente a comprador autorizado (token de pedido/reserva o sesión) y administración. Flujo F y pruebas de reservas verifican `404` sin autorización.
- El calendario público de reservas no expone `resourceId`, comprador, notas ni enlace de reunión.

## 5. Webhooks, credenciales y secretos

- Webhooks de pago exigen firma HMAC (Sandbox `x-sandbox-timestamp`/`x-sandbox-signature`), verificación de timestamp/ventana, deduplicación por `eventId` y verificación de importe/moneda/entorno; el navegador no confirma pagos.
- Credenciales de proveedores y SMTP se cifran con `PAYMENT_ENCRYPTION_KEY` y se guardan como ciphertext; la UI no las devuelve en claro.
- El simulador Sandbox local solo aplica a pagos `sandbox_local`/`SANDBOX` con token de pedido y procesa un evento firmado real; no existe endpoint administrativo para marcar pagos como pagados.
- Validación de entorno productivo (`env.ts`): exige `JWT_SECRET` aleatorio >=32, clave de cifrado segura, `CORS_ORIGIN` HTTPS, `PAYMENTS_SANDBOX_ENABLED=false`, `NOTIFICATIONS_SANDBOX_ENABLED=false` y `SMTP_ALLOWED_HOSTS` sin Mailpit/localhost.
- Diagnóstico de worker redacta passwords/tokens/Bearer/API keys/URLs con credenciales y enmascara correos; no expone secretos ni destinatarios completos.

## 6. Rate limiting y cabeceras

- Límites: general storefront 120/min; holds 45/min; checkout 30/min; acciones de cuenta 20/min; login administrativo configurable; pagos/portal con limitadores existentes.
- Backend con Helmet/CORS; nginx añade `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, oculta `X-Powered-By`, gzip y caché inmutable de assets.
- Docker backend ejecuta como usuario `node` no-root con `no-new-privileges`.

## 7. Auditoría y trazabilidad

- Reservas: `BookingStatusHistory`, `BookingEvent`, `BookingReminder`, outbox; pagos: historial/eventos/conciliaciones; notificaciones: `NotificationDelivery`, `NotificationJob`, `NotificationEvent`; reintentos de worker dejan `WORKER_RETRY_REQUESTED`.
- Acciones sensibles de reservas (reprogramar, cancelar, completar, no-show, enlace, resolución) registran actor/tipo y metadata.

## 8. Riesgos residuales y pendientes

- Validación real con Docker/Traefik/firewall del VPS pendiente (sin Docker en este entorno).
- Fase 7C (pasarela real) pendiente; no se probaron webhooks de proveedor real.
- SMTP productivo real y SPF/DKIM/DMARC pendientes de proveedor.
- El cifrado en reposo de backups depende del disco/host; se recomienda cifrado adicional en la bóveda/VPS.
- Revisar periódicamente dependencias (auditoría npm/pnpm) y rotar secretos antes de producción.
