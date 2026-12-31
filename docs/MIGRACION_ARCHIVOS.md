# Migración de archivos — Local → UNYX Storage

## 1. Herramienta

- **UI:** Configuración → Almacenamiento → sección “Migración local → UNYX Storage” (solo superadmin).
- **API:** `/api/v1/admin/storage/migration/plan`, `/run`, `/rollback` (solo superadmin).
- **Servicio:** `apps/backend/src/storage/storage.migration.ts`.
- **Requisito previo:** sitio con `provider=unyx` (público) y/o `privateProvider=unyx` (privado, solo PDF), proyecto configurado y prueba de conexión satisfactoria.

## 2. Inventario y dry-run

`GET /api/v1/admin/storage/migration/plan?siteId=...&visibility=all|public|private`

- Inventaría:
  - Públicos: todos los `MediaAsset` del sitio, clave lógica `{tenantId}/{siteId}/{fileName}`, leyendo el archivo local para calcular SHA-256 y compararlo con `MediaAsset.checksum`.
  - Privados: todas las versiones `DigitalAsset` del sitio, clave `{tenantId}/{siteId}/{productId}/{fileName}`, con checksum esperado de `DigitalAsset.checksum`.
- Clasifica cada elemento:
  - `PENDING`: archivo local íntegro, destino UNYX configurado, aún sin migrar.
  - `ALREADY_MIGRATED`: existe `StorageObject` del sitio con `provider=unyx`, `remoteId` y checksum coincidente.
  - `NOT_APPLICABLE`: el proveedor destino de esa visibilidad no es UNYX Storage.
  - `ERROR`: archivo local faltante, checksum local no coincide, o tipo no soportado (p. ej. ZIP/Office privado).
- **Detección de duplicados:** agrupa por checksum y reporta grupos; no colapsa referencias ni versiones (cada clave lógica conserva su propia referencia).
- **Sin efectos secundarios:** el dry-run no sube archivos, no crea `StorageObject`, no modifica archivos locales.

## 3. Ejecución

`POST /api/v1/admin/storage/migration/run` body `{ visibility?, limit?, batchId? }`

- Genera un `batchId` (`mig-<timestamp>-<sufijo>`) o usa el indicado.
- Re-ejecuta el inventario y toma los elementos `PENDING` (opcionalmente limitados).
- Por cada elemento:
  1. Lee el archivo local y recalcula SHA-256; si cambió respecto al registro, falla sin subir.
  2. Sube a UNYX Storage mediante `putObject` con:
     - `category=catalog` para imágenes públicas (KEEP_ORIGINAL) o `general_document` para PDF/documentos (ORIGINAL_ONLY).
     - `Idempotency-Key` determinista `mig-<sha256(visibility:key:checksum)>` (reintentos seguros sin duplicar archivo remoto).
     - `external_module=unyx-commerce`, `external_entity_type`, `external_entity_id`, metadata con lote/proveedor origen/productId/versión.
  3. Verifica que `original_sha256` devuelto por UNYX Storage coincida con el checksum local.
  4. Crea/actualiza `StorageObject` del sitio con `provider=unyx`, `remoteId`, `sourceProvider=local`, `migrationBatchId`, checksum y metadata de variantes/optimización.
  5. Reintenta hasta 3 veces con backoff corto ante errores transitorios (`503/timeout`); errores definitivos se registran por elemento y continúan con los demás.
- **No elimina archivos locales originales** en ningún caso.
- Registra auditoría `STORAGE_MIGRATION_RUN` (sin secretos) y log estructurado con `batchId`/conteos.
- Devuelve resumen (`total`, `attempted`, `migrated`, `migratedBytes`, `alreadyMigrated`, `notApplicable`, `skippedDueToLimit`, `duplicates`, `errors`), errores por clave y resultados por elemento (`MIGRATED`, `ALREADY_MIGRATED`, `SKIPPED`, `ERROR`, intentos).

## 4. Rollback

`POST /api/v1/admin/storage/migration/rollback` body `{ batchId }`

- Busca `StorageObject` del sitio con `migrationBatchId`, `provider=unyx`, `sourceProvider=local` y elimina esas referencias.
- Los archivos locales originales permanecen; las lecturas (`getObject`) vuelven al fallback local para esas claves.
- **No elimina objetos remotos automáticamente** (`remoteObjectsDeleted: 0`); su limpieza requiere procedimiento autorizado separado.
- No afecta objetos nuevos subidos directamente a UNYX fuera del lote.
- Después del rollback, si el sitio va a operar en local, el superadmin debe cambiar `provider`/`privateProvider` a `local`. Si permanece en UNYX, los archivos revertidos se leen de local hasta nueva migración.
- Auditoría `STORAGE_MIGRATION_ROLLBACK`.

## 5. Protecciones y restricciones

- Solo superadmin; scope de sitio validado; sin acceso a tenant/sitio ajeno.
- No se migran archivos reales de Pao Barzallo automáticamente; la acción requiere autorización expresa del superadmin y un proyecto de pruebas de UNYX Storage autorizado.
- No se modifica el bucket R2 productivo ni se pide/expone la API Key en el navegador.
- `limit` permite migraciones controladas por lotes; duplicados se informan; errores por tipo no soportado (ZIP/Office/EPUB/TXT privados) quedan registrados y esos archivos permanecen en local.
- Ante fallo de base de datos tras subir a UNYX, `putObject` intenta compensación remota; el reintento usa la misma idempotencia.

## 6. Pruebas ejecutadas

En `apps/backend/tests/storage.integration.test.ts` (mock contractual local de UNYX Storage, archivos ficticios):

- Inventario dry-run: 4 elementos ficticios (2 imágenes públicas con bytes duplicados, 1 PDF privado, 1 ZIP privado): `pending=3`, `errors=1` (ZIP no soportado), `duplicates=1`; no se crean objetos ni se sube nada.
- Ejecución con fallo transitorio simulado (`503` primera subida): reintento con `attempts=2`, 3 migrados, 1 error de tipo no soportado, `localOriginalsIntact=true`.
- Verificación de `StorageObject` con `remoteId`, `migrationBatchId`, `sourceProvider=local`, checksums; lectura posterior desde UNYX; originales locales intactos.
- Rollback del lote: 3 referencias retiradas, 0 objetos remotos eliminados, originales locales intactos, lectura vuelve a local; conteo remoto del proyecto sin cambios.
- Cifrado de credenciales: `credentialsCiphertext` y respuestas de overview no contienen la API Key.

**Pendiente real:** ejecutar la migración contra una instancia real de UNYX Storage con proyecto de pruebas autorizado (URL/API Key) y validar visualmente A/B/C/E/G; no se ejecutó contra R2 productivo.
