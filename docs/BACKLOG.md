# Backlog de UNYX Commerce

Actualizado: 2026-01-02 (Fase 9B.4 — seguridad y descarga de archivos digitales).
Referencia funcional: `docs/UNYX_Commerce_Documento_Maestro_v0.21.md`.

## Fase 9B.4 — implementado en repositorio/local (2026-01-02)

- [x] Causa raíz confirmada: botón «Descargar (admin)» era un `<a href=...&token=<JWT>>` que navegaba sin `Authorization`; `requireAuth` solo acepta Bearer y respondía 401, además de exponer JWT en URL/logs/Referer.
- [x] Descarga administrativa segura: cliente axios autenticado con `Authorization: Bearer`, `responseType: blob`, `AbortSignal`, progreso real y timeout separado (`VITE_DOWNLOAD_TIMEOUT_MS`); backend valida auth/audiencia/sessionVersion/rol/módulo/tenant/site/producto/asset; streaming local/UNYX/S3 a temporal `0700/0600` con SHA-256 verificado y cleanup; `Content-Type` real por bytes; `Content-Disposition` RFC 5987; `Content-Length`; `Cache-Control: private, no-store`; `Pragma: no-cache`; `nosniff`; `Referrer-Policy: no-referrer`; `X-Download-Kind: admin`; errores antes de headers (nunca JSON/HTML como PDF); botón frontend con progreso, cancelación, sin clics duplicados y descarga vía Blob/Object URL liberada.
- [x] Tokens y logs: `requireAuth` rechaza JWT en query (`401 TOKEN_IN_QUERY_NOT_ALLOWED`), Bearer estricto, `aud=admin` obligatoria; `publicDownloadIcs` rechaza JWT en `query.token` (mantiene tokens opacos/headers); `AdminAccessAcceptPage` retira token de URL con `history.replaceState`; `redactSensitiveText`/`sanitizeRequestUrl` en logger Pino, errorHandler, 404 y mensajes; Pino redacta headers de tokens/API keys; Nginx `unyx_safe` (`apps/frontend/nginx-logging.conf` + Dockerfile) oculta query sensible y omite Referer/Authorization; `Referrer-Policy: no-referrer`; `infrastructure/nginx` actualizado como referencia.
- [x] Aislamiento multitenant: asset consultado por `id+productId+tenantId+siteId`, scope vía `resolveSiteScope`, Storage del sitio propietario, pruebas de tenant/sitio/producto ajenos y admin sin permiso (403/404); privados sin ruta pública/Storefront.
- [x] Comprador: motor existente revisado sin duplicar (grant tras pago confirmado, token opaco hasheado/expirable/revocable, límites null/0/N, días null/0/N, versión adquirida, checksum, transacción Serializable con reintento P2034, log); descarga admin no consume límites; headers privados mejorados y MIME real.
- [x] Pruebas: backend typecheck/lint/build OK; no-DB **160/164** (4 fallas por PostgreSQL local ausente); nuevas 9B.4 **37/37**; frontend **36/36** + typecheck/lint/build OK; streaming sintético 19 KB/7.5 MB/25 MB/100 MB verificado SHA-256; `bash -n` y `validate-env.sh` con `VITE_DOWNLOAD_TIMEOUT_MS` OK. Sin migraciones Prisma nuevas.
- [ ] Pendiente real/bloqueado: descargas HTTP E2E a través de Nginx/Traefik, UNYX Storage/R2 real (19 KB/7.5 MB/25 MB/100 MB), API Key sin permiso real, PostgreSQL/E2E compra sandbox y concurrencia real, validación visual en navegador y staging/VPS. No se conectó al VPS ni se tocó UNYX Storage/DNS/Traefik/credenciales/datos reales.
- [x] Documentación: `FASE9B_4_SEGURIDAD_DESCARGAS_DIGITALES.md`, `VALIDACION_FASE9B_4.md`, `UNYX_Commerce_Documento_Maestro_v0.21.md`, README, BACKLOG, `COMMERCE_ENTREGA_DIGITAL.md`, `PROTECCION_ARCHIVOS_DIGITALES.md`, `STORAGE_MULTITENANT.md`, `INTEGRACION_UNYX_STORAGE.md` y guías de despliegue.

