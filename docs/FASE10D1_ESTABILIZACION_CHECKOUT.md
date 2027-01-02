# FASE 10D.1 — Estabilización del checkout y storefront Pao Barzallo

**Fecha:** 2026-01-02 · **Contexto:** validación real en STAGING con Commerce `804ab28` y Pao `354e44b`, 17/17 migraciones CONSISTENT. **Sin migraciones nuevas.** No se desplegó ni se tocó VPS/Luxviajes/demos_unyx. Repos: `unyx_commerce` y `D:\Trabajos\_UNYX\luxviajes\pao-barzallo`.

## 1. INC-33 — `TAX_CONFIG_INVALID` (P0)
- **Evidencia STAGING:** POST checkout/sessions devolvía 409 `TAX_CONFIG_INVALID`; producto 999 centavos, impuesto 130, total mostrado 1129, correlation `fdfc19dd-864f-4c14-8485-d1d891537b47`.
- **Causa raíz exacta:** `computeCartState` (`commerce.checkout.ts`) calculaba `lineTotal = subtotal + taxCents` incluso cuando `taxConfig.pricesIncludeTax === true`. Con IVA 15% incluido sobre 999, `computeTax` desprendía 130 centavos (`999*1500/11500` redondeado half-up = 130) pero el carrito volvía a sumar el impuesto (total 1129). Al crear la CheckoutSession, `computeCheckoutTaxBreakdown` calculaba base imponible 869 + IVA 130 = 999 frente al total 1129 y lanzaba `TAX_CONFIG_INVALID`. El “13%” observado (130/999 ≈ 13.01%) **no era una tasa configurada**: era el efecto de un IVA 15% incluido sobre el precio bruto; el 13% exacto con precio exclusivo produce 130 y total 1129 y es válido.
- **Solución:** nueva fuente única `apps/backend/src/modules/commerce/commerce.tax.ts` (`computeLineTax`) en centavos exactos: soporta sin config/taxable=false (base0), pricesIncludeTax=true (desprende IVA del bruto, total=bruto), pricesIncludeTax=false (total=base+IVA), tasa 0, tasas distintas, exento, descuento aplicado antes de impuesto, redondeo half-up exacto; devuelve `base0Cents/baseImpCents/ivaCents/taxCents/totalCents/issue`. `computeCartState` usa `tax.totalCents` y `computeTax` delega a la fuente única. `CartSummary` expone `base0Cents/baseImpCents/ivaCents/taxIncluded`; `computeCheckoutTaxBreakdown` valida cada línea contra la misma fuente y mantiene `TAX_CONFIG_INVALID`/`TAX_CONFIG_INCOMPLETE` como mecanismo de seguridad. No se hardcodean tasas ni se modificó la configuración fiscal real.
- **Carritos existentes/cambios:** el carrito se recalcula en cada lectura desde producto/configuración actual; si `expectedTotalCents` del frontend no coincide con el nuevo cálculo, Commerce responde `CART_PRICE_CHANGED` (el frontend refresca y solicita confirmación antes de pagar). No se requiere migración ni actualización de carritos históricos.
- **Pruebas:** `commerceCheckout.test.ts` 9/9 (nuevas: 999 con IVA 15% incluido => IVA 130, baseImp 869, total **999**; 999 con 13% exclusivo => IVA 130, total **1129**; carrito+breakdown consistentes; tasa 0, 12%, exento, cantidad 3, descuento, redondeo y línea inconsistente rechazada) y `checkoutSession.test.ts` 3/3.

