import { randomUUID } from "node:crypto";
import path from "node:path";
import { type Prisma, type StorageDeletionJob } from "@prisma/client";
import { prisma } from "../config/prisma.js";
import { AppError } from "../middleware/errorHandler.js";
import { recordAdminAudit } from "../modules/provisioning/audit.js";
import type { SiteScope } from "../modules/cms/scope.js";
import { normalizeStorageKey, type StorageVisibility } from "./storage.provider.js";
import { deleteObject, effectiveProviderNames, getStorageConfiguration } from "./storage.service.js";

export interface DeletionIntentInput {
  scope: SiteScope;
  entityType: "media_asset" | "media_asset_replaced" | "digital_asset" | "digital_asset_version";
  entityId: string;
  visibility: StorageVisibility;
  objectKey: string;
  requestedById?: string | null;
  correlationId?: string | null;
  metadata?: Record<string, unknown>;
}

function safeError(error: unknown): { code: string; message: string } {
  if (error instanceof AppError) return { code: error.code, message: error.message.slice(0, 400) };
  if (error instanceof Error) return { code: "STORAGE_DELETION_FAILED", message: error.message.slice(0, 400) };
  return { code: "STORAGE_DELETION_FAILED", message: "No fue posible completar la operación de eliminación" };
}

async function auditSafely(input: Parameters<typeof recordAdminAudit>[0]) {
  await recordAdminAudit(input).catch(() => undefined);
}

async function cleanupLocalEntity(job: StorageDeletionJob): Promise<void> {
  const expectedFileName = path.basename(job.objectKey);
  if (job.entityType === "media_asset") {
    await prisma.mediaAsset.deleteMany({
      where: { id: job.entityId, tenantId: job.tenantId, siteId: job.siteId, fileName: expectedFileName },
    });
    return;
  }
  if (job.entityType === "digital_asset") {
    await prisma.digitalAsset.deleteMany({
      where: { id: job.entityId, tenantId: job.tenantId, siteId: job.siteId, fileName: expectedFileName },
    });
    return;
  }
  // media_asset_replaced / digital_asset_version: la referencia activa ya apunta a un archivo nuevo.
}

async function processJob(jobId: string, actorId?: string | null): Promise<StorageDeletionJob> {
  const job = await prisma.storageDeletionJob.findUnique({ where: { id: jobId } });
  if (!job) throw new AppError(404, "DELETION_JOB_NOT_FOUND", "Operación de eliminación no encontrada");
  if (job.state === "COMPLETED") return job;

  if (job.state !== "REMOTE_DELETED") {
    try {
      await deleteObject({ tenantId: job.tenantId, siteId: job.siteId }, job.visibility as StorageVisibility, job.objectKey);
    } catch (error) {
      const info = safeError(error);
      await prisma.storageDeletionJob.update({
        where: { id: job.id },
        data: {
          state: "FAILED",
          attempts: { increment: 1 },
          lastError: info.message,
          lastErrorCode: info.code,
          requestedById: actorId ?? job.requestedById,
        },
      });
      await auditSafely({
        action: "STORAGE_DELETE_FAILED",
        actor: "admin",
        actorUserId: actorId ?? job.requestedById ?? null,
        tenantId: job.tenantId,
        siteId: job.siteId,
        metadata: { jobId: job.id, entityType: job.entityType, entityId: job.entityId, objectKey: job.objectKey, provider: job.provider, errorCode: info.code, error: info.message },
      });
      throw error;
    }
    await prisma.storageDeletionJob.update({
      where: { id: job.id },
      data: {
        state: "REMOTE_DELETED",
        attempts: { increment: 1 },
        remoteDeletedAt: new Date(),
        lastError: null,
        lastErrorCode: null,
        requestedById: actorId ?? job.requestedById,
      },
    });
  }

  try {
    await cleanupLocalEntity(job);
  } catch (error) {
    const info = safeError(error);
    await prisma.storageDeletionJob.update({
      where: { id: job.id },
      data: { state: "REMOTE_DELETED", attempts: { increment: 1 }, lastError: info.message.slice(0, 400), lastErrorCode: "LOCAL_CLEANUP_FAILED", requestedById: actorId ?? job.requestedById },
    });
    throw new AppError(500, "STORAGE_DELETION_LOCAL_FAILED", "El archivo remoto fue eliminado pero falló la actualización local; la operación quedó registrada para reconciliación");
  }

  const completed = await prisma.storageDeletionJob.update({
    where: { id: job.id },
    data: { state: "COMPLETED", completedAt: new Date(), lastError: null, lastErrorCode: null, attempts: { increment: 1 }, requestedById: actorId ?? job.requestedById },
  });
  await auditSafely({
    action: "STORAGE_DELETE_COMPLETED",
    actor: "admin",
    actorUserId: actorId ?? job.requestedById ?? null,
    tenantId: job.tenantId,
    siteId: job.siteId,
    metadata: { jobId: job.id, entityType: job.entityType, entityId: job.entityId, objectKey: job.objectKey, provider: job.provider, attempts: completed.attempts },
  });
  return completed;
}

