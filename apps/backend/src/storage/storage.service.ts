import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Prisma, type StorageConfiguration } from "@prisma/client";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import { decryptSecretJson, encryptSecretJson } from "../modules/payments/payments.crypto.js";
import type { SiteScope } from "../modules/cms/scope.js";
import {
  LocalStorageProvider,
  S3CompatibleStorageProvider,
  UnyxStorageProvider,
  normalizeStorageKey,
  type StorageGetOptions,
  type StorageHealth,
  type StorageProvider,
  type StoragePutOptions,
  type StoragePutResult,
  type StorageStats,
  type StorageVisibility,
} from "./storage.provider.js";

export type StorageProviderName = "local" | "s3" | "unyx";
const PROVIDERS: StorageProviderName[] = ["local", "s3", "unyx"];

export interface StorageScopeIds {
  tenantId: string;
  siteId: string;
}

function assertProviderName(value: string): StorageProviderName {
  if (!PROVIDERS.includes(value as StorageProviderName)) throw new AppError(400, "INVALID_STORAGE_PROVIDER", "Proveedor de almacenamiento inválido");
  return value as StorageProviderName;
}

export async function getStorageConfiguration(scope: StorageScopeIds): Promise<StorageConfiguration | null> {
  return prisma.storageConfiguration.findUnique({ where: { siteId: scope.siteId } }).then((config) => (config && config.tenantId === scope.tenantId ? config : null));
}

export function effectiveProviderNames(config: StorageConfiguration | null): { public: StorageProviderName; private: StorageProviderName } {
  if (!config) {
    const publicName = assertProviderName(env.STORAGE_PROVIDER);
    return { public: publicName, private: publicName === "unyx" ? "local" : publicName };
  }
  const publicName = assertProviderName(config.provider);
  const privateName = config.privateProvider ? assertProviderName(config.privateProvider) : publicName === "unyx" ? "local" : publicName;
  return { public: publicName, private: privateName };
}

function credentialsFor(config: StorageConfiguration | null): Record<string, unknown> {
  if (!config?.credentialsCiphertext) return {};
  try { return decryptSecretJson(config.credentialsCiphertext); } catch { throw new AppError(500, "STORAGE_CREDENTIALS_CORRUPT", "No fue posible descifrar las credenciales de almacenamiento"); }
}

function createProvider(name: StorageProviderName, config: StorageConfiguration | null): StorageProvider {
  const credentials = credentialsFor(config);
  if (name === "local") return new LocalStorageProvider();
  if (name === "s3") {
    const pick = (key: string, fallback: string) => (typeof credentials[key] === "string" && credentials[key] ? credentials[key] as string : fallback);
    return new S3CompatibleStorageProvider({
      endpoint: pick("endpoint", env.STORAGE_S3_ENDPOINT),
      region: pick("region", env.STORAGE_S3_REGION),
      bucket: pick("bucket", env.STORAGE_S3_BUCKET),
      accessKey: pick("accessKey", env.STORAGE_S3_ACCESS_KEY),
      secretKey: pick("secretKey", env.STORAGE_S3_SECRET_KEY),
      forcePathStyle: typeof credentials.forcePathStyle === "boolean" ? credentials.forcePathStyle : env.STORAGE_S3_FORCE_PATH_STYLE,
      prefix: pick("prefix", env.STORAGE_S3_PREFIX),
    });
  }
  const apiKey = typeof credentials.apiKey === "string" && credentials.apiKey ? credentials.apiKey : env.UNYX_STORAGE_API_KEY;
  return new UnyxStorageProvider({
    baseUrl: env.UNYX_STORAGE_API_URL,
    apiKey,
    projectId: config?.projectId ?? null,
    timeoutMs: env.UNYX_STORAGE_TIMEOUT_MS,
  });
}