## Fase 9B.3 — implementado en repositorio/local (2027-01-01)

- [x] Causa raíz reproducida y documentada: `load_env_file` en `migrate.sh` sobrescribía `UNYX_COMMERCE_IMAGE_TAG` exportado por `deploy.sh` con el tag antiguo de `.env.staging`; `docker compose run` migraba con la imagen anterior (15 migraciones), reportaba `APPLIED=no` y `deploy.sh` actualizaba servicios con la imagen nueva (16) registrando éxito falso.
- [x] `_migrations.sh`: inventarios de solo lectura por nombre+checksum SHA-256 de repositorio, imagen objetivo (`docker run --entrypoint node` explícito) y `_prisma_migrations` (`psql` dentro del contenedor PostgreSQL); evaluación de tres fuentes con estados `CONSISTENT/PENDING_MIGRATIONS/IMAGE_MISMATCH/MIGRATION_FAILED/SCHEMA_INCONSISTENT/UNVERIFIED`; validación de imagen objetivo vs imagen efectiva de Compose; comparación exacta de nombres, checksums, fallidas, revertidas, duplicadas y orden.
- [x] `migrate.sh`: captura y restaura el tag objetivo antes/después de `load_env_file`; todas las operaciones (`prisma migrate status`, `prisma migrate deploy`, verificación posterior, restauración) usan explícitamente la imagen objetivo; aborta si la imagen no existe o Compose resuelve otra; exige A=B antes de migrar, cruza inventario con `migrate status`, verifica A=B=C tras migrar y solo escribe `APPLIED=yes`/`STATE=CONSISTENT` tras verificación completa; mantiene compatibilidad standalone y `MIGRATION_IMAGE_TAG`/`UNYX_COMMERCE_IMAGE_TAG`.
- [x] `deploy.sh`: pasa explícitamente `MIGRATION_IMAGE_TAG` y `UNYX_COMMERCE_IMAGE_TAG`; exige `STATE=CONSISTENT`; el no-op exige esquema consistente y, si el commit ya está desplegado con migraciones pendientes/inconsistencia recuperable, ejecuta respaldo verificado + reconciliación segura (sin SQL manual ni flags extraordinarios); reanudación tardía también exige consistencia; registra `migration_state`, `migrations_expected`, `migrations_applied_count` en `.deployed-version`.
- [x] Diagnóstico solo lectura en `deploy.sh --check` y `--status`: commit objetivo/desplegado, imagen objetivo/efectiva/en ejecución, migraciones repo/imagen/PostgreSQL, pendientes por nombre, inconsistencias y estado de consistencia; si la imagen objetivo no existe lo reporta sin compilarla.
- [x] Pruebas de regresión: 12 nuevas (total **38/38** aprobadas): 15→16 con tag nuevo, tag explícito no sobrescrito por `.env`, mismatch repo/imagen, mismatch Compose, commit desplegado con pendiente reconciliado, despliegue sin migraciones nuevas, historial fallido, post-verificación parcial, PostgreSQL inaccesible, historial divergente por checksum, diagnóstico `--status`/`--check`, imagen objetivo ausente; además idempotencia real tras reconciliación y conservación de respaldo/secretos/datos.
- [ ] Validación Docker/PostgreSQL/VPS real pendiente: daemon Docker y PostgreSQL no disponibles en local; no se conectó al VPS. El administrador debe ejecutar `git pull && bash deploy.sh` para recuperar staging y verificar `PENDING_MIGRATIONS → APPLIED=yes (16/16) → CONSISTENT`, luego `--status` y segunda ejecución no-op.
- [x] Documentación: `FASE9B_3_CONSISTENCIA_MIGRACIONES.md`, `VALIDACION_FASE9B_3.md`, README, guías de despliegue, BACKLOG y maestro v0.20.

## Fase 9B.2 — implementado en repositorio/local (2027-01-01)

