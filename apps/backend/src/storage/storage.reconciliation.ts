import { prisma } from "../config/prisma.js";
import { AppError } from "../middleware/errorHandler.js";
import type { SiteScope } from "../modules/cms/scope.js";
import { LocalStorageProvider } from "./storage.provider.js";
import { inspectStoredObject } from "./storage.service.js";

export type ReconciliationSeverity = "info" | "warning" | "error";
export type ReconciliationCategory =
  | "LOCAL_REFERENCE_MISSING"
  | "LOCAL_LEGACY_OBJECT"
  | "REMOTE_OBJECT_MISSING"
  | "REMOTE_CHECK_ERROR"
  | "ORPHAN_OBJECT_CANDIDATE"
  | "PENDING_DELETION"
  | "FAILED_DELETION"
  | "REMOTE_DELETED_LOCAL_PENDING"
  | "INCOMPLETE_UPLOAD"
  | "CHECKSUM_MISMATCH"
  | "VERSION_INCONSISTENT";

export interface ReconciliationFinding {
  id: string;
  category: ReconciliationCategory;
  severity: ReconciliationSeverity;
  entityType: "media" | "digital" | "object" | "deletion" | "version";
  entityId: string | null;
  objectKey: string | null;
  visibility: "public" | "private" | "unknown";
  provider: string | null;
  jobId: string | null;
  detail: string;
  recommendation: string;
  retryable: boolean;
}

export interface ReconciliationFilter {
  visibility?: "all" | "public" | "private";
  entityType?: "all" | "media" | "digital" | "object" | "deletion" | "version";
  checkRemote?: boolean;
}

export interface ReconciliationJobRow {
  id: string;
  entityType: string;
  entityId: string;
  visibility: string;
  provider: string;
  objectKey: string;
  state: string;
  attempts: number;
  lastError: string | null;
  lastErrorCode: string | null;
  correlationId: string | null;
  createdAt: string;
  updatedAt: string;
  remoteDeletedAt: string | null;
  completedAt: string | null;
}

export interface ReconciliationReport {
  generatedAt: string;
  dryRun: true;
  filters: Required<ReconciliationFilter>;
  summary: { total: number; errors: number; warnings: number; info: number; byCategory: Record<string, number> };
  findings: ReconciliationFinding[];
  deletionJobs: ReconciliationJobRow[];
  history: Array<{ id: string; action: string; actorUserId: string | null; createdAt: string; metadata: unknown }>;
  limitations: string[];
}

const HISTORY_ACTIONS = [
  "STORAGE_DELETE_REQUESTED",
  "STORAGE_DELETE_COMPLETED",
  "STORAGE_DELETE_FAILED",
  "STORAGE_RECONCILIATION_RETRY_DELETION",
];

function localKeyExists(visibility: "public" | "private", key: string): Promise<boolean> {
  return new LocalStorageProvider().inspectRemote(visibility, key)
    .then((result) => result.exists)
    .catch(() => false);
}

function jobToRow(job: {
  id: string; entityType: string; entityId: string; visibility: string; provider: string; objectKey: string;
  state: string; attempts: number; lastError: string | null; lastErrorCode: string | null; correlationId: string | null;
  createdAt: Date; updatedAt: Date; remoteDeletedAt: Date | null; completedAt: Date | null;
}): ReconciliationJobRow {
  return {
    id: job.id,
    entityType: job.entityType,
    entityId: job.entityId,
    visibility: job.visibility,
    provider: job.provider,
    objectKey: job.objectKey,
    state: job.state,
    attempts: job.attempts,
    lastError: job.lastError,
    lastErrorCode: job.lastErrorCode,
    correlationId: job.correlationId,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    remoteDeletedAt: job.remoteDeletedAt?.toISOString() ?? null,
    completedAt: job.completedAt?.toISOString() ?? null,
  };
}

