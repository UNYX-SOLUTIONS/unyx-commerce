import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma.js";
import { AppError } from "../middleware/errorHandler.js";
import { logger } from "../utils/logger.js";
import type { SiteScope } from "../modules/cms/scope.js";
import { LocalStorageProvider } from "./storage.provider.js";
import { effectiveProviderNames, getStorageConfiguration, putObject } from "./storage.service.js";

type VisibilityFilter = "public" | "private" | "all";

interface InventoryItem {
  visibility: "public" | "private";
  entityType: "media_asset" | "digital_asset";
  entityId: string;
  key: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  localChecksum: string | null;
  expectedChecksum: string | null;
  localExists: boolean;
  targetProvider: string;
  applicable: boolean;
  alreadyMigrated: boolean;
  duplicateOf: string[];
  status: "PENDING" | "ALREADY_MIGRATED" | "NOT_APPLICABLE" | "ERROR";
  error: string | null;
  metadata: Record<string, unknown>;
}

export interface MigrationItemResult {
  visibility: "public" | "private";
  entityType: "media_asset" | "digital_asset";
  entityId: string;
  key: string;
  checksum: string;
  remoteId?: string;
  attempts: number;
  status: "MIGRATED" | "ALREADY_MIGRATED" | "SKIPPED" | "ERROR";
  error?: string;
}

const local = new LocalStorageProvider();

