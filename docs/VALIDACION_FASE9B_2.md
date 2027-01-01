# Validación Fase 9B.2 — Evidencias locales y pendientes

**Fecha:** 2027-01-01  
**Entorno local:** Windows 11, Node 22/pnpm 10.33.2, Git Bash, sin daemon Docker, sin PostgreSQL en `localhost:5434`, sin Chromium/Playwright, sin acceso al VPS ni a UNYX Storage/R2 real.

## 1. Clasificación de validaciones

| Nivel | Resultado |
|---|---|
| Implementado | FIX-01 a FIX-11 implementados en código y documentados |
| Pruebas unitarias backend | **OK** — 123/123 pruebas no dependientes de PostgreSQL (incluye 28 casos nuevos de FIX-01/02/05/06/07/11 y 4 de plantillas); ver §2 |
| Pruebas unitarias frontend | **OK** — 30/30 (incluye 6 nuevas de slug, timeouts/errores) |
| Typecheck / lint / build | **OK** — backend y frontend; `prisma validate` y `prisma generate` OK |
| Typecheck/lint/build | OK en ambos; frontend build incluye nuevos componentes |
| Pruebas de integración con PostgreSQL | **Bloqueado** — PostgreSQL no disponible localmente en `localhost:5434` (30 pruebas de 7 archivos no ejecutadas por conexión) |
| Docker real (`compose config`/build/up) | **Bloqueado** — CLI Docker existe, daemon no disponible |
| E2E navegador / Playwright | **Bloqueado** — sin Chromium/`@playwright/test`; sin PostgreSQL |
| E2E flujo comercial digital | **Pendiente/bloqueado** — requiere PostgreSQL/Storage/pruebas aisladas |
| Validación en staging/VPS | **Pendiente** — no se conectó al VPS; la realizará el administrador tras `git pull && bash deploy.sh` |

## 2. Comandos y resultados backend

```bash
pnpm --filter @unyx-commerce/backend type-check
# > tsc --noEmit  (sin errores)

pnpm --filter @unyx-commerce/backend lint
# > eslint src tests  (sin errores)

pnpm --filter @unyx-commerce/backend build
# > tsc -p tsconfig.json  (sin errores)

pnpm --filter @unyx-commerce/backend exec prisma validate
# The schema at prisma\schema.prisma is valid

pnpm --filter @unyx-commerce/backend exec prisma generate
# Generated Prisma Client OK

pnpm --filter @unyx-commerce/backend exec vitest run \
  tests/mediaOptimization.test.ts \
  tests/digitalPolicyUpload.test.ts \
  tests/storageDeletion.test.ts \
  tests/storageReconciliation.test.ts \
  tests/storageProviderDelivery.test.ts \
  tests/unyxStorage.test.ts \
  tests/storage.test.ts
# Test Files 7 passed (7) | Tests 34 passed (34)

pnpm --filter @unyx-commerce/backend exec vitest run tests/envTemplates.test.ts
# Test Files 1 passed (1) | Tests 4 passed (4)

pnpm --filter @unyx-commerce/backend exec vitest run --exclude 'tests/*integration*'
# Test Files 20 passed, 3 failed (23) | Tests 123 passed, 4 failed (127)
# Fallas exclusivamente por: Can't reach database server at `localhost:5434`
#   tests/bootstrapAdmin.test.ts (1), tests/health.test.ts (1), tests/observability.test.ts (2)

pnpm --filter @unyx-commerce/backend test
# Test Files 20 passed, 7 failed (27) | Tests 123 passed, 30 failed (153)
# Las 30 fallas de 7 archivos son errores de conexión PostgreSQL local:
# bookings.integration, bootstrapAdmin, health, observability, phase81.integration,
# phase9b.provisioning.integration, storage.integration.
```