export async function runStorageReconciliation(scope: SiteScope, filter: ReconciliationFilter = {}): Promise<ReconciliationReport> {
  const filters: Required<ReconciliationFilter> = {
    visibility: filter.visibility ?? "all",
    entityType: filter.entityType ?? "all",
    checkRemote: filter.checkRemote ?? true,
  };
  const limitations: string[] = [
    "Diagnóstico de solo lectura (dry-run): no elimina archivos ni modifica referencias.",
    "UNYX Storage no expone un endpoint de listado completo/paginado en el contrato actual; no se enumeran objetos remotos que no tengan registro StorageObject local. Detectar ese caso requiere una API de listado en UNYX Storage.",
  ];

  const [mediaAssets, digitalAssets, storageObjects, jobs, audits] = await Promise.all([
    prisma.mediaAsset.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { createdAt: "desc" } }),
    prisma.digitalAsset.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: [{ productId: "asc" }, { version: "desc" }] }),
    prisma.storageObject.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { createdAt: "desc" } }),
    prisma.storageDeletionJob.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.adminAuditLog.findMany({
      where: { tenantId: scope.tenantId, siteId: scope.siteId, action: { in: HISTORY_ACTIONS } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const findings: ReconciliationFinding[] = [];
  const push = (finding: Omit<ReconciliationFinding, "id">) => {
    findings.push({ id: `${finding.category}:${finding.entityType}:${finding.entityId ?? finding.objectKey ?? findings.length}`, ...finding });
  };

  const objectMap = new Map(storageObjects.map((object) => [`${object.visibility}:${object.key}`, object]));
  const mediaKeySet = new Set<string>();
  const digitalKeySet = new Set<string>();
  const keysWithJobs = new Set(jobs.map((job) => `${job.visibility}:${job.objectKey}`));

  for (const asset of mediaAssets) {
    const key = `${asset.tenantId}/${asset.siteId}/${asset.fileName}`;
    mediaKeySet.add(key);
    const object = objectMap.get(`public:${key}`);
    if (!object) {
      const existsLocally = await localKeyExists("public", key);
      if (existsLocally) {
        push({
          category: "LOCAL_LEGACY_OBJECT", severity: "info", entityType: "media", entityId: asset.id, objectKey: key,
          visibility: "public", provider: "local", jobId: null,
          detail: `${asset.originalName} existe solo en almacenamiento local sin registro StorageObject (compatibilidad legacy).`,
          recommendation: "Sin acción obligatoria; puede migrarse a UNYX Storage cuando se autorice.",
          retryable: false,
        });
      } else {
        push({
          category: "LOCAL_REFERENCE_MISSING", severity: "error", entityType: "media", entityId: asset.id, objectKey: key,
          visibility: "public", provider: null, jobId: null,
          detail: `${asset.originalName} tiene referencia en Multimedia pero no existe objeto en Storage ni archivo local.`,
          recommendation: "Revisar respaldo o reemplazar el archivo en Multimedia; no eliminar la referencia sin confirmar el contenido.",
          retryable: false,
        });
      }
    } else {
      if (object.status !== "ACTIVE") {
        push({
          category: "INCOMPLETE_UPLOAD", severity: "warning", entityType: "media", entityId: asset.id, objectKey: key,
          visibility: "public", provider: object.provider, jobId: null,
          detail: `El objeto de ${asset.originalName} está en estado ${object.status}.`,
          recommendation: "Verificar la carga y reintentar la migración o reemplazo del archivo.",
          retryable: false,
        });
      }
      if (object.checksum !== asset.checksum) {
        push({
          category: "CHECKSUM_MISMATCH", severity: "warning", entityType: "media", entityId: asset.id, objectKey: key,
          visibility: "public", provider: object.provider, jobId: null,
          detail: `El checksum de StorageObject no coincide con el checksum registrado en Multimedia para ${asset.originalName}.`,
          recommendation: "Revisar integridad del archivo antes de publicar cambios.",
          retryable: false,
        });
      }
    }
  }

  for (const asset of digitalAssets) {
    const key = `${asset.tenantId}/${asset.siteId}/${asset.productId}/${asset.fileName}`;
    digitalKeySet.add(key);
    const object = objectMap.get(`private:${key}`);
    if (!object) {
      const existsLocally = await localKeyExists("private", key);
      if (existsLocally) {
        push({
          category: "LOCAL_LEGACY_OBJECT", severity: "info", entityType: "digital", entityId: asset.id, objectKey: key,
          visibility: "private", provider: "local", jobId: null,
          detail: `${asset.originalName} (v${asset.version}) existe solo en almacenamiento privado local sin StorageObject.`,
          recommendation: "Sin acción obligatoria; puede migrarse cuando se autorice UNYX Storage para PDF privados.",
          retryable: false,
        });
      } else {
        push({
          category: "LOCAL_REFERENCE_MISSING", severity: "error", entityType: "digital", entityId: asset.id, objectKey: key,
          visibility: "private", provider: null, jobId: null,
          detail: `${asset.originalName} (v${asset.version}) tiene referencia en Producto digital pero no existe archivo en almacenamiento.`,
          recommendation: "Revisar respaldo o cargar una nueva versión; los permisos de descarga emitidos pueden verse afectados.",
          retryable: false,
        });
      }
    } else {
      if (object.status !== "ACTIVE") {
        push({
          category: "INCOMPLETE_UPLOAD", severity: "warning", entityType: "digital", entityId: asset.id, objectKey: key,
          visibility: "private", provider: object.provider, jobId: null,
          detail: `El objeto de ${asset.originalName} (v${asset.version}) está en estado ${object.status}.`,
          recommendation: "Verificar la carga; no eliminar versiones con permisos emitidos.",
          retryable: false,
        });
      }
      if (object.checksum !== asset.checksum) {
        push({
          category: "CHECKSUM_MISMATCH", severity: "warning", entityType: "digital", entityId: asset.id, objectKey: key,
          visibility: "private", provider: object.provider, jobId: null,
          detail: `El checksum de StorageObject no coincide con el archivo digital ${asset.originalName} (v${asset.version}).`,
          recommendation: "Verificar integridad; una descarga del comprador fallará si el checksum no coincide.",
          retryable: false,
        });
      }
    }
  }

  const digitalByProduct = new Map<string, typeof digitalAssets>();
  for (const asset of digitalAssets) {
    const list = digitalByProduct.get(asset.productId) ?? [];
    list.push(asset);
    digitalByProduct.set(asset.productId, list);
  }
  for (const [productId, assets] of digitalByProduct) {
    const active = assets.filter((asset) => asset.active);
    if (assets.length > 0 && active.length !== 1) {
      push({
        category: "VERSION_INCONSISTENT", severity: "warning", entityType: "version", entityId: productId, objectKey: null,
        visibility: "private", provider: null, jobId: null,
        detail: `El producto ${productId} tiene ${active.length} versión(es) activa(s) de ${assets.length} versión(es) totales.`,
        recommendation: "Debe existir exactamente una versión activa por producto; cargar una nueva versión corrige el estado.",
        retryable: false,
      });
    }
  }

  for (const object of storageObjects) {
    const isReferenced = object.visibility === "public"
      ? mediaKeySet.has(object.key)
      : object.visibility === "private" && digitalKeySet.has(object.key);
    if (!isReferenced && !keysWithJobs.has(`${object.visibility}:${object.key}`)) {
      push({
        category: "ORPHAN_OBJECT_CANDIDATE", severity: "warning", entityType: "object", entityId: object.id, objectKey: object.key,
        visibility: object.visibility === "private" ? "private" : "public", provider: object.provider, jobId: null,
        detail: `StorageObject ${object.key} (${object.provider}) no tiene referencia en Multimedia ni en Productos digitales.`,
        recommendation: "Revisar manualmente. La reconciliación nunca elimina huérfanos automáticamente.",
        retryable: false,
      });
    }
    if (object.status !== "ACTIVE") {
      push({
        category: "INCOMPLETE_UPLOAD", severity: "warning", entityType: "object", entityId: object.id, objectKey: object.key,
        visibility: object.visibility === "private" ? "private" : "public", provider: object.provider, jobId: null,
        detail: `StorageObject ${object.key} está en estado ${object.status}.`,
        recommendation: "Verificar si la carga se completó o requiere reconciliación.",
        retryable: false,
      });
    }
  }

  for (const job of jobs) {
    if (job.state === "COMPLETED") continue;
    const visibility = job.visibility === "private" ? "private" as const : "public" as const;
    if (job.state === "PENDING") {
      push({
        category: "PENDING_DELETION", severity: "warning", entityType: "deletion", entityId: job.entityId, objectKey: job.objectKey,
        visibility, provider: job.provider, jobId: job.id,
        detail: `Eliminación pendiente de ${job.entityType} (${job.entityId}) para ${job.objectKey}.`,
        recommendation: "Reintentar la eliminación para completar la operación y liberar el objeto.",
        retryable: true,
      });
    } else if (job.state === "REMOTE_DELETED") {
      push({
        category: "REMOTE_DELETED_LOCAL_PENDING", severity: "warning", entityType: "deletion", entityId: job.entityId, objectKey: job.objectKey,
        visibility, provider: job.provider, jobId: job.id,
        detail: `El objeto remoto fue eliminado pero la limpieza local quedó pendiente${job.lastError ? `: ${job.lastError}` : "."}`,
        recommendation: "Reintentar para finalizar la limpieza local (el objeto remoto ya no existe).",
        retryable: true,
      });
    } else if (job.state === "FAILED") {
      push({
        category: "FAILED_DELETION", severity: "error", entityType: "deletion", entityId: job.entityId, objectKey: job.objectKey,
        visibility, provider: job.provider, jobId: job.id,
        detail: `Eliminación rechazada por Storage: ${job.lastErrorCode ?? "ERROR"}${job.lastError ? ` · ${job.lastError}` : ""}. La referencia local se conserva.`,
        recommendation: "Corregir permisos/credenciales o el estado del proveedor y reintentar la eliminación; no eliminar la referencia local manualmente.",
        retryable: true,
      });
    } else {
      push({
        category: "PENDING_DELETION", severity: "warning", entityType: "deletion", entityId: job.entityId, objectKey: job.objectKey,
        visibility, provider: job.provider, jobId: job.id,
        detail: `Operación de eliminación en estado ${job.state}.`,
        recommendation: "Revisar el historial y reintentar cuando corresponda.",
        retryable: true,
      });
    }
  }

  if (filters.checkRemote) {
    const maxRemoteChecks = 250;
    if (storageObjects.length > maxRemoteChecks) {
      limitations.push(`Se inspeccionaron como máximo ${maxRemoteChecks} objetos remotos por diagnóstico; existen ${storageObjects.length} objetos locales registrados.`);
    }
    for (const object of storageObjects.slice(0, maxRemoteChecks)) {
      const visibility = object.visibility === "private" ? "private" as const : "public" as const;
      if (filters.visibility !== "all" && filters.visibility !== visibility) continue;
      const inspected = await inspectStoredObject(scope, visibility, object.key, object.remoteId);
      if (inspected.error) {
        push({
          category: "REMOTE_CHECK_ERROR", severity: "warning", entityType: "object", entityId: object.id, objectKey: object.key,
          visibility, provider: inspected.provider, jobId: null,
          detail: `No fue posible verificar el objeto remoto: ${inspected.error}`,
          recommendation: "Revisar conectividad/credenciales del proveedor y volver a ejecutar el diagnóstico.",
          retryable: false,
        });
      } else if (!inspected.exists) {
        push({
          category: "REMOTE_OBJECT_MISSING", severity: "error", entityType: "object", entityId: object.id, objectKey: object.key,
          visibility, provider: inspected.provider, jobId: null,
          detail: `StorageObject ${object.key} existe en Commerce pero no en el almacenamiento (${inspected.provider}).`,
          recommendation: "Revisar respaldo o restaurar el objeto; no eliminar automáticamente la referencia.",
          retryable: false,
        });
      }
    }
  }

  const visibilityFiltered = findings.filter((finding) => filters.visibility === "all" || finding.visibility === filters.visibility);
  const entityFiltered = filters.entityType === "all" ? visibilityFiltered : visibilityFiltered.filter((finding) => finding.entityType === filters.entityType);
  const severityOrder: Record<ReconciliationSeverity, number> = { error: 0, warning: 1, info: 2 };
  const ordered = [...entityFiltered].sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || a.category.localeCompare(b.category));
  const byCategory: Record<string, number> = {};
  for (const finding of ordered) byCategory[finding.category] = (byCategory[finding.category] ?? 0) + 1;

  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    filters,
    summary: {
      total: ordered.length,
      errors: ordered.filter((finding) => finding.severity === "error").length,
      warnings: ordered.filter((finding) => finding.severity === "warning").length,
      info: ordered.filter((finding) => finding.severity === "info").length,
      byCategory,
    },
    findings: ordered,
    deletionJobs: jobs.map(jobToRow),
    history: audits.map((audit) => ({
      id: audit.id,
      action: audit.action,
      actorUserId: audit.actorUserId,
      createdAt: audit.createdAt.toISOString(),
      metadata: audit.metadata,
    })),
    limitations,
  };
}

export function assertReconciliationJobInScope(job: { tenantId: string; siteId: string } | null, scope: SiteScope): void {
  if (!job || job.tenantId !== scope.tenantId || job.siteId !== scope.siteId) {
    throw new AppError(404, "DELETION_JOB_NOT_FOUND", "Operación de eliminación no encontrada");
  }
}