function sha256(buffer: Buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function sanitizeError(error: unknown): string {
  if (error instanceof AppError) return `${error.code}: ${error.message}`.slice(0, 300);
  if (error instanceof Error) return error.message.replace(/(token|secret|password|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]").slice(0, 300);
  return "Error desconocido durante la migración";
}

function publicCategory(mimeType: string): string {
  return /^image\/(jpeg|png|webp)$/i.test(mimeType) ? "catalog" : "general_document";
}

async function buildInventory(scope: SiteScope, input: { visibility?: VisibilityFilter } = {}) {
  const config = await getStorageConfiguration(scope);
  const targets = effectiveProviderNames(config);
  const visibility = input.visibility ?? "all";
  const wantPublic = visibility === "all" || visibility === "public";
  const wantPrivate = visibility === "all" || visibility === "private";
  const [mediaRows, assetRows, objects] = await Promise.all([
    wantPublic ? prisma.mediaAsset.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { createdAt: "asc" } }) : Promise.resolve([]),
    wantPrivate ? prisma.digitalAsset.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: [{ productId: "asc" }, { version: "asc" }] }) : Promise.resolve([]),
    prisma.storageObject.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId } }),
  ]);
  const objectMap = new Map(objects.map((object) => [`${object.visibility}:${object.key}`, object]));
  const items: InventoryItem[] = [];

  for (const media of mediaRows) {
    const key = `${scope.tenantId}/${scope.siteId}/${media.fileName}`;
    const existing = objectMap.get(`public:${key}`);
    let buffer: Buffer | null = null;
    let localExists = false;
    let localError: string | null = null;
    try { buffer = await local.get("public", key); localExists = true; } catch (error) { localError = error instanceof AppError && error.status === 404 ? "Archivo local no encontrado" : sanitizeError(error); }
    const localChecksum = buffer ? sha256(buffer) : null;
    const expectedChecksum = media.checksum ?? localChecksum;
    const applicable = targets.public === "unyx";
    let status: InventoryItem["status"] = "PENDING";
    let error: string | null = null;
    const alreadyMigrated = Boolean(existing && existing.provider === "unyx" && existing.remoteId && existing.checksum === (localChecksum ?? existing.checksum));
    if (!applicable) status = "NOT_APPLICABLE";
    else if (alreadyMigrated) status = "ALREADY_MIGRATED";
    else if (localError || !buffer) { status = "ERROR"; error = localError ?? "Archivo local no encontrado"; }
    else if (expectedChecksum && localChecksum !== expectedChecksum) { status = "ERROR"; error = "El checksum del archivo local no coincide con el registro de multimedia"; }
    items.push({
      visibility: "public", entityType: "media_asset", entityId: media.id, key, originalName: media.originalName, mimeType: media.mimeType,
      sizeBytes: media.sizeBytes, localChecksum, expectedChecksum, localExists,
      targetProvider: targets.public, applicable, alreadyMigrated, duplicateOf: [], status, error,
      metadata: { mediaAssetId: media.id, altText: media.altText, kind: media.kind },
    });
  }

  for (const asset of assetRows) {
    const key = `${scope.tenantId}/${scope.siteId}/${asset.productId}/${asset.fileName}`;
    const existing = objectMap.get(`private:${key}`);
    let buffer: Buffer | null = null;
    let localExists = false;
    let localError: string | null = null;
    try { buffer = await local.get("private", key); localExists = true; } catch (error) { localError = error instanceof AppError && error.status === 404 ? "Archivo local no encontrado" : sanitizeError(error); }
    const localChecksum = buffer ? sha256(buffer) : null;
    const expectedChecksum = asset.checksum;
    const applicable = targets.private === "unyx";
    let status: InventoryItem["status"] = "PENDING";
    let error: string | null = null;
    const alreadyMigrated = Boolean(existing && existing.provider === "unyx" && existing.remoteId && existing.checksum === expectedChecksum);
    if (!applicable) status = "NOT_APPLICABLE";
    else if (alreadyMigrated) status = "ALREADY_MIGRATED";
    else if (asset.mimeType !== "application/pdf") { status = "ERROR"; error = "UNYX Storage solo admite PDF para archivos digitales privados en el contrato actual"; }
    else if (!buffer || localError) { status = "ERROR"; error = localError ?? "Archivo local no encontrado"; }
    else if (localChecksum !== expectedChecksum) { status = "ERROR"; error = "El checksum del archivo local no coincide con DigitalAsset"; }
    items.push({
      visibility: "private", entityType: "digital_asset", entityId: asset.id, key, originalName: asset.originalName, mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes, localChecksum, expectedChecksum, localExists,
      targetProvider: targets.private, applicable, alreadyMigrated, duplicateOf: [], status, error,
      metadata: { productId: asset.productId, assetVersion: asset.version, active: asset.active, maxDownloads: asset.maxDownloads, accessPeriodDays: asset.accessPeriodDays },
    });
  }

  // Detección de duplicados por checksum (se reportan, no se colapsan para conservar referencias/versiones).
  const byChecksum = new Map<string, InventoryItem[]>();
  for (const item of items) {
    if (!item.localChecksum) continue;
    const group = byChecksum.get(item.localChecksum) ?? [];
    group.push(item);
    byChecksum.set(item.localChecksum, group);
  }
  const duplicates: Array<{ checksum: string; keys: string[] }> = [];
  for (const [checksum, group] of byChecksum.entries()) {
    if (group.length > 1) {
      duplicates.push({ checksum, keys: group.map((item) => `${item.visibility}:${item.key}`) });
      for (const item of group) item.duplicateOf = group.filter((other) => other.key !== item.key).map((other) => other.key);
    }
  }

  const summary = {
    total: items.length,
    pending: items.filter((i) => i.status === "PENDING").length,
    pendingBytes: items.filter((i) => i.status === "PENDING").reduce((sum, i) => sum + i.sizeBytes, 0),
    alreadyMigrated: items.filter((i) => i.status === "ALREADY_MIGRATED").length,
    notApplicable: items.filter((i) => i.status === "NOT_APPLICABLE").length,
    errors: items.filter((i) => i.status === "ERROR").length,
    duplicates: duplicates.length,
  };
  return {
    scope: { tenantId: scope.tenantId, siteId: scope.siteId },
    generatedAt: new Date().toISOString(),
    visibility,
    targets,
    sourceProvider: "local",
    dryRun: true,
    summary,
    duplicates,
    items,
    errors: items.filter((i) => i.status === "ERROR").map((i) => ({ visibility: i.visibility, entityId: i.entityId, key: i.key, error: i.error })),
    notes: [
      "Los archivos originales locales no se eliminan durante la migración.",
      "Las imágenes públicas usan la categoría catalog (KEEP_ORIGINAL) para no descartar el original; los PDF privados usan general_document (ORIGINAL_ONLY).",
      "Cada referencia lógica/versión conserva su propia clave; los duplicados por checksum se informan sin colapsar referencias.",
      "El rollback elimina las referencias migradas del lote para volver a leer los archivos locales; no borra los originales.",
    ],
  };
}