- [x] FIX-01: Content-Type por firma binaria real (WebP/JPEG/PNG/GIF/PDF), representación optimizada por defecto con fallback a original, `Content-Length`/`ETag`/304/`Cache-Control`/`nosniff`; URLs `.jpg` existentes compatibles; pruebas unitarias.
- [x] FIX-02: metadatos de optimización en `MediaAssetDto` y UI (original/optimizado peso+dims+MIME, % transferencia, espacio físico, proveedor, estado, original conservado, fallback/motivo); compatibilidad local sin metadatos; pruebas unitarias.
- [x] FIX-03: utilidad única `slug.ts` + `SlugField` reutilizable (generación en tiempo real, acentos/símbolos, edición manual, regenerar, conflicto de ámbito, sin sobrescribir existentes) aplicada a clientes, sitios, productos, categorías y páginas; validación backend definitiva.
- [x] FIX-04: `CategoryMultiSelect` con búsqueda, selección múltiple, chips, carga, vacío explicativo, creación rápida con slug/publicación, refresco sin perder formulario y persistencia en borrador/publicado; aislamiento backend por tenant/site.
- [x] FIX-05: `StorageDeletionJob` + flujo intención → remoto → local con estados `PENDING/REMOTE_DELETED/COMPLETED/FAILED`, auditoría, conservación de referencia local si Storage rechaza, errores reales 401/403/404/429/5xx/timeout, reintentos idempotentes y reemplazo seguro; migración `20270101230000_phase9b2_storage_consistency_upload_limits`.
- [x] FIX-06: política digital efectiva (producto → asset → default), UI real sin “futuro”, límites/expiración backend ya vigentes, descarga admin no consume límite, bloqueo de versiones con grants/producto publicado, upload idempotente; pruebas unitarias de política/validación; E2E pendiente de PostgreSQL.
- [x] FIX-07: causa raíz documentada (timeout global axios 15 s + timeout backend→Storage 15 s; Nginx/Traefik no eran la causa), timeouts separados/configurables, `diskStorage` temporal, límites por sitio multimedia 15 MB / PDF 100 MB / otros 15 MB, validación de límite exacto y contrato Storage; pruebas unitarias y pendiente matriz real de PDFs.
- [x] FIX-08: `UploadProgress` reutilizable con progreso real (`onUploadProgress`), bytes/%, estados preparando/subiendo/procesando/verificando/completado/cancelado/error, cancelar y reintentar en Multimedia, reemplazo y Archivo digital.
- [x] FIX-09: timeout de subida separado (configurable `VITE_UPLOAD_TIMEOUT_MS`), AbortController, limpieza de temporales, reintento con verificación de estado incierto y backend idempotente por checksum; compensación recuperable si falla persistencia tras subida remota.
- [x] FIX-10: mensajes específicos con límite/causa/correlación (`X-Request-Id`/`X-Correlation-Id`, `[Ref: ...]`), mapeo 401/403/413/429/5xx/timeout/integridad/persistencia, saneamiento de mensajes remotos y logs sin secretos.
- [x] FIX-11: reconciliación dry-run filtrable por visibilidad/tipo (referencias sin objeto, legacy local, objeto remoto ausente, huérfanos candidatos sin borrado automático, eliminaciones pendientes/fallidas, cargas incompletas, checksums, versiones inconsistentes), historial, acción explícita auditada `retry_deletion` solo superadmin y UI en Almacenamiento; limitación documentada: UNYX Storage no expone listado remoto completo.
- [x] Validaciones: backend typecheck/lint/build/prisma validate/generate OK; backend unitarias **123/123** no-DB (incluye 28 casos nuevos Fase 9B.2); suite completa 123/153 con 30 fallas por PostgreSQL local ausente; frontend typecheck/lint/build OK; frontend **30/30**; `envTemplates` 4/4.
- [ ] Pendiente/bloqueado: ejecución Docker real, migración sobre PostgreSQL, matriz real PDFs 19 KB–100 MB, E2E flujo comercial digital, validación con UNYX Storage/R2 real, Playwright y validación visual en staging/VPS. No se conectó al VPS ni se modificó producción.
- [x] Documentación: `FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md`, `VALIDACION_FASE9B_2.md`, `STORAGE_MULTITENANT.md`, `COMMERCE_ENTREGA_DIGITAL.md`, `PROTECCION_ARCHIVOS_DIGITALES.md`, `INTEGRACION_UNYX_STORAGE.md`, guías de despliegue, README, BACKLOG y maestro v0.19.