### Cobertura nueva backend
- `mediaOptimization.test.ts` (7): detección MIME real (WebP/JPEG/PNG/GIF/PDF/fallback); metadatos optimizado 4.58 MB→118 KB; PNG transparencia; fallback con motivo; local sin metadatos; sin `StorageObject`.
- `digitalPolicyUpload.test.ts` (7): default 3/30; `null` ilimitado; `0`; N; fallback a columnas `DigitalAsset`; validación Zod; límite exacto vs +1 byte; límite separado no PDF; MIME inválido; PDF corrupto; vacío.
- `storageDeletion.test.ts` (7): 403 sin `files:delete` conserva local y job `FAILED`; fallo local tras eliminar remoto deja `REMOTE_DELETED`; éxito completó y audita; reintento COMPLETED no llama Storage; `REMOTE_DELETED` no repite DELETE remoto; reintento FAILED conserva local si falla; aislamiento por sitio (404).
- `storageReconciliation.test.ts` (3): dry-run detecta eliminación fallida, huérfano candidato e historial; filtros visibilidad/tipo y objeto remoto ausente; versiones inconsistentes; consultas acotadas a tenant/site.
- `storageProviderDelivery.test.ts` (4): `primary` → fallback `original`; captura de metadatos; 403 `UNYX_STORAGE_FORBIDDEN` con motivo real y 429 rate limit; `inspectRemote` sin descargar.

## 3. Comandos y resultados frontend

```bash
pnpm --filter @unyx-commerce/frontend type-check   # tsc --noEmit OK
pnpm --filter @unyx-commerce/frontend lint         # eslint src OK
pnpm --filter @unyx-commerce/frontend test         # 8 files, 30 tests passed
pnpm --filter @unyx-commerce/frontend build        # vite build OK (1941 modules)
```

Nuevas pruebas: `slug.test.ts` (3) y `utils/upload.test.ts` (3). `hero.test.ts` actualizado con `optimization` del DTO.

Pruebas de despliegue tras ampliar `validate-env.sh`:

```bash
bash infrastructure/scripts/tests/deploy-scripts.test.sh
# Deploy script tests: 26 passed, 0 failed (Docker/git/curl/flock simulados)
```

## 4. Pruebas no ejecutadas y motivo

| Prueba obligatoria | Estado | Motivo / cómo reproducir |
|---|---|---|
| Matriz PDF sintéticos 19 KB/1 MB/8 MB/15 MB/25 MB/50 MB/100 MB | Pendiente | No hay servidor/DB/Storage real local; ejecutar en entorno de prueba con PDFs sintéticos, verificando 8 MB sin `NS_BINDING_ABORTED`, límite exacto aceptado y +1 byte rechazado; ajustar `DIGITAL_MAX_UPLOAD_MB` si Storage impone un máximo menor |
| Transferencia lenta / cancelación durante transferencia y procesamiento | Pendiente | Requiere navegador/harness de red; el código implementa AbortController y verificación previa al reintento; pruebas unitarias cubren detección de cancelación |
| Carga repetida concurrente / fallo de persistencia posterior a remoto | Pendiente | Requiere PostgreSQL real; la lógica de idempotencia por checksum y el job `digital_asset_version` están implementados y probados parcialmente con mocks |
| Eliminación con API Key sin `files:delete` / inválida / timeout remoto | Pendiente real | Mocks unitarios cubren 403/429/429/404; falta validar con UNYX Storage real sin ampliar permisos |
| Reconciliación dry-run real y acción auditada | Pendiente | Unitarias cubren hallazgos/filtros; falta ejecutar sobre staging con Storage real |
| Flujo comercial digital E2E de 18 pasos | Pendiente | Requiere PostgreSQL y Storage/pruebas aisladas; no usar documentos reales ni staging de Pao |
| Docker real (`deploy.sh --check`, build, migración, healthchecks, HTTPS) | Bloqueado | Daemon Docker local no disponible (`failed to connect ... dockerDesktopLinuxEngine`); no se conectó al VPS |
| Playwright/Chromium | Bloqueado | Sin navegador/dependencia en esta máquina |
| Suite de storefront Pao Barzallo | No hay paquete separado en el workspace | El monorepo solo contiene `apps/backend` y `apps/frontend`; la integración Storefront se cubre en pruebas backend (`commerceCheckout`, `phase81`, etc.), bloqueadas por PostgreSQL local |

## 5. Verificación de seguridad y restricciones