export async function dryRunStorageMigration(scope: SiteScope, input: { visibility?: VisibilityFilter } = {}) {
  return buildInventory(scope, input);
}

export async function runStorageMigration(scope: SiteScope, actorId: string, input: { visibility?: VisibilityFilter; limit?: number; batchId?: string } = {}) {
  const config = await getStorageConfiguration(scope);
  const targets = effectiveProviderNames(config);
  if (targets.public !== "unyx" && targets.private !== "unyx") {
    throw new AppError(409, "UNYX_STORAGE_NOT_CONFIGURED", "El sitio no tiene UNYX Storage configurado como proveedor público o privado; configura y prueba la conexión antes de migrar");
  }
  const inventory = await buildInventory(scope, { visibility: input.visibility });
  const batchId = input.batchId?.trim() || `mig-${new Date().toISOString().replace(/[-:.]/g, "")}-${randomUUID().slice(0, 8)}`;
  const pending = inventory.items.filter((item) => item.status === "PENDING").slice(0, input.limit && input.limit > 0 ? input.limit : undefined);
  const results: MigrationItemResult[] = [];
  let migrated = 0;
  let migratedBytes = 0;
  const errors: Array<{ key: string; visibility: string; entityType: string; entityId: string; error: string }> = [];

  for (const item of inventory.items.filter((i) => i.status === "ALREADY_MIGRATED" || i.status === "NOT_APPLICABLE")) {
    results.push({ visibility: item.visibility, entityType: item.entityType, entityId: item.entityId, key: item.key, checksum: item.localChecksum ?? item.expectedChecksum ?? "", attempts: 0, status: item.status === "ALREADY_MIGRATED" ? "ALREADY_MIGRATED" : "SKIPPED" });
  }

  for (const item of pending) {
    let attempts = 0;
    let lastError: unknown = null;
    let success = false;
    while (attempts < 3 && !success) {
      attempts += 1;
      try {
        const buffer = await local.get(item.visibility, item.key);
        const actualChecksum = sha256(buffer);
        if (actualChecksum !== item.expectedChecksum) throw new AppError(409, "LOCAL_CHECKSUM_MISMATCH", "El archivo local cambió y su checksum no coincide con el registro");
        const result = await putObject(scope, item.visibility, item.key, buffer, {
          contentType: item.mimeType,
          originalName: item.originalName,
          category: item.visibility === "public" ? publicCategory(item.mimeType) : "general_document",
          externalEntityType: item.entityType,
          externalEntityId: item.entityId,
          idempotencyKey: `mig-${sha256(Buffer.from(`${item.visibility}:${item.key}:${actualChecksum}`)).slice(0, 40)}`,
          metadata: { ...item.metadata, migration_batch_id: batchId, source_provider: "local" },
        });
        if (result.checksum !== actualChecksum) throw new AppError(502, "REMOTE_CHECKSUM_MISMATCH", "El checksum remoto no coincide con el archivo local");
        const metadata = (item.metadata ?? {}) as Record<string, unknown>;
        await prisma.storageObject.update({
          where: { tenantId_siteId_visibility_key: { tenantId: scope.tenantId, siteId: scope.siteId, visibility: item.visibility, key: item.key } },
          data: {
            sourceProvider: "local",
            migrationBatchId: batchId,
            status: "ACTIVE",
            metadata: {
              ...(result.metadata ?? {}),
              migrationBatchId: batchId,
              sourceProvider: "local",
              sourceChecksum: actualChecksum,
              entityType: item.entityType,
              entityId: item.entityId,
              ...(item.visibility === "public" ? { mediaAssetId: item.entityId } : { productId: metadata.productId, assetVersion: metadata.assetVersion }),
            } as Prisma.InputJsonValue,
          },
        });
        migrated += 1;
        migratedBytes += buffer.length;
        results.push({ visibility: item.visibility, entityType: item.entityType, entityId: item.entityId, key: item.key, checksum: actualChecksum, remoteId: result.remoteId ?? undefined, attempts, status: "MIGRATED" });
        success = true;
      } catch (error) {
        lastError = error;
        if (attempts < 3) await new Promise((resolve) => setTimeout(resolve, 120 * attempts));
      }
    }
    if (!success) {
      const message = sanitizeError(lastError);
      errors.push({ key: item.key, visibility: item.visibility, entityType: item.entityType, entityId: item.entityId, error: message });
      results.push({ visibility: item.visibility, entityType: item.entityType, entityId: item.entityId, key: item.key, checksum: item.localChecksum ?? item.expectedChecksum ?? "", attempts, status: "ERROR", error: message });
      await prisma.storageObject.updateMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, visibility: item.visibility, key: item.key, provider: "local" }, data: { status: "ERROR" } }).catch(() => undefined);
    }
  }

  const failedItems = inventory.items.filter((item) => item.status === "ERROR");
  for (const item of failedItems) {
    errors.push({ key: item.key, visibility: item.visibility, entityType: item.entityType, entityId: item.entityId, error: item.error ?? "Error de inventario" });
  }
  const summary = {
    total: inventory.summary.total,
    attempted: pending.length,
    migrated,
    migratedBytes,
    alreadyMigrated: inventory.summary.alreadyMigrated,
    notApplicable: inventory.summary.notApplicable,
    skippedDueToLimit: Math.max(0, inventory.summary.pending - pending.length),
    duplicates: inventory.summary.duplicates,
    errors: errors.length,
  };
  await prisma.notificationEvent.create({
    data: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      type: "STORAGE_MIGRATION_RUN",
      aggregateId: batchId,
      payload: { actorId, batchId, visibility: inventory.visibility, summary, errorsCount: errors.length } as Prisma.InputJsonValue,
    },
  });
  logger.info({ batchId, siteId: scope.siteId, migrated, errors: errors.length }, "storage: migración local→UNYX Storage ejecutada sin eliminar originales");
  return {
    dryRun: false,
    batchId,
    startedAt: inventory.generatedAt,
    finishedAt: new Date().toISOString(),
    targets: inventory.targets,
    sourceProvider: "local",
    localOriginalsIntact: true,
    summary,
    duplicates: inventory.duplicates,
    errors,
    results,
  };
}