## Fase 9B.1 — completado en repositorio/local (2027-01-01)

- [x] `deploy.sh` en la raíz como punto único de actualización: `cd /docker/unyx-commerce && git pull && bash deploy.sh`; no ejecuta `git pull`, usa `.env.staging` por defecto y permite `--env`/`--env-file`.
- [x] Preflight: variables sin mostrar secretos, `docker compose config`, daemon Docker, disco/memoria, red Traefik, volúmenes reales, contenedores/PostgreSQL healthy, `flock`, commit objetivo y versión anterior (`.deployed-version` o último respaldo).
- [x] Respaldo automático atómico con PostgreSQL + multimedia + privados + configuración de recuperación `700/600`; verificación SHA-256, catálogo PostgreSQL, tar y coincidencia de volúmenes reales; reutilización de respaldo reciente verificado para evitar duplicados; limpieza de respaldo incompleto.
- [x] Build secuencial backend → frontend con etiqueta única `rel-<commit>-<timestamp>`; worker reutiliza imagen backend; imágenes y `docker-compose.yml` anteriores preservados; servicios no se detienen durante build; runtime sin pnpm.
- [x] `migrate.sh` corregido: distingue migraciones pendientes (código 1 de `prisma migrate status`) de errores de conexión, divergencia o migración fallida; detiene backend/worker solo si hay pendientes; `migrate deploy` + verificación posterior; sin seed/bootstrap/reset/db push.
- [x] Actualización solo de backend/worker/frontend conservando PostgreSQL, volúmenes, redes y Traefik; healthchecks con timeout configurable, 4 contenedores healthy, API health/readiness, heartbeat worker y HTTPS frontend/API antes de registrar versión.
- [x] Recuperación por etapa: preflight/respaldo/build no dañan versión previa; migraciones detienen y conservan evidencias; fallo de arranque hace rollback automático solo con Compose preservado y sin migraciones nuevas; nunca revierte migraciones ni restaura bases automáticamente.
- [x] Idempotencia: despliegue repetido sin cambios informa no-op; estado `.deploy/` permite reanudar fallos tempranos, completa registro si la versión objetivo ya quedó healthy y bloquea con recuperación si se interrumpió en migraciones/arranque.
- [x] UX y auditoría: progreso `[01/10]..[10/10]`, sin confirmaciones para staging, autorización explícita para producción (`--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY`), logs `logs/deploys/` sin secretos con duración/commit/etiquetas/respaldo/resultado, comandos `--check`, `--status`, `--help`.
- [x] Pruebas automatizadas: **26/26** escenarios aprobados con Docker/git/curl/flock simulados (migraciones pendientes, respaldo inválido dump/tar/catálogo, build fallido, unhealthy con/sin migraciones, despliegue repetido, reanudación, rollback con Compose preservado, HTTPS externo, producción, lock) y `bash -n` de todos los scripts.
- [ ] Ejecución real con daemon Docker/VPS pendiente: en esta máquina el CLI Docker existe pero el daemon no está disponible; no se conectó al VPS. Aplicar en `/docker/unyx-commerce` con `git pull && bash deploy.sh --check && bash deploy.sh` cuando el operador lo autorice.
- [x] Documentación actualizada: README, `FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`, `INSTALACION_Y_ACTUALIZACIONES.md`, `DESPLIEGUE_VPS_UNYX_COMMERCE.md`, `DESPLIEGUE_STAGING.md`, `DESPLIEGUE_DOCKER_VPS.md`, `APROVISIONAMIENTO_NUEVOS_CLIENTES.md`, `BACKUP_Y_RECUPERACION.md`, BACKLOG y documento maestro v0.18.

## Fase 9B — completado en repositorio/local (2026-12-31)