- No se agregaron secretos a Git; solo se actualizaron plantillas con defaults seguros y documentación.
- No se ejecutó `seed`, `migrate reset`, `db push`, `docker prune`, `down -v`, `git push --force` ni conexión al VPS.
- No se modificaron Traefik, DNS, R2 productivo, volumenes, clientes/credenciales existentes ni el sitio demo de Pao.
- `deploy.sh` se mantiene como único punto de despliegue; la migración nueva se aplica automáticamente en la etapa 07; las variables nuevas tienen default y son compatibles con `.env.staging` existente.
- No se ampliaron permisos de API Keys; los errores de permisos se muestran y conservan la referencia local.

## 6. Instrucciones de validación posterior al despliegue

1. **Antes del despliegue (solo lectura):** `cd /docker/unyx-commerce && git pull && bash deploy.sh --check`; revisar que no haya errores de preflight.
2. **Despliegue:** `bash deploy.sh`; confirmar las 10 etapas OK, migración `20270101230000_phase9b2_storage_consistency_upload_limits` aplicada por etapa 07 y `DEPLOY COMPLETADO`; luego `bash deploy.sh --status` (4 contenedores healthy, versión registrada, respaldo).
3. **Salud base:** comprobar `https://api.dev.commerce.unyxsolutions.com/api/health` y `/api/health/ready`, frontend `https://dev.commerce.unyxsolutions.com`, heartbeat del worker en `--status`. No ejecutar seed ni reset.
4. **Multimedia (FIX-01/02):** subir una imagen JPEG grande; abrir la URL pública resultante (extensión `.jpg`) y verificar en DevTools `Content-Type: image/webp` si hay optimización, `Content-Length` coherente con el tamaño entregado, `ETag`/`Cache-Control`/`X-Content-Type-Options`; verificar tarjeta con peso/dimensiones original y optimizado, formato original/entregado, % reducción, proveedor, estado, original conservado y fallback si ocurre. Probar PNG con transparencia y un archivo local sin metadatos si existe.
5. **Slugs (FIX-03):** en Clientes/Sitios/Productos/Categorías/Páginas escribir nombre con acentos/símbolos, verificar sugerencia en tiempo real, editar manualmente y confirmar que no se sobrescribe, usar Regenerar y comprobar mensaje de conflicto; editar un elemento existente y confirmar que cambiar el nombre no altera su slug.
6. **Categorías (FIX-04):** abrir un producto en un sitio con y sin categorías; verificar búsqueda, selección múltiple, chips, eliminación individual, estado vacío y creación rápida; guardar borrador y publicar y volver a editar para confirmar persistencia; intentar asociar una categoría de otro sitio no debe ser posible desde UI/API.
7. **Archivo digital y política (FIX-06):** en un producto digital verificar textos reales (sin “futuro”), guardar 3 descargas/30 días y recargar; probar vacío=ilimitado y 0; comprobar que un pedido pagado en sandbox genera grant con esos límites (flujo controlado en base de pruebas), que agotar el límite/expirar rechaza y que la descarga admin no consume el límite.
8. **Carga grande y UX (FIX-07/08/09/10):** subir PDFs sintéticos 19 KB, 1 MB, 8 MB, 15 MB, 25 MB, 50 MB, 100 MB según límite configurado; confirmar que 8 MB completa sin `NS_BINDING_ABORTED`; verificar barra/%/bytes reales, estados, cancelar y reintentar; probar archivo >límite (mensaje con límite), MIME inválido y PDF corrupto; revisar que los errores muestran `[Ref: ...]` y que los logs no contienen API Keys/tokens/URLs firmadas.
9. **Eliminación y reconciliación (FIX-05/11):** con una API Key de prueba sin `files:delete`, eliminar un archivo de Multimedia y confirmar que la referencia local permanece, se muestra el 403 real y queda job `FAILED`; corregir scope/credencial de prueba y usar `Almacenamiento → Reconciliación → Reintentar eliminación` (confirmar auditoría y `COMPLETED`). Ejecutar diagnóstico dry-run y revisar hallazgos sin que se borre ningún huérfano automáticamente. Repetir eliminación ya completada y confirmar idempotencia.
10. **Aislamiento y datos existentes:** confirmar que Pao Barzallo, `pao-barzallo`, `dev.pbarzallo.unyxsolutions.com`, SUPER_ADMIN, clientes, sitios, productos, credenciales y archivos existentes siguen operativos; verificar que no se modificaron Traefik/DNS/volúmenes/otras apps del VPS.
