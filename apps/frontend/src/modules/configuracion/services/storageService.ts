import { api } from "@/config/api";

export interface StorageHealthDto { ok: boolean; provider: string; detail?: string }
export interface StorageStatsDto {
  projectId: string | null;
  fileCount: number;
  readyFileCount: number;
  optimizedFileCount: number;
  storedBytes: number;
  originalBytes: number;
  primaryBytes: number;
  variantBytes: number;
  netSavingsBytes: number;
  quotaBytes: number | null;
  remainingBytes: number | null;
  byCategory: Array<{ category: string; fileCount: number; storedBytes: number }>;
}
export interface StorageOverviewDto {
  siteId: string;
  provider: "local" | "s3" | "unyx";
  privateProvider: "local" | "s3" | "unyx";
  source: "site" | "global";
  projectId: string | null;
  projectName: string | null;
  credentialsConfigured: boolean;
  credentialsSource: "site-encrypted" | "env" | "none";
  lastCheckedAt: string | null;
  lastCheckStatus: string | null;
  lastCheckMessage: string | null;
  health: { public: StorageHealthDto; private: StorageHealthDto };
  stats: StorageStatsDto | null;
  providers: { public: Record<string, unknown>; private: Record<string, unknown> };
  inventory: {
    mediaAssets: { count: number; bytes: number };
    digitalAssets: { count: number; bytes: number };
    storageObjects: { count: number; bytes: number; byProvider: Array<{ provider: string; visibility: string; count: number; bytes: number }>; errors: number };
    migrationBatches: Array<{ batchId: string; count: number; createdAt: string }>;
  };
  capabilities: {
    unyxPublicEnabled: boolean;
    unyxPrivateEnabled: boolean;
    unyxPrivateTypes: string[];
    unyxOriginalPreservedForPublicImages: boolean;
    unyxContractReference: string;
  };
}
export interface StorageTestConnectionDto {
  ok: boolean;
  checkedAt: string;
  provider: string;
  privateProvider: string;
  projectId: string | null;
  stats: StorageStatsDto | null;
  public: StorageHealthDto;
  private: StorageHealthDto;
  error: string | null;
}
export interface StorageConfigInput {
  provider: "local" | "s3" | "unyx";
  privateProvider?: "local" | "s3" | "unyx" | null;
  projectId?: string | null;
  projectName?: string | null;
  credentials?: {
    apiKey?: string;
    endpoint?: string;
    region?: string;
    bucket?: string;
    accessKey?: string;
    secretKey?: string;
    forcePathStyle?: boolean;
    prefix?: string;
  } | null;
}
export interface MigrationPlanItem {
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
}
export interface MigrationPlanDto {
  generatedAt: string;
  visibility: "public" | "private" | "all";
  targets: { public: string; private: string };
  sourceProvider: string;
  dryRun: true;
  summary: { total: number; pending: number; pendingBytes: number; alreadyMigrated: number; notApplicable: number; errors: number; duplicates: number };
  duplicates: Array<{ checksum: string; keys: string[] }>;
  items: MigrationPlanItem[];
  errors: Array<{ visibility: string; entityId: string; key: string; error: string | null }>;
  notes: string[];
}
export interface MigrationRunDto {
  dryRun: false;
  batchId: string;
  startedAt: string;
  finishedAt: string;
  targets: { public: string; private: string };
  sourceProvider: string;
  localOriginalsIntact: boolean;
  summary: { total: number; attempted: number; migrated: number; migratedBytes: number; alreadyMigrated: number; notApplicable: number; skippedDueToLimit: number; duplicates: number; errors: number };
  duplicates: Array<{ checksum: string; keys: string[] }>;
  errors: Array<{ key: string; visibility: string; entityType: string; entityId: string; error: string }>;
}
export interface MigrationRollbackDto {
  batchId: string;
  rolledBack: number;
  remoteObjectsDeleted: number;
  localOriginalsIntact: boolean;
  note: string;
}

const scopeParams = (scope: { tenantId: string; siteId: string }) => ({ siteId: scope.siteId, tenantId: scope.tenantId });

export async function getStorageOverview(scope: { tenantId: string; siteId: string }) {
  const { data } = await api.get("/v1/admin/storage/overview", { params: scopeParams(scope) });
  return data as StorageOverviewDto;
}
export async function testStorageConnection(scope: { tenantId: string; siteId: string }) {
  const { data } = await api.post("/v1/admin/storage/test-connection", {}, { params: scopeParams(scope) });
  return data as StorageTestConnectionDto;
}
export async function saveStorageConfig(scope: { tenantId: string; siteId: string }, input: StorageConfigInput) {
  const { data } = await api.put("/v1/admin/storage/config", input, { params: scopeParams(scope) });
  return data as StorageOverviewDto;
}
export async function getMigrationPlan(scope: { tenantId: string; siteId: string }, visibility: "public" | "private" | "all") {
  const { data } = await api.get("/v1/admin/storage/migration/plan", { params: { ...scopeParams(scope), visibility } });
  return data as MigrationPlanDto;
}
export async function runMigration(scope: { tenantId: string; siteId: string }, input: { visibility: "public" | "private" | "all"; limit?: number; batchId?: string }) {
  const { data } = await api.post("/v1/admin/storage/migration/run", input, { params: scopeParams(scope) });
  return data as MigrationRunDto;
}
export async function rollbackMigration(scope: { tenantId: string; siteId: string }, batchId: string) {
  const { data } = await api.post("/v1/admin/storage/migration/rollback", { batchId }, { params: scopeParams(scope) });
  return data as MigrationRollbackDto;
}