export async function resolveProviderFor(scope: StorageScopeIds, visibility: StorageVisibility, providerOverride?: StorageProviderName): Promise<{ provider: StorageProvider; providerName: StorageProviderName; config: StorageConfiguration | null }> {
  const config = await getStorageConfiguration(scope);
  const names = effectiveProviderNames(config);
  const providerName = providerOverride ?? (visibility === "public" ? names.public : names.private);
  return { provider: createProvider(providerName, config), providerName, config };
}

function localProvider() {
  return new LocalStorageProvider();
}

export async function putObject(
  scope: StorageScopeIds,
  visibility: StorageVisibility,
  key: string,
  data: Buffer,
  options?: StoragePutOptions
): Promise<{ objectId: string; provider: StorageProviderName; remoteId: string | null; checksum: string; sizeBytes: number; mimeType: string; metadata: Record<string, unknown> }> {
  const normalizedKey = normalizeStorageKey(key);
  const { provider, providerName, config } = await resolveProviderFor(scope, visibility);
  const mimeType = options?.contentType ?? "application/octet-stream";
  if (providerName === "unyx" && visibility === "private" && mimeType !== "application/pdf") {
    throw new AppError(415, "UNYX_STORAGE_PRIVATE_UNSUPPORTED_TYPE", "El proveedor UNYX Storage solo admite PDF para archivos privados; usa almacenamiento local para este tipo de archivo");
  }
  if (providerName === "unyx" && !env.UNYX_STORAGE_API_URL) {
    throw new AppError(503, "UNYX_STORAGE_NOT_CONFIGURED", "UNYX_STORAGE_API_URL no está configurado en el backend");
  }
  let result: StoragePutResult;
  try {
    result = await provider.put(visibility, normalizedKey, data, options);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, "STORAGE_WRITE_FAILED", "No fue posible guardar el archivo en el almacenamiento configurado");
  }
  try {
    const record = await prisma.storageObject.upsert({
      where: { tenantId_siteId_visibility_key: { tenantId: scope.tenantId, siteId: scope.siteId, visibility, key: normalizedKey } },
      update: {
        provider: providerName,
        remoteId: result.remoteId ?? null,
        originalName: options?.originalName?.slice(0, 255) ?? path.basename(normalizedKey),
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
        checksum: result.checksum,
        status: "ACTIVE",
        metadata: (result.metadata ?? {}) as Prisma.InputJsonValue,
      },
      create: {
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        provider: providerName,
        visibility,
        key: normalizedKey,
        remoteId: result.remoteId ?? null,
        originalName: options?.originalName?.slice(0, 255) ?? path.basename(normalizedKey),
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
        checksum: result.checksum,
        sourceProvider: providerName,
        status: "ACTIVE",
        metadata: (result.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });
    return { objectId: record.id, provider: providerName, remoteId: record.remoteId, checksum: record.checksum, sizeBytes: record.sizeBytes, mimeType: record.mimeType, metadata: result.metadata ?? {} };
  } catch (error) {
    // Compensación: evita objeto huérfano si falla el registro local.
    await provider.delete(visibility, normalizedKey, { remoteId: result.remoteId }).catch(() => undefined);
    void config;
    throw error;
  }
}

export interface StoredObjectFetch {
  buffer: Buffer;
  object: {
    id: string;
    provider: string;
    remoteId: string | null;
    key: string;
    mimeType: string;
    sizeBytes: number;
    checksum: string;
    metadata: unknown;
  } | null;
  providerName: StorageProviderName | "local";
  representation: string;
}

export async function fetchObjectWithRecord(scope: StorageScopeIds, visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<StoredObjectFetch> {
  const normalizedKey = normalizeStorageKey(key);
  const object = await prisma.storageObject.findUnique({ where: { tenantId_siteId_visibility_key: { tenantId: scope.tenantId, siteId: scope.siteId, visibility, key: normalizedKey } } });
  const requestedRepresentation = options?.representation ?? (visibility === "private" ? "original" : "primary");
  if (object && object.status === "ACTIVE") {
    const config = await getStorageConfiguration(scope);
    const providerName = assertProviderName(object.provider);
    const provider = createProvider(providerName, config);
    if (providerName === "unyx" && !object.remoteId) throw new AppError(409, "UNYX_STORAGE_REMOTE_ID_REQUIRED", "El objeto no tiene identificador remoto de UNYX Storage");
    const buffer = await provider.get(visibility, normalizedKey, {
      remoteId: object.remoteId,
      representation: requestedRepresentation,
      expectedSha256: visibility === "private" ? object.checksum : undefined,
    });
    if (visibility === "private" && object.provider !== "unyx") {
      const actual = createHash("sha256").update(buffer).digest("hex");
      if (actual !== object.checksum) throw new AppError(409, "ASSET_CORRUPTED", "La integridad del archivo no coincide con su checksum");
    }
    return { buffer, object, providerName, representation: requestedRepresentation };
  }
  // Compatibilidad con archivos existentes aún no migrados en almacenamiento local.
  try {
    const buffer = await localProvider().get(visibility, normalizedKey);
    return { buffer, object: null, providerName: "local", representation: "original" };
  } catch (error) {
    if (!(error instanceof AppError) || error.status !== 404) throw error;
  }
  const { provider, providerName } = await resolveProviderFor(scope, visibility);
  try {
    const buffer = await provider.get(visibility, normalizedKey, options);
    return { buffer, object: null, providerName, representation: requestedRepresentation };
  } catch (error) {
    if (providerName === "unyx" && error instanceof AppError && error.code === "UNYX_STORAGE_REMOTE_ID_REQUIRED") {
      throw new AppError(409, "STORAGE_OBJECT_NOT_MIGRATED", "El archivo existe localmente pero aún no ha sido migrado a UNYX Storage; usa el archivo local o ejecuta la migración");
    }
    throw error;
  }
}

export async function getObject(scope: StorageScopeIds, visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<Buffer> {
  const fetched = await fetchObjectWithRecord(scope, visibility, key, options);
  return fetched.buffer;
}

export interface StoredObjectStream {
  stream: Readable;
  providerName: StorageProviderName | "local";
  representation: string;
  expectedSha256: string | null;
}

async function streamFromProvider(provider: StorageProvider, visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<Readable> {
  if (provider.getStream) return provider.getStream(visibility, key, options);
  const buffer = await provider.get(visibility, key, options);
  return Readable.from(buffer);
}

export async function openObjectStream(scope: StorageScopeIds, visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<StoredObjectStream> {
  const normalizedKey = normalizeStorageKey(key);
  const object = await prisma.storageObject.findUnique({ where: { tenantId_siteId_visibility_key: { tenantId: scope.tenantId, siteId: scope.siteId, visibility, key: normalizedKey } } });
  const requestedRepresentation = options?.representation ?? (visibility === "private" ? "original" : "primary");
  if (object && object.status === "ACTIVE") {
    const config = await getStorageConfiguration(scope);
    const providerName = assertProviderName(object.provider);
    const provider = createProvider(providerName, config);
    if (providerName === "unyx" && !object.remoteId) throw new AppError(409, "UNYX_STORAGE_REMOTE_ID_REQUIRED", "El objeto no tiene identificador remoto de UNYX Storage");
    const stream = await streamFromProvider(provider, visibility, normalizedKey, {
      remoteId: object.remoteId,
      representation: requestedRepresentation,
    });
    return { stream, providerName, representation: requestedRepresentation, expectedSha256: visibility === "private" ? object.checksum : null };
  }
  try {
    const stream = await streamFromProvider(localProvider(), visibility, normalizedKey);
    return { stream, providerName: "local", representation: "original", expectedSha256: null };
  } catch (error) {
    if (!(error instanceof AppError) || error.status !== 404) throw error;
  }
  const { provider, providerName } = await resolveProviderFor(scope, visibility);
  try {
    const stream = await streamFromProvider(provider, visibility, normalizedKey, options);
    return { stream, providerName, representation: requestedRepresentation, expectedSha256: null };
  } catch (error) {
    if (providerName === "unyx" && error instanceof AppError && error.code === "UNYX_STORAGE_REMOTE_ID_REQUIRED") {
      throw new AppError(409, "STORAGE_OBJECT_NOT_MIGRATED", "El archivo existe localmente pero aún no ha sido migrado a UNYX Storage");
    }
    throw error;
  }
}

export interface StreamedTempFile {
  filePath: string;
  sizeBytes: number;
  checksum: string;
  cleanup: () => Promise<void>;
}

/**
 * Descarga un objeto de almacenamiento a un archivo temporal privado calculando SHA-256
 * en streaming (memoria O(1)). Verifica la integridad antes de entregar el archivo.
 */
export async function streamObjectToTempFile(
  scope: StorageScopeIds,
  visibility: StorageVisibility,
  key: string,
  expectedSha256?: string | null
): Promise<StreamedTempFile> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "unyx-commerce-download-"));
  const filePath = path.join(tempDir, `${randomUUID()}.bin`);
  const cleanup = async () => {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  };
  try {
    await chmod(tempDir, 0o700).catch(() => undefined);
    const opened = await openObjectStream(scope, visibility, key);
    const hash = createHash("sha256");
    let sizeBytes = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        sizeBytes += chunk.length;
        callback(null, chunk);
      },
    });
    const output = createWriteStream(filePath, { mode: 0o600 });
    try {
      await pipeline(opened.stream, meter, output);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
      throw new AppError(502, "STORAGE_READ_FAILED", "No fue posible recuperar el archivo desde el almacenamiento");
    }
    const checksum = hash.digest("hex");
    const expected = expectedSha256 ?? opened.expectedSha256;
    if (expected && checksum !== expected) {
      throw new AppError(409, "ASSET_CORRUPTED", "La integridad del archivo no coincide con su checksum");
    }
    return { filePath, sizeBytes, checksum, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export interface SiteUploadLimits {
  mediaMaxUploadMb: number;
  digitalMaxUploadMb: number;
  digitalPdfMaxUploadMb: number;
  digitalOtherMaxUploadMb: number;
  globalMediaMaxUploadMb: number;
  globalDigitalMaxUploadMb: number;
  siteMediaMaxUploadMb: number | null;
  siteDigitalMaxUploadMb: number | null;
}

export async function getEffectiveUploadLimits(scope: StorageScopeIds): Promise<SiteUploadLimits> {
  const config = await getStorageConfiguration(scope);
  const globalMedia = env.MEDIA_MAX_UPLOAD_MB;
  const globalDigital = env.DIGITAL_MAX_UPLOAD_MB;
  const siteMedia = config?.mediaMaxUploadMb ? Math.min(config.mediaMaxUploadMb, globalMedia) : null;
  const siteDigital = config?.digitalMaxUploadMb ? Math.min(config.digitalMaxUploadMb, globalDigital) : null;
  const mediaMaxUploadMb = siteMedia ?? globalMedia;
  const digitalMaxUploadMb = siteDigital ?? globalDigital;
  return {
    mediaMaxUploadMb,
    digitalMaxUploadMb,
    digitalPdfMaxUploadMb: digitalMaxUploadMb,
    digitalOtherMaxUploadMb: Math.min(env.MAX_UPLOAD_MB, digitalMaxUploadMb),
    globalMediaMaxUploadMb: globalMedia,
    globalDigitalMaxUploadMb: globalDigital,
    siteMediaMaxUploadMb: config?.mediaMaxUploadMb ?? null,
    siteDigitalMaxUploadMb: config?.digitalMaxUploadMb ?? null,
  };
}

export async function inspectStoredObject(scope: StorageScopeIds, visibility: StorageVisibility, key: string, remoteId?: string | null): Promise<{ provider: StorageProviderName; exists: boolean; error?: string }> {
  const normalizedKey = normalizeStorageKey(key);
  const object = await prisma.storageObject.findUnique({ where: { tenantId_siteId_visibility_key: { tenantId: scope.tenantId, siteId: scope.siteId, visibility, key: normalizedKey } } });
  const config = await getStorageConfiguration(scope);
  const providerName = object ? assertProviderName(object.provider) : effectiveProviderNames(config)[visibility];
  const provider = createProvider(providerName, config);
  const effectiveRemoteId = remoteId ?? object?.remoteId ?? null;
  if (!provider.inspectRemote) return { provider: providerName, exists: true };
  try {
    const info = await provider.inspectRemote(visibility, normalizedKey, { remoteId: effectiveRemoteId });
    return { provider: providerName, exists: info.exists };
  } catch (error) {
    return { provider: providerName, exists: false, error: error instanceof AppError ? error.message : "No fue posible consultar el objeto remoto" };
  }
}

export function providerForObjectName(objectProvider: string | null | undefined): StorageProviderName {
  return assertProviderName(objectProvider ?? "local");
}

export async function deleteObject(scope: StorageScopeIds, visibility: StorageVisibility, key: string): Promise<void> {
  const normalizedKey = normalizeStorageKey(key);
  const object = await prisma.storageObject.findUnique({ where: { tenantId_siteId_visibility_key: { tenantId: scope.tenantId, siteId: scope.siteId, visibility, key: normalizedKey } } });
  if (!object) {
    await localProvider().delete(visibility, normalizedKey);
    return;
  }
  if (object.status === "ACTIVE") {
    const config = await getStorageConfiguration(scope);
    const providerName = assertProviderName(object.provider);
    const provider = createProvider(providerName, config);
    await provider.delete(visibility, normalizedKey, { remoteId: object.remoteId });
  }
  await prisma.storageObject.delete({ where: { id: object.id } });
}

export interface StorageOverview {
  siteId: string;
  provider: StorageProviderName;
  privateProvider: StorageProviderName;
  source: "site" | "global";
  projectId: string | null;
  projectName: string | null;
  credentialsConfigured: boolean;
  credentialsSource: "site-encrypted" | "env" | "none";
  lastCheckedAt: string | null;
  lastCheckStatus: string | null;
  lastCheckMessage: string | null;
  health: { public: StorageHealth; private: StorageHealth };
  stats: StorageStats | null;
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
  uploadLimits: SiteUploadLimits;
}

async function healthFor(provider: StorageProvider): Promise<StorageHealth> {
  try { return await provider.healthCheck(); } catch { return { ok: false, provider: provider.name, detail: "No fue posible verificar el proveedor" }; }
}

export async function getStorageOverview(scope: SiteScope): Promise<StorageOverview> {
  const config = await getStorageConfiguration(scope);
  const names = effectiveProviderNames(config);
  const publicProvider = createProvider(names.public, config);
  const privateProvider = names.private === names.public ? publicProvider : createProvider(names.private, config);
  const [publicHealth, privateHealth] = await Promise.all([healthFor(publicProvider), privateProvider === publicProvider ? Promise.resolve(null) : healthFor(privateProvider)]);
  const privateResolved = privateHealth ?? publicHealth;
  let stats: StorageStats | null = null;
  if (names.public === "unyx" || names.private === "unyx") {
    const unyxProvider = names.public === "unyx" ? publicProvider : privateProvider;
    try { stats = await unyxProvider.stats?.() ?? null; } catch (error) { if (error instanceof AppError && error.status === 409) publicHealth.ok = false; stats = null; }
  }
  const checkedAt = new Date();
  const overallOk = publicHealth.ok && privateResolved.ok;
  const message = overallOk ? "Conexión verificada" : [publicHealth.ok ? null : `Público: ${publicHealth.detail ?? "error"}`, privateResolved.ok ? null : `Privado: ${privateResolved.detail ?? "error"}`].filter(Boolean).join(" · ");
  if (config) {
    await prisma.storageConfiguration.update({ where: { id: config.id }, data: { lastCheckedAt: checkedAt, lastCheckStatus: overallOk ? "OK" : "ERROR", lastCheckMessage: message.slice(0, 400) } }).catch(() => undefined);
  }
  const credentials = config ? credentialsFor(config) : {};
  const [mediaAgg, digitalAgg, objectGroups, objectErrors, migrationRows] = await Promise.all([
    prisma.mediaAsset.aggregate({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true }, _sum: { sizeBytes: true } }),
    prisma.digitalAsset.aggregate({ where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true }, _sum: { sizeBytes: true } }),
    prisma.storageObject.groupBy({ by: ["provider", "visibility"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true }, _sum: { sizeBytes: true } }),
    prisma.storageObject.count({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "ERROR" } }),
    prisma.storageObject.groupBy({ by: ["migrationBatchId"], where: { tenantId: scope.tenantId, siteId: scope.siteId, migrationBatchId: { not: null } }, _count: { _all: true }, _min: { createdAt: true } }),
  ]);
  const credentialSource: StorageOverview["credentialsSource"] = config?.credentialsCiphertext && Object.keys(credentials).length > 0 ? "site-encrypted" : (names.public === "unyx" && env.UNYX_STORAGE_API_KEY) || names.public === "s3" ? "env" : "none";
  const uploadLimits = await getEffectiveUploadLimits(scope);
  return {
    siteId: scope.siteId,
    provider: names.public,
    privateProvider: names.private,
    source: config ? "site" : "global",
    projectId: config?.projectId ?? null,
    projectName: config?.projectName ?? null,
    credentialsConfigured: Object.keys(credentials).length > 0 || (names.public === "unyx" && Boolean(env.UNYX_STORAGE_API_KEY)) || (names.public === "s3" && Boolean(env.STORAGE_S3_ACCESS_KEY)),
    credentialsSource: credentialSource,
    lastCheckedAt: checkedAt.toISOString(),
    lastCheckStatus: overallOk ? "OK" : "ERROR",
    lastCheckMessage: message || null,
    health: { public: publicHealth, private: privateResolved },
    stats,
    providers: { public: publicProvider.describe(), private: privateProvider.describe() },
    inventory: {
      mediaAssets: { count: mediaAgg._count._all, bytes: mediaAgg._sum.sizeBytes ?? 0 },
      digitalAssets: { count: digitalAgg._count._all, bytes: digitalAgg._sum.sizeBytes ?? 0 },
      storageObjects: {
        count: objectGroups.reduce((sum, row) => sum + row._count._all, 0),
        bytes: objectGroups.reduce((sum, row) => sum + (row._sum.sizeBytes ?? 0), 0),
        byProvider: objectGroups.map((row) => ({ provider: row.provider, visibility: row.visibility, count: row._count._all, bytes: row._sum.sizeBytes ?? 0 })),
        errors: objectErrors,
      },
      migrationBatches: migrationRows
        .filter((row) => row.migrationBatchId)
        .map((row) => ({ batchId: row.migrationBatchId!, count: row._count._all, createdAt: (row._min.createdAt ?? new Date()).toISOString() })),
    },
    capabilities: {
      unyxPublicEnabled: names.public === "unyx",
      unyxPrivateEnabled: names.private === "unyx",
      unyxPrivateTypes: ["application/pdf"],
      unyxOriginalPreservedForPublicImages: true,
      unyxContractReference: "unyx-storage docs/API.md S08; categoría catalog (KEEP_ORIGINAL) para imágenes públicas; PDF general_document (ORIGINAL_ONLY)",
    },
    uploadLimits,
  };
}

