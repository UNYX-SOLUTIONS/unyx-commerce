import { type Request, type Response } from "express";
import { z } from "zod";
import { AppError } from "../../middleware/errorHandler.js";
import { getActor } from "../cms/cms.utils.js";
import { resolveSiteScope } from "../cms/scope.js";
import { dryRunStorageMigration, rollbackStorageMigration, runStorageMigration } from "../../storage/storage.migration.js";
import { getEffectiveUploadLimits, getStorageOverview, saveStorageConfiguration, testStorageConnection } from "../../storage/storage.service.js";
import { retryDeletionJob } from "../../storage/storage.deletion.js";
import { runStorageReconciliation } from "../../storage/storage.reconciliation.js";
import { recordAdminAudit } from "../provisioning/audit.js";

const credentialsSchema = z.object({
  apiKey: z.string().trim().max(500).optional(),
  endpoint: z.string().trim().max(500).optional(),
  region: z.string().trim().max(80).optional(),
  bucket: z.string().trim().max(160).optional(),
  accessKey: z.string().trim().max(200).optional(),
  secretKey: z.string().trim().max(400).optional(),
  forcePathStyle: z.boolean().optional(),
  prefix: z.string().trim().max(160).optional(),
}).optional().nullable();

const configSchema = z.object({
  provider: z.enum(["local", "s3", "unyx"]),
  privateProvider: z.enum(["local", "s3", "unyx"]).nullable().optional(),
  projectId: z.string().trim().max(160).nullable().optional(),
  projectName: z.string().trim().max(200).nullable().optional(),
  mediaMaxUploadMb: z.coerce.number().int().min(1).max(100).nullable().optional(),
  digitalMaxUploadMb: z.coerce.number().int().min(1).max(100).nullable().optional(),
  credentials: credentialsSchema,
}).strict();

const reconciliationQuerySchema = z.object({
  visibility: z.enum(["all", "public", "private"]).default("all"),
  entityType: z.enum(["all", "media", "digital", "object", "deletion", "version"]).default("all"),
  checkRemote: z.union([z.boolean(), z.enum(["true", "false", "1", "0"])]).optional(),
}).strict();
const reconciliationActionSchema = z.object({
  action: z.enum(["retry_deletion"]),
  jobId: z.string().trim().min(1).max(80),
  correlationId: z.string().trim().max(128).optional(),
}).strict();

const visibilitySchema = z.enum(["public", "private", "all"]).default("all");
const runSchema = z.object({
  visibility: visibilitySchema,
  limit: z.number().int().min(1).max(1000).optional(),
  batchId: z.string().trim().min(4).max(120).optional(),
}).strict();
const rollbackSchema = z.object({ batchId: z.string().trim().min(4).max(120) }).strict();

async function adminScope(req: Request) {
  return resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
}

export async function overview(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await getStorageOverview(scope));
}

export async function testConnection(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await testStorageConnection(scope));
}

export async function saveConfig(req: Request, res: Response) {
  const scope = await adminScope(req);
  const parsed = configSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", `Configuración de almacenamiento inválida: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  const saved = await saveStorageConfiguration(scope, getActor(req).id, parsed.data);
  await recordAdminAudit({
    action: "STORAGE_CONFIG_UPDATED",
    actor: "admin",
    actorUserId: getActor(req).id,
    tenantId: scope.tenantId,
    siteId: scope.siteId,
    metadata: { provider: parsed.data.provider, privateProvider: parsed.data.privateProvider ?? null, projectId: parsed.data.projectId ?? null, hasNewCredentials: Boolean(parsed.data.credentials && Object.keys(parsed.data.credentials).length > 0) },
  }).catch(() => undefined);
  res.json(saved);
}

export async function migrationPlan(req: Request, res: Response) {
  const scope = await adminScope(req);
  const visibility = visibilitySchema.parse(typeof req.query.visibility === "string" ? req.query.visibility : "all");
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await dryRunStorageMigration(scope, { visibility }));
}

export async function migrationRun(req: Request, res: Response) {
  const scope = await adminScope(req);
  const parsed = runSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", `Solicitud de migración inválida: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  res.json(await runStorageMigration(scope, getActor(req).id, parsed.data));
}

export async function migrationRollback(req: Request, res: Response) {
  const scope = await adminScope(req);
  const parsed = rollbackSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", `Batch de migración inválido: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  res.json(await rollbackStorageMigration(scope, getActor(req).id, parsed.data.batchId));
}

export async function uploadLimits(req: Request, res: Response) {
  const scope = await adminScope(req);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await getEffectiveUploadLimits(scope));
}

export async function reconciliation(req: Request, res: Response) {
  const scope = await adminScope(req);
  const parsed = reconciliationQuerySchema.safeParse(req.query);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", `Filtros de reconciliación inválidos: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  const checkRemoteRaw = parsed.data.checkRemote;
  const checkRemote = checkRemoteRaw === undefined ? true : checkRemoteRaw === true || checkRemoteRaw === "true" || checkRemoteRaw === "1";
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await runStorageReconciliation(scope, {
    visibility: parsed.data.visibility,
    entityType: parsed.data.entityType,
    checkRemote,
  }));
}

export async function reconciliationAction(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await adminScope(req);
  const parsed = reconciliationActionSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", `Acción de reconciliación inválida: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  if (parsed.data.action === "retry_deletion") {
    const job = await retryDeletionJob(scope, parsed.data.jobId, actor.id);
    res.json({ ok: true, job: { id: job.id, state: job.state, attempts: job.attempts, entityType: job.entityType, entityId: job.entityId, objectKey: job.objectKey, lastError: job.lastError, lastErrorCode: job.lastErrorCode } });
    return;
  }
  throw new AppError(400, "INVALID_RECONCILIATION_ACTION", "Acción de reconciliación no soportada");
}