export async function createDeletionIntent(input: DeletionIntentInput): Promise<StorageDeletionJob> {
  const objectKey = normalizeStorageKey(input.objectKey);
  const existingObject = await prisma.storageObject.findUnique({
    where: { tenantId_siteId_visibility_key: { tenantId: input.scope.tenantId, siteId: input.scope.siteId, visibility: input.visibility, key: objectKey } },
  });
  const config = await getStorageConfiguration(input.scope);
  const provider = existingObject?.provider ?? effectiveProviderNames(config)[input.visibility];
  const correlationId = input.correlationId?.trim() || randomUUID();
  const job = await prisma.storageDeletionJob.create({
    data: {
      tenantId: input.scope.tenantId,
      siteId: input.scope.siteId,
      entityType: input.entityType,
      entityId: input.entityId,
      visibility: input.visibility,
      provider,
      objectKey,
      remoteId: existingObject?.remoteId ?? null,
      state: "PENDING",
      correlationId,
      requestedById: input.requestedById ?? null,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
  await auditSafely({
    action: "STORAGE_DELETE_REQUESTED",
    actor: "admin",
    actorUserId: input.requestedById ?? null,
    tenantId: input.scope.tenantId,
    siteId: input.scope.siteId,
    metadata: { jobId: job.id, entityType: job.entityType, entityId: job.entityId, objectKey: job.objectKey, provider: job.provider, correlationId },
  });
  return job;
}

/**
 * Flujo distribuido de eliminación: intención registrada -> eliminación remota -> limpieza local.
 * Si Storage falla, la referencia local permanece intacta y el job queda recuperable (FAILED).
 * Si Storage elimina pero falla la limpieza local, el job queda REMOTE_DELETED para reconciliación.
 */
export async function deleteStoredResource(input: DeletionIntentInput): Promise<{ jobId: string; state: string; attempts: number }> {
  const job = await createDeletionIntent(input);
  const processed = await processJob(job.id, input.requestedById ?? null);
  return { jobId: processed.id, state: processed.state, attempts: processed.attempts };
}

export async function retryDeletionJob(scope: SiteScope, jobId: string, actorId?: string | null): Promise<StorageDeletionJob> {
  const job = await prisma.storageDeletionJob.findFirst({ where: { id: jobId, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!job) throw new AppError(404, "DELETION_JOB_NOT_FOUND", "Operación de eliminación no encontrada");
  if (job.state === "COMPLETED") return job;
  try {
    const processed = await processJob(job.id, actorId ?? null);
    await auditSafely({
      action: "STORAGE_RECONCILIATION_RETRY_DELETION",
      actor: "admin",
      actorUserId: actorId ?? null,
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      metadata: { jobId: job.id, result: processed.state, attempts: processed.attempts },
    });
    return processed;
  } catch (error) {
    await auditSafely({
      action: "STORAGE_RECONCILIATION_RETRY_DELETION",
      actor: "admin",
      actorUserId: actorId ?? null,
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      metadata: { jobId: job.id, result: "FAILED", errorCode: error instanceof AppError ? error.code : "UNKNOWN" },
    });
    throw error;
  }
}