## 2. INC-34 — Imágenes en carrito/checkout (P0)
- **Causa:** el BFF solo resolvía URLs relativas de medios en catálogo/site/page; respuestas comerciales (cart/checkout/order) conservaban `/api/uploads/...`; el navegador las pedía al dominio Pao y Nginx devolvía el fallback SPA `index.html` con HTTP 200/HTML.
- **Solución:** `resolveMediaUrls` movido a `server/src/services/mediaUrls.ts`; `createCommerceClient` recibe `mediaBaseUrl` (`BFF_PUBLIC_MEDIA_BASE_URL` o `UNYX_COMMERCE_API_URL`) y reescribe solo prefijos públicos `/api/uploads/` y `/uploads/` en JSON comerciales (sin proxy, sin SSRF, sin tocar CORP/CORS ni archivos privados); Nginx DEV/PROD añade `location /api/ { default_type application/json; return 404 ... API_ROUTE_NOT_FOUND; }` para que APIs inexistentes nunca caigan al HTML SPA; `/api/storefront/` se mantiene. Funciona con uploads locales Commerce y multimedia pública UNYX Storage (URLs públicas del contrato).
- **Pruebas:** `nginxBff.integration.test.ts` 11/11 (carrito y CheckoutSession devuelven `imageUrl` absoluto al origen Commerce; `/api/uploads/...` por Nginx simulado responde 404 JSON sin `<div id="root">`; contrato Nginx verifica `location /api/` en DEV/PROD).

## 3. INC-35 — Errores funcionales BFF (P1)
- **Causa:** BFF descartaba `code` de Commerce y mapeaba por status (409 -> `UPSTREAM_CONFLICT`).
- **Solución:** allowlist `FUNCTIONAL_UPSTREAM_ERRORS` en `commerce.client.ts` conserva código/status y mensaje comprensible para: `TAX_CONFIG_INVALID`, `TAX_CONFIG_INCOMPLETE`, `CART_EMPTY`, `CART_INACTIVE`, `CART_NOT_FOUND`, `CART_PRICE_CHANGED`, `PRODUCT_NOT_AVAILABLE`, `PRODUCT_NOT_PURCHASABLE`, `QUANTITY_EXCEEDED`, `CHECKOUT_SESSION_EXPIRED`, `CHECKOUT_SESSION_NOT_FOUND`, `PAYMENT_CONFIG_NOT_FOUND/DISABLED`, `PAYMENT_PROVIDER_UNAVAILABLE`, `PAYMENT_BUYER_DATA_REQUIRED`, `PAYMENT_NOT_READY`, `PAYMENT_NEEDS_RECONCILIATION`, `PAYMENT_NOT_CONFIRMED`, `PAYMENT_PENDING/PROCESSING`, `TERMS_NOT_ACCEPTED`, `IDEMPOTENCY_KEY_REQUIRED/CONFLICT`, `CARD_DATA_NOT_ALLOWED`, `CURRENCY_NOT_SUPPORTED`, `INVALID_SANDBOX_OUTCOME`, `INVALID_PARAMETERS`. Códigos desconocidos se degradan a `UPSTREAM_*`; el código upstream sanitizado solo va a logs internos (`upstreamCode`) con correlation/request ID; no stack traces/tokens/datos personales. Frontend `cartFeedback.ts` agrega mensajes para impuestos, carrito vacío, sesión expirada, pago no configurado/pendiente/en revisión e idempotencia.
- **Pruebas:** integración BFF: `TAX_CONFIG_INVALID` 409 conservado con mensaje comprensible sin “UNYX Commerce”; código interno 500 degradado a `UPSTREAM_ERROR` sin detalle; `cartFeedback.test.ts`.

## 4. INC-36 — Consistencia visual y metadata (P1)
- Pao muestra impuestos reales; etiqueta “Impuestos (incluidos)” cuando `taxIncluded` (carrito, checkout, pago, resultado) evitando confusión total bruto; `CartSummary`/view exponen `taxIncluded`.
- Eliminada duplicación `PDF digital · PDF digital` en ficha.
- `PaoImage` con placeholder accesible consistente en carrito, checkout, pago y resumen de resultado.
- `index.html`: título `Pao Barzallo`, descripción de marca (sin “Propuesta comercial | UNYX Solutions”); preload del hero para `/` y `/demo` (Pao usa `/`); DEV mantiene noindex/nofollow vía Nginx/BFF y PROD respeta SEO publicado.
- Sin rediseño; identidad visual actual conservada.

