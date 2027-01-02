# CHECKLIST GO-LIVE PAO BARZALLO

## Fase 1 — Staging real (bloqueante)
- [ ] `git pull` en `/docker/unyx-storefronts/pao-barzallo/dev`; `.env.staging` con credencial DEV y `BFF_SESSION_SECRET` reales; `chmod 600`.
- [ ] `bash deploy-staging.sh --check` OK (env, compose, Docker, red Traefik, DNS `dev.pbarzallo.unyxsolutions.com`).
- [ ] `bash deploy-staging.sh` completa; `--status` muestra BFF/frontend healthy, `/ready` OK, HTTPS OK.
- [ ] Catálogo: productos New York/Eurotrip/Panamá publicados aparecen con imagen, precio regular/promocional, categorías y relacionados; borrador no aparece; catálogo vacío no muestra ficticios.
- [ ] Precios: cambio en Commerce se refleja tras TTL (≤15 s) sin rebuild; 999→$9.99; promoción correcta.
- [ ] CMS institucional: hero/sobre-mí/asesorías/shop/menus/footer/legales cargan desde Commerce/BFF según alcance; diseño/animaciones intactos; preview CMS funciona; newsletter no simula suscripción.
- [ ] Auth: registro/login/logout/recuperación/verificación; cookies HttpOnly/Secure/SameSite=Lax; CSRF/Origin bloquean mutaciones inválidas; `/account` requiere sesión; cuenta no accede a pedidos/reservas de otro comprador.
- [ ] Compra digital Sandbox: carrito → checkout → pago aprobado → grant/permiso → correo Sandbox con enlace → descarga desde cuenta; verificar SHA-256, Content-Type real, `Content-Disposition`, `Cache-Control: private, no-store`.
- [ ] Pago rechazado/pendiente/cancelado: pedido no entregado; no se marca pagado por redirección; reintento crea/reutiliza pago sin duplicar pedido/pago (idempotencia).
- [ ] Webhook duplicado/inválido: sin doble entrega; firma inválida rechazada; conciliación correcta.
- [ ] Descargas: límite 3/30 días; 4.ª rechazada; expiración rechazada; otro comprador rechazado; descarga admin no consume límite; archivo no comprado no descargable; streaming/progreso/cancelación; temporal limpiado.
- [ ] Asesorías: listado/detalle/calendario `America/Guayaquil`; hold con expiración; checkout y pago Sandbox; confirmación solo tras pago verificado; doble reserva concurrente bloqueada; reprogramar/cancelar; ICS desde cuenta/confirmación; aislamiento.
- [ ] Notificaciones: confirmación pedido/pago, disponibilidad descarga, confirmación asesoría, recuperación contraseña en Sandbox/Mailpit; no duplicados; identidad Pao.
- [ ] Seguridad navegador: localStorage/sessionStorage sin tokens sensibles; URL sin JWT/tokens de sesión; token opaco de enlace se retira de la URL tras leerlo; `x-storefront-key` ausente en bundle/Network; logs sin credenciales; headers seguridad.
- [ ] Rate limiting por IP real detrás de Traefik/Nginx; `BFF_TRUST_PROXY` coincide con subred; spoof XFF no evade.
- [ ] INC-25: `POST /api/storefront/cart/items` responde 201 desde Nginx (no 403 de `limit_except`); carrito anónimo POST/PATCH/DELETE y checkout invitado funcionan; `X-Forwarded-Proto=https` llega al BFF desde Traefik; descarga digital hasta 100 MB no corta a 30s; `nginx -t` OK en el contenedor frontend DEV y paridad con PROD.
- [ ] Incidencias INC-01..25 revisadas contra `MATRIZ_INCIDENCIAS_PAO_COMMERCE.md`; regresión modo demo (`VITE_CATALOG_SOURCE=demo`, `VITE_PAO_ROOT_MODE=commercial`).
- [ ] 10C: imágenes `/api/uploads/...` cargan desde `dev.pbarzallo.unyxsolutions.com` con CORP cross-origin; descargas privadas siguen `same-origin`/no-store; DEV responde `X-Robots-Tag: noindex`, `robots.txt` con `Disallow: /`, `/sitemap.xml` 404 y meta robots noindex; `/api/storefront/site` en DEV devuelve `indexable=false` y canonical DEV.
- [ ] 10C: Shop muestra skeleton/estado vacío/placeholder de imagen/contador correcto y no queda en blanco; si la página CMS `shop` no está publicada el catálogo sigue operativo; errores 401/403/5xx se muestran como aviso/error; el diseño de Paola no cambió.
- [ ] 10C: primer despliegue/reintento TLS informa/busca certificado sin `curl` inseguro; `bash deploy-staging.sh` sobre versión healthy sin registros reconcilia `.deployed-version`/`last.env` marcando `reconciliation` sin rebuild ni reinicio; rollback solo con tag anterior real.
- [ ] Rollback ensayado (tag anterior + `up -d --no-build`); `docker compose down` solo del proyecto staging; web `pbarzallo.unyxsolutions.com` intacta.