- [x] Migración `20261231233000_phase9b_multitenant_provisioning` (datos de cliente, sitio, `SiteModuleConfig`, `AdminAccessToken`, `StorefrontCredential`, auditoría ampliada, dominio único y estado `SUSPENDED`).
- [x] CRUD de clientes desde panel con alta/edición, búsqueda/filtro, fecha de creación, sitios/administradores, dashboard, suspensión/activación con confirmación y auditoría; sin eliminación física.
- [x] Gestión de sitios por cliente: nombre/slug/dominio único, orígenes, locale/moneda/zona, entorno, estado y perfiles modulares (6 perfiles) con validación de dependencias.
- [x] Aplicación real de módulos en backend (middleware admin/Storefront, tipo de producto, entrega digital, catálogo) y frontend (navegación, `ModuleRoute`, estados bloqueados).
- [x] Invitación/activación/desactivación/reset de administradores con enlace manual de un solo uso, política de contraseña, `sessionVersion`, auditoría y sin contraseñas predeterminadas ni correos simulados.
- [x] Credenciales Storefront por sitio con identificador público, clave privada mostrada una vez y hasheada, header `x-storefront-key`, orígenes permitidos, rotación y revocación; aislamiento entre tenants.
- [x] Integración de almacenamiento desde gestión del sitio (enlace a configuración existente por sitio) y auditoría `STORAGE_CONFIG_UPDATED`.
- [x] Asistente: distingue incorporación A (cliente/sitio) de configuración funcional B; estados vacíos Crear primer cliente / Crear primer sitio; mensaje genérico CMS corregido; 17 controles adaptados a módulos; selector superior actualizado.
- [x] Validación: backend 125/125, frontend 24/24, Pao 12/12, type-check/lint/build/prisma validate; flujo limpio 16 pasos en base temporal sin seed con compra digital Sandbox y reservas Sandbox 19/19; evidencias en `docs/evidence/phase9b/`.
- [ ] Ejecutar E2E Playwright (spec/config creados; `@playwright/test`/Chromium no disponibles en esta máquina; no aprobado).
- [ ] Aplicar actualización en `/docker/unyx-commerce` mediante `git pull && bash deploy.sh` (no ejecutado desde local; el flujo automatizado de Fase 9B.1 queda documentado en `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`).
- [ ] Probar UNYX Storage/Datafast/SMTP reales con credenciales/proyecto de pruebas; no se crearon proyectos ni se escribió en productivos.
- [ ] Revisión visual responsive/modo oscuro con navegador cuando Playwright esté disponible.

## Fase 9A.2 — completado en repositorio/local (2026-12-31)

- [x] Worker recibe `CORS_ORIGIN` y variables comunes vía ancla `x-app-env`; test audita todas las claves de `env.ts`.
- [x] Lectura segura de `.env` sin `source`/`eval` (`_env.sh`) y validador `validate-env.sh` sin imprimir secretos.
- [x] Runtime sin pnpm/Corepack interactivo: backend/worker/migraciones/CLIs/healthchecks con Node directo; `seed.sh` manual bloqueado en producción.
- [x] Bootstrap SUPER_ADMIN y reset administrativo con TTY, entrada oculta con confirmación, política 12–72 bytes, verificación bcrypt, auditoría e idempotencia; `--check`.
- [x] `users.sessionVersion` + `sv` en JWT; reset invalida sesiones previas; `admin_audit_logs`.
- [x] Instalador reanudable sin seed; actualización Git con respaldo, `CONFIRM_UPDATE=APPLY`, tag para rollback, migración controlada y healthchecks; documentación y secuencia manual VPS.
- [x] Pruebas local: backend 120/120, frontend 24/24, Pao 12/12, type-check, lint, build y `prisma validate` aprobados.

## Pendiente / bloqueado

- [ ] Validación Docker/VPS real (daemon Docker no disponible en local y sin acceso autorizado al VPS): `compose config`, build, up, migraciones, healthchecks, persistencia, restauración, Traefik/staging y ejecución real de `deploy.sh`.
- [ ] Actualizar `/docker/unyx-commerce` conciliando el `docker-compose.yml` editado manualmente; verificar worker sin crash-loop y login SUPER_ADMIN.
- [ ] E2E A–F en staging con dominios reales y evidencias; UNYX Storage/R2 y Datafast reales; SMTP real.
- [ ] Producción: no habilitar sin autorización y validación completa.