## 5. INC-37 — CMS Shop (P1)
- **Decisión:** Shop es dinámica; no requiere página CMS publicada. Se eliminó `usePaoPage("shop")` y el aviso de error; ya no se solicita `/pages/shop` (desaparece el 404 `PAGE_NOT_FOUND` en logs). `previewIntro` sigue funcionando para vista previa CMS. No se creó/publicó contenido automáticamente. Documentación de contrato actualizada.

## 6. INC-38 — Persistencia y duplicidad de carrito (P2)
- **Auditoría:** el BFF ya persistía sesión/cookies/carrito server-side y recuperaba creando carrito si no existía; no se borran carritos históricos. La secuencia observada (dos GET `CART_NOT_FOUND` + un POST 201) correspondía a solicitudes iniciales concurrentes/duplicadas del frontend sin deduplicación en vuelo.
- **Solución:** `ensureCart()` coalesce llamadas concurrentes con una única promesa; `refreshCart` reutiliza la promesa en vuelo. Rechazo/abandono de pago no elimina el carrito (solo el pedido confirmado lo convierte); expiración de sesión/carrito se recupera creando uno nuevo. Sin cambios destructivos ni migración.

## 7. Validaciones ejecutadas
- **Commerce:** backend type-check/lint/build OK; frontend type-check/lint/test 39/39/build OK; pruebas `commerceCheckout.test.ts` 9/9, `checkoutSession.test.ts` 3/3, `datafastProvider.test.ts` 6/6, `publicMediaCorp.test.ts` 6/6, `cmsPages.test.ts` 15/15; `prisma validate/generate` OK; sin migración nueva. Suite backend completa con PostgreSQL no ejecutada localmente (sin DB); pruebas mock no equivalen a validación real DB/Datafast.
- **Pao:** type-check/build frontend/BFF OK; tests raíz **85/85** (12 archivos); BFF **49/49** (integración Nginx+BFF **11/11**, commercial 8, bff 30); deploy tests 10/10; Compose DEV/PROD sin cambios; bundle sin secretos. No se ejecutó `nginx -t` real ni Playwright/VPS; validar en STAGING.

## 8. Corrección de datos STAGING esperada y checklist
- Producto con IVA 15% incluido sobre 999: el checkout debe mostrar subtotal 999, impuestos (incluidos) 130, total 999; `POST /checkout/sessions` 201. Producto con 13% exclusivo coherente: 999 + 130 = total 1129 también 201. Si el frontend tenía total viejo 1129, Commerce responde `CART_PRICE_CHANGED`, el carrito se refresca y pide confirmar antes de pagar.
- Imágenes deben cargar desde `https://api.dev.commerce.unyxsolutions.com/api/uploads/...` en catálogo, ficha, carrito, checkout y resumen; `/api/uploads/...` en dominio Pao debe responder 404 JSON, no HTML.
- Logs sin `PAGE_NOT_FOUND` de `/pages/shop`; una sola secuencia inicial de carrito; sin borrar carritos existentes.
- Probar: carrito invitado, checkout, Sandbox aprobado/rechazado/pendiente/duplicado, pedido solo tras aprobación, descarga una sola vez, imágenes, persistencia/recarga, aislamiento, CSRF/Origin, CSP/noindex DEV, PROD SEO, `nginx -t`.

## 9. Despliegue (no ejecutado)
Commerce: `/docker/unyx-commerce` -> `git pull --ff-only && bash deploy.sh --check && bash deploy.sh && bash deploy.sh --status`. Pao DEV: `/docker/unyx-storefronts/pao-barzallo/dev` -> `git pull --ff-only && bash deploy-staging.sh --check && bash deploy-staging.sh && bash deploy-staging.sh --status`. No hay migración nueva. No desplegar PROD ni habilitar pagos productivos/DNS/Traefik sin autorización.