export interface SaveStorageConfigInput {
  provider: string;
  privateProvider?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  mediaMaxUploadMb?: number | null;
  digitalMaxUploadMb?: number | null;
  credentials?: { apiKey?: string; endpoint?: string; region?: string; bucket?: string; accessKey?: string; secretKey?: string; forcePathStyle?: boolean; prefix?: string } | null;
}

export async function saveStorageConfiguration(scope: SiteScope, actorId: string, input: SaveStorageConfigInput) {
  const provider = assertProviderName(input.provider);
  const privateProvider = input.privateProvider ? assertProviderName(input.privateProvider) : null;
  const existing = await getStorageConfiguration(scope);
  const existingCredentials = existing ? credentialsFor(existing) : {};
  const projectId = input.projectId?.trim() || null;
  const projectName = input.projectName?.trim() || null;
  if (input.mediaMaxUploadMb != null && (input.mediaMaxUploadMb < 1 || input.mediaMaxUploadMb > env.MEDIA_MAX_UPLOAD_MB)) {
    throw new AppError(400, "INVALID_UPLOAD_LIMIT", `El límite de multimedia del sitio debe estar entre 1 y ${env.MEDIA_MAX_UPLOAD_MB} MB`);
  }
  if (input.digitalMaxUploadMb != null && (input.digitalMaxUploadMb < 1 || input.digitalMaxUploadMb > env.DIGITAL_MAX_UPLOAD_MB)) {
    throw new AppError(400, "INVALID_UPLOAD_LIMIT", `El límite digital PDF del sitio debe estar entre 1 y ${env.DIGITAL_MAX_UPLOAD_MB} MB`);
  }
  if ((provider === "unyx" || privateProvider === "unyx") && !/^https?:\/\//i.test(env.UNYX_STORAGE_API_URL)) {
    throw new AppError(400, "UNYX_STORAGE_URL_REQUIRED", "Configura UNYX_STORAGE_API_URL en el backend antes de usar UNYX Storage");
  }
  if ((provider === "unyx" || privateProvider === "unyx") && !projectId) {
    throw new AppError(400, "UNYX_PROJECT_REQUIRED", "Indica el proyecto de UNYX Storage asociado a este sitio");
  }
  let credentials: Record<string, unknown> = {};
  if (provider === "local" && privateProvider !== "s3" && privateProvider !== "unyx") {
    credentials = {};
  } else if (provider === "unyx" || privateProvider === "unyx") {
    const apiKey = input.credentials?.apiKey?.trim() || (typeof existingCredentials.apiKey === "string" ? existingCredentials.apiKey : "");
    if (!apiKey) throw new AppError(400, "UNYX_API_KEY_REQUIRED", "La API Key de UNYX Storage es obligatoria y se almacena cifrada");
    if (!apiKey.startsWith("unyx_")) throw new AppError(400, "INVALID_UNYX_API_KEY", "La API Key de UNYX Storage debe comenzar con unyx_");
    credentials = { ...(provider === "unyx" || privateProvider === "unyx" ? { apiKey } : {}) };
  } else if (provider === "s3" || privateProvider === "s3") {
    const merged = {
      endpoint: input.credentials?.endpoint?.trim() || (typeof existingCredentials.endpoint === "string" ? existingCredentials.endpoint : env.STORAGE_S3_ENDPOINT),
      region: input.credentials?.region?.trim() || (typeof existingCredentials.region === "string" ? existingCredentials.region : env.STORAGE_S3_REGION),
      bucket: input.credentials?.bucket?.trim() || (typeof existingCredentials.bucket === "string" ? existingCredentials.bucket : env.STORAGE_S3_BUCKET),
      accessKey: input.credentials?.accessKey?.trim() || (typeof existingCredentials.accessKey === "string" ? existingCredentials.accessKey : env.STORAGE_S3_ACCESS_KEY),
      secretKey: input.credentials?.secretKey?.trim() || (typeof existingCredentials.secretKey === "string" ? existingCredentials.secretKey : env.STORAGE_S3_SECRET_KEY),
      forcePathStyle: input.credentials?.forcePathStyle ?? (typeof existingCredentials.forcePathStyle === "boolean" ? existingCredentials.forcePathStyle : env.STORAGE_S3_FORCE_PATH_STYLE),
      prefix: input.credentials?.prefix?.trim() || (typeof existingCredentials.prefix === "string" ? existingCredentials.prefix : env.STORAGE_S3_PREFIX),
    };
    if (!merged.endpoint || !merged.bucket || !merged.accessKey || !merged.secretKey) {
      throw new AppError(400, "S3_CREDENTIALS_REQUIRED", "Endpoint, bucket, access key y secret key de S3 son obligatorios para configurar el sitio");
    }
    credentials = merged;
  }
  const encrypted = Object.keys(credentials).length > 0 ? encryptSecretJson(credentials) : null;
  const saved = await prisma.storageConfiguration.upsert({
    where: { siteId: scope.siteId },
    update: {
      tenantId: scope.tenantId,
      provider,
      privateProvider,
      projectId,
      projectName,
      mediaMaxUploadMb: input.mediaMaxUploadMb === undefined ? (existing?.mediaMaxUploadMb ?? null) : input.mediaMaxUploadMb,
      digitalMaxUploadMb: input.digitalMaxUploadMb === undefined ? (existing?.digitalMaxUploadMb ?? null) : input.digitalMaxUploadMb,
      credentialsCiphertext: encrypted,
      lastCheckedAt: null,
      lastCheckStatus: null,
      lastCheckMessage: null,
      updatedById: actorId,
    },
    create: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      provider,
      privateProvider,
      projectId,
      projectName,
      mediaMaxUploadMb: input.mediaMaxUploadMb ?? null,
      digitalMaxUploadMb: input.digitalMaxUploadMb ?? null,
      credentialsCiphertext: encrypted,
      updatedById: actorId,
    },
  });
  await prisma.notificationEvent.create({
    data: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      type: "STORAGE_CONFIG_UPDATED",
      aggregateId: saved.id,
      payload: { actorId, provider, privateProvider, projectId, projectName, credentialsUpdated: Boolean(input.credentials && Object.keys(input.credentials).some((key) => Boolean((input.credentials as Record<string, unknown>)[key]))) } as Prisma.InputJsonValue,
    },
  });
  return getStorageOverview(scope);
}