## Fase 2 — Aprobaciones antes de producción
- [ ] Aprobación comercial de dominios `www.paobarzallo.com`/`paobarzallo.com` y redirección apex→www.
- [ ] Base/credencial/proyecto Storage/SMTP productivos independientes creados y autorizados.
- [ ] Proveedor de pago real seleccionado/aprobado (no asumir Datafast) y probado en entorno controlado.
- [ ] Contenido comercial aprobado transferido sin compradores/pedidos/credenciales de prueba; revisión de categorías publicadas y productos.
- [ ] Capacidad VPS medida (RAM/CPU/disco) con DEV+PROD; decisión sobre swap/recursos.
- [ ] Sesiones BFF en memoria aceptadas o almacén persistente implementado.
- [ ] Backups/restore y monitoreo/alertas definidos; TLS/DNS/Traefik actualizados por administrador autorizado.
- [ ] `bash deploy-production.sh --check` y autorización `--confirm-production`/`ALLOW_PRODUCTION_DEPLOY`; despliegue controlado y validación post-despliegue.


- [ ] 10D: Datafast configurado en Commerce DEV (Sandbox, credenciales propias cifradas; sin PAN/CVV), bloqueo producción verificado, `shopperResultUrl` DEV `https://dev.pbarzallo.unyxsolutions.com/checkout/resultado` y PROD `https://www.paobarzallo.com/checkout/resultado`.
- [ ] 10D: checkout invitado crea CheckoutSession + Payment antes del pedido; pendiente/rechazado/expirado no crean pedido; aprobado crea un único pedido, permisos/outbox y recuperación admin si falla; importe/moneda/ambiente validados.
- [ ] 10D: Pao muestra widget oficial Datafast, estados y reintento, número de pedido solo tras confirmación, oferta de activación y descargas; textos técnicos y etiquetas duplicadas ausentes; migración 20270102210000 aplicada en DEV y validada en PROD solo con autorización.

- [ ] 10D.1: confirmar en STAGING subtotal/impuestos/total coherentes (IVA incluido 999 -> total 999; exclusivo 13% -> 1129), CheckoutSession 201, sin TAX_CONFIG_INVALID.
- [ ] 10D.1: imágenes cargan desde API Commerce en catálogo, ficha, carrito, checkout y resumen; `/api/uploads/...` en dominio Pao devuelve 404 JSON; Nginx DEV/PROD con `location /api/` y `nginx -t` OK.
- [ ] 10D.1: carrito/checkout sin “Calculado en checkout” engañoso, sin “PDF digital · PDF digital”, metadata HTML Pao, preload hero en `/`; logs sin GET `/pages/shop` 404 y sin doble secuencia inicial de carrito; carritos existentes conservados.