## Completado histórico

- UC-01/UC-02: base técnica, monorepo, Docker validado en ejecución real,
  PostgreSQL/Prisma, migraciones, seed, persistencia tras reinicio y primera
  entrega (login, dashboards, clientes, selector).
- UC-03 (parcial): tenancy `Tenant`/`Site`, roles `SUPER_ADMIN`/`CLIENT_ADMIN`,
  aislamiento backend probado con dos clientes de prueba; pendientes
  Membership/Domain y roles granulares.
- UC-04 (base): biblioteca multimedia por cliente/sitio, subida validada, alt
  text, dimensiones, reemplazo, referencias y protección de borrado;
  pendientes recorte/S3/derivados.
- UC-05 (Hero): registro de bloques, editor de tres paneles con vista previa del
  renderer real de Pao, borrador, publicación, historial y restauración;
  `decorativeStar` agregado; resto de bloques pendiente.
- Identidad visual y Menús implementados y validados en API real.
- UC-06 (parcial, Hero): Hero del frontend de Pao (`/demo`) conectado al
  Storefront en entorno local/pruebas, sin rediseño; importados valores y WebP
  originales; caché local + ETag/304 + respaldo ante fallos; publicación visible
  sin recompilar y restauración probadas. Resto de secciones sin conectar.
- Storefront: ETag condicional con 304, `Cache-Control` de revalidación,
  exclusión de secciones ocultas y orden por posición.
- Entorno: corregido paso de `SEED_*` al contenedor de seed en Docker Compose.
- Fase 4: landing completa de Pao en CMS (6 bloques), header/footer/SEO globales versionados, tema con borrador/publicación/historial, páginas legales con Markdown aprobado, páginas editoriales pageIntro, importación idempotente de imágenes y respaldo dev. Ver `docs/VALIDACION_CMS_COMPLETO_PAO.md`.
- Editor CMS — vista previa fiel: viewport virtual por dispositivo (1440×900,
  768×1024, 390×844; configurable por renderer), escala proporcional fit,
  controles de zoom/ajuste/ampliado, paneles contraíbles, selección por clic
  mediante `postMessage`, bloqueo de navegación, actualización en vivo sin
  recargar el iframe y renderer genérico por registro. Validado contra la página
  pública en escritorio/tablet/móvil; detalle en `docs/PREVIEW_EDITOR_CMS.md`.
- Editor CMS: publicación directa transaccional con modal reutilizado,
  guardado automático de cambios locales, reutilización de revisiones sin
  duplicar, publicación idempotente, detección de conflictos de versión,
  estados del editor, bloqueo durante operaciones y manejo de errores de
  validación/publicación. Guardar borrador se mantiene independiente. Validado
  en Docker/API/UI y documentado en `docs/PUBLICACION_DIRECTA_CMS.md`.

## Próximas prioridades CMS (H2)

| ID | Tarea | Prioridad |
|---|---|---|
| CMS-01 | Bloques registrados restantes y adaptadores reales en Pao: Header/navegación, Sobre mí, Cinta de marca, Asesorías destacadas, Pasos, Shop destacado, Galería, Newsletter/contacto, FAQ, Footer | P0/P1 |
| CMS-02 | Vista previa de una revisión histórica sin restaurarla y comparación de versiones | P1 |
| CMS-03 | Borrador/publicación para menús (hoy se publican al guardar) | P1 |
| CMS-04 | Almacenamiento S3/MinIO y URLs firmadas/optimización de imágenes | P1 |
| CMS-05 | Recorte de imágenes en el panel y generación de miniaturas derivadas | P1 |
| CMS-06 | Plantillas de página aprobadas y duplicado controlado de secciones | P1 |
| CMS-07 | Vista previa pública con enlace temporal no indexable (token firmado) | P1 |
| CMS-08 | SEO editable por página (metadatos, Open Graph) | P1 |
| CMS-09 | Roles Editor CMS / Operador comercial / Gestor reservas y permisos por recurso | P1 |
| CMS-10 | Auditoría detallada de cambios (AuditLog) y outbox `page.published` | P1 |
| CMS-11 | RLS de PostgreSQL como defensa adicional y pruebas de contexto | P1 |
| CMS-12 | Multidioma y programación editorial | P2 |
| CMS-13 | SDK público tipado (`packages/storefront-sdk`) reutilizable para las restantes secciones de Pao y futuros sitios | P1 |
| CMS-14 | Pruebas E2E automatizadas en CI (Playwright) y comparación visual desktop/mobile de todas las secciones | P1 |
| CMS-15 | Publicación en staging con dominio/subdominio de pruebas y checklist de promoción a producción | P1 |