export async function testStorageConnection(scope: SiteScope) {
  const config = await getStorageConfiguration(scope);
  const names = effectiveProviderNames(config);
  const publicProvider = createProvider(names.public, config);
  const privateProvider = names.private === names.public ? publicProvider : createProvider(names.private, config);
  const [publicHealth, privateHealthResult] = await Promise.all([healthFor(publicProvider), privateProvider === publicProvider ? Promise.resolve(null) : healthFor(privateProvider)]);
  const privateHealth = privateHealthResult ?? publicHealth;
  let stats: StorageStats | null = null;
  if (names.public === "unyx" || names.private === "unyx") {
    try { stats = await (names.public === "unyx" ? publicProvider : privateProvider).stats?.() ?? null; } catch { stats = null; }
  }
  const ok = publicHealth.ok && privateHealth.ok;
  const checkedAt = new Date();
  const message = ok ? "Conexión verificada con ambos proveedores" : `${publicHealth.ok ? "" : `Público: ${publicHealth.detail ?? "error"}. `}${privateHealth.ok ? "" : `Privado: ${privateHealth.detail ?? "error"}`}`.trim();
  if (config) {
    await prisma.storageConfiguration.update({ where: { id: config.id }, data: { lastCheckedAt: checkedAt, lastCheckStatus: ok ? "OK" : "ERROR", lastCheckMessage: message.slice(0, 400) } });
  }
  return {
    ok,
    checkedAt: checkedAt.toISOString(),
    provider: names.public,
    privateProvider: names.private,
    projectId: config?.projectId ?? stats?.projectId ?? null,
    stats,
    public: publicHealth,
    private: privateHealth,
    error: ok ? null : message,
  };
}