export async function rollbackStorageMigration(scope: SiteScope, actorId: string, batchId: string) {
  if (!batchId || batchId.length > 120) throw new AppError(400, "MIGRATION_BATCH_REQUIRED", "Indica el identificador de lote de migración a revertir");
  const rows = await prisma.storageObject.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, migrationBatchId: batchId, provider: "unyx", sourceProvider: "local" }, select: { id: true, visibility: true, key: true, remoteId: true } });
  if (rows.length === 0) throw new AppError(404, "MIGRATION_BATCH_NOT_FOUND", "No existen objetos migrados en ese lote para este sitio");
  const deleted = await prisma.storageObject.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  await prisma.notificationEvent.create({
    data: { tenantId: scope.tenantId, siteId: scope.siteId, type: "STORAGE_MIGRATION_ROLLBACK", aggregateId: batchId, payload: { actorId, batchId, rolledBack: deleted.count, remoteDeleted: 0, localOriginalsIntact: true } as Prisma.InputJsonValue },
  });
  return {
    batchId,
    rolledBack: deleted.count,
    remoteObjectsDeleted: 0,
    localOriginalsIntact: true,
    note: "Las referencias migradas fueron retiradas; los archivos locales originales permanecen y vuelven a ser la fuente de lectura. Los objetos remotos no se eliminan automáticamente; su limpieza requiere autorización/procedimiento separado.",
  };
}