## Hitos posteriores (fuera de esta fase)

- **UC-07/08**: catálogo dinámico, categorías, productos digitales/reservables
  (precios en centavos, estados, recomendaciones) y filtros del Shop.
- **UC-09 a UC-11**: carrito, checkout, pedidos, pago sandbox, descargas
  privadas y correo.
- **UC-12/13**: calendario, disponibilidad, bloqueos y reservas.
- **UC-14/15**: pedidos/clientes/reservas/reportes, auditoría, backups y
  restauración probada.
- **Gestión**: notificaciones, reportes, integraciones, usuarios y permisos
  definitivos, configuración general de plataforma.
- **Restricciones vigentes**: sin pasarelas de pago reales, sin checkout, sin
  reservas y sin conectar la web pública de producción.

## Fase 5 — Catálogo comercial
- Implementado: catálogo multicliente (DIGITAL/PHYSICAL/SERVICE/BOOKABLE_SERVICE), categorías con árbol y protección de borrado, precios en centavos, disponibilidad separada del estado editorial, archivos digitales privados versionados, API admin y Storefront con ETag/304, seed idempotente Pao (3 guías, 2 servicios reservables, 4 visas sin precio inventado, 2 próximamente), integración Shop/ProductPage/Recomendaciones/landing y prueba de actualización de precio.
- Pendiente: selección visual de productos en inspectores CMS, restauración visual de globales/tema, carrito, checkout, pagos, pedidos, entrega de archivos, reservas y envíos.

## Fase 5.1 — Consolidación Comercio
- Implementado: ProductSelector reutilizable e integración en inspectores CMS (advisory/shop) y relacionados, productId estable con migración compatible, auditoría publishedData y publicación transaccional, contrato evaluateProductOffer, archivos privados fuera del estático con validación magic/checksum/protección de versiones, estados de frescura en PaoCatalogProvider, restauración de globales en UI, pruebas backend/frontend.
- Pendiente: restauración visual de tema en UI, selector de categorías si se requiere, checkout/carrito/pedidos/pagos, reservas y pruebas E2E completas del selector.

## Fase 6 — Motor comercial
- Implementado: Customer, Cart/CartItem invitado y cliente, checkout transaccional e idempotente, Order/OrderItem snapshot histórico, OrderStatusHistory/OrderEvent, secuencia atómica, cálculo fiscal configurable con bloqueo por configuración incompleta, APIs públicas y admin, pantallas admin Clientes/Pedidos/Detalle, integración carrito/checkout/confirmación en Pao, pruebas unitarias y funcionales.
- Pendiente: pasarelas de pago/webhooks, entrega digital, verificación/recuperación por correo y UI cuentas cliente, reservas, cupones, envíos, facturación, carga de PDFs definitivos y tarifa fiscal confirmada para guías Pao.

## Fase 7A — Motor de pagos
- Implementado: modelos de pagos/config/historial/conciliación/webhooks/outbox, adaptador Sandbox local, cifrado AES-GCM de credenciales y máscara, estados y transiciones, creación idempotente de pagos, webhooks firmados con deduplicación y protección de regresiones, conciliación por consulta, integración transaccional con pedidos/outbox PAYMENT_CONFIRMED, indicadores separados por entorno/moneda, UI Pagos (Transacciones/Métodos/Conciliación/Detalle), pruebas.
- Pendiente: adaptadores reales Datafast/Bendo/Nuvei, credenciales reales/producción, reembolsos, consumo outbox/entrega digital Fase 7B, notificaciones, roles financieros granulares.

## Fase 7B — Entrega digital y notificaciones
- Implementado: DownloadGrant/Token/Log/Fulfillment/Event, worker outbox persistente con lease/backoff, revalidación de pago/versión/checksum, descarga segura con límites atómicos y enlaces regenerables, versionado histórico, plantillas de correo versionadas con preview/publicación/restauración, SMTP Sandbox Mailpit, reglas/automatizaciones, historial de envíos, verificación/reset de cuentas, portal Pao de pedidos/descargas, administración de entrega en detalle de pedido.
- Pendiente: proveedores SMTP reales/SPF-DKIM-DMARC, consumo/entrega de guías Pao definitivas, perfil Pao real y UI cambio de contraseña enlazada, reservas, reembolsos/contracargos reales, seguimiento de aperturas, más pruebas unitarias de worker/fulfillment.

## Fase 8 — Servicios, Disponibilidad, Calendario y Reservas
- Implementado: motor de reservas genérico (servicios, recursos, horarios, reglas, excepciones, holds, preguntas/respuestas, historial/eventos/recordatorios), disponibilidad con zonas horarias IANA/UTC y DST, exclusión de solapamientos en PostgreSQL, checkout de reserva integrado a pedidos/pagos/outbox/worker, confirmación por pago verificado, pagos tardíos/conflictos con `PENDING_RESOLUTION` y conciliación, reprogramación/cancelación, enlace manual de reunión, ICS, panel admin Servicios/Disponibilidad/Calendario, portal Mis asesorías y Mi perfil real de Pao, notificaciones de reservas y recordatorios, seed de configuración Pao y servicio ficticio de validación.
- Pendiente: Fase 7C (pasarela real y credenciales oficiales), proveedores externos de reunión, sincronización bidireccional de calendarios, reembolsos reales/autorizados, capacidad >1, carritos mixtos de asesorías + digitales, expedientes migratorios/archivos sensibles, validación en contenedores Docker en host con Docker disponible (en este entorno se validó con PostgreSQL real local y Mailpit), capturas visuales automatizadas adicionales.

## Fase 8.1 — Consolidación y preparación
- Implementado: ocupación unificada Booking/Hold, CMS consolidado y preview por página, asistente de configuración, diagnóstico de worker, hardening JWT/scopes, flujo digital Pao real, compose dev/prod/Traefik, scripts de respaldo/restauración, E2E A–F.
- Pendiente: validación Docker/VPS real (sin Docker en este host), Fase 7C pasarela real, SMTP productivo, proveedores de reunión, calendarios bidireccionales, reembolsos reales, capacidad >1, carritos mixtos.

## Fase 9A — Infraestructura y staging
- Implementado: separación de entornos, Traefik/dominios, storage abstraído local/S3/UNYX futuro, observabilidad y panel superadmin, heartbeat worker, hardening de logs/health, preparación Datafast, compose dev/base y scripts de respaldo reforzados.
- Pendiente/bloqueado: validación Docker/VPS real (sin Docker en host actual), despliegue staging autorizado, DNS/TLS, pg_dump/restore en Docker, Fase 7C/Datafast, SMTP real, credenciales S3.

## Fase 9A.1 — UNYX Storage y validación de infraestructura
- Implementado: adaptador UNYX Storage según contrato real, configuración cifrada por sitio, StorageObject multitenant, panel Almacenamiento, migración dry-run/run/rollback.
- Bloqueado/pendiente: validación Docker real (sin Docker/WSL2 en host actual), pruebas contra UNYX Storage/R2 reales (sin URL/API Key/proyecto de pruebas autorizado), staging/VPS/DNS.

## Fase preparación despliegue VPS (2026-12-31)
- Preparado: dominios definitivos dev/prod, compose con red Traefik externa y prefijos por instancia, scripts preflight/install/update/secrets, bootstrap seguro superadmin, seed sin usuarios por defecto fuera de desarrollo, plantillas Pao dev/prod, docs de despliegue/instalación/validación real.
- Pendiente/bloqueado: autorización de despliegue/DNS/Traefik, inspección SSH (sin acceso configurado), host Docker autorizado, proyecto/API Key de pruebas UNYX Storage; no producción.
