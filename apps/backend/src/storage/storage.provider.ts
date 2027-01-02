import { createHash, createHmac } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { env } from "../config/env.js";
import { getPrivateUploadRoot, getUploadRoot } from "../config/uploads.js";
import { AppError } from "../middleware/errorHandler.js";

export type StorageVisibility = "public" | "private";

export interface StoragePutOptions {
  contentType?: string;
  originalName?: string;
  category?: string;
  metadata?: Record<string, unknown>;
  externalModule?: string;
  externalEntityType?: string;
  externalEntityId?: string;
  idempotencyKey?: string;
}

export interface StorageGetOptions {
  remoteId?: string | null;
  representation?: "primary" | "original" | "optimized" | "thumbnail";
  expectedSha256?: string;
}

export interface StorageDeleteOptions {
  remoteId?: string | null;
}

export interface StoragePutResult {
  remoteId?: string;
  checksum: string;
  sizeBytes: number;
  mimeType: string;
  metadata?: Record<string, unknown>;
}

export interface StorageHealth {
  ok: boolean;
  provider: string;
  detail?: string;
}

export interface StorageStats {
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

export interface StorageRemoteInfo {
  exists: boolean;
  mimeType?: string | null;
  sizeBytes?: number | null;
  metadata?: Record<string, unknown> | null;
}

export interface StorageProvider {
  readonly name: string;
  put(visibility: StorageVisibility, key: string, data: Buffer, options?: StoragePutOptions): Promise<StoragePutResult>;
  get(visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<Buffer>;
  getStream?(visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<Readable>;
  delete(visibility: StorageVisibility, key: string, options?: StorageDeleteOptions): Promise<void>;
  inspectRemote?(visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<StorageRemoteInfo>;
  healthCheck(): Promise<StorageHealth>;
  describe(): Record<string, unknown>;
  stats?(): Promise<StorageStats | null>;
}

export function normalizeStorageKey(key: string): string {
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.split("/").some((segment) => !segment || segment === "." || segment === "..")) {
    throw new AppError(400, "INVALID_STORAGE_KEY", "Clave de almacenamiento inválida");
  }
  return normalized;
}

function sha256Hex(value: Buffer | string) {
  return createHash("sha256").update(value).digest("hex");
}

function safeResolve(root: string, key: string): string {
  const normalized = normalizeStorageKey(key);
  const resolved = path.resolve(root, normalized);
  const relative = path.relative(path.resolve(root), resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new AppError(400, "INVALID_STORAGE_KEY", "Clave de almacenamiento inválida");
  }
  return resolved;
}

function mimeFromKey(key: string, explicit?: string): string {
  if (explicit) return explicit;
  const ext = path.extname(key).toLowerCase();
  const map: Record<string, string> = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
    ".pdf": "application/pdf", ".zip": "application/zip", ".txt": "text/plain",
  };
  return map[ext] ?? "application/octet-stream";
}

export class LocalStorageProvider implements StorageProvider {
  readonly name = "local";
  constructor(private readonly roots: { public: string; private: string } = { public: getUploadRoot(), private: getPrivateUploadRoot() }) {}

  private root(visibility: StorageVisibility) {
    return visibility === "public" ? this.roots.public : this.roots.private;
  }

  async put(visibility: StorageVisibility, key: string, data: Buffer, options?: StoragePutOptions): Promise<StoragePutResult> {
    const target = safeResolve(this.root(visibility), key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data, { flag: "wx" });
    return { checksum: sha256Hex(data), sizeBytes: data.length, mimeType: mimeFromKey(key, options?.contentType) };
  }

  async get(visibility: StorageVisibility, key: string): Promise<Buffer> {
    try {
      return await readFile(safeResolve(this.root(visibility), key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
      throw error;
    }
  }

  async getStream(visibility: StorageVisibility, key: string): Promise<Readable> {
    const target = safeResolve(this.root(visibility), key);
    try {
      await access(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
      throw error;
    }
    return createReadStream(target);
  }

  async delete(visibility: StorageVisibility, key: string): Promise<void> {
    try {
      await unlink(safeResolve(this.root(visibility), key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  async inspectRemote(visibility: StorageVisibility, key: string): Promise<StorageRemoteInfo> {
    try {
      const target = safeResolve(this.root(visibility), key);
      const fileStat = await stat(target);
      return { exists: fileStat.isFile(), sizeBytes: fileStat.size, mimeType: mimeFromKey(key) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { exists: false };
      throw error;
    }
  }

  async healthCheck(): Promise<StorageHealth> {
    try {
      await mkdir(this.roots.public, { recursive: true });
      await mkdir(this.roots.private, { recursive: true });
      await access(this.roots.public);
      await access(this.roots.private);
      return { ok: true, provider: this.name, detail: "Directorios locales persistentes accesibles" };
    } catch {
      return { ok: false, provider: this.name, detail: "Directorios locales no accesibles" };
    }
  }

  describe() {
    return { provider: this.name, localPersistent: true, publicRootConfigured: Boolean(this.roots.public), privateRootConfigured: Boolean(this.roots.private) };
  }
}

interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
  prefix: string;
}

function hmac(key: Buffer | string, value: string) {
  return createHmac("sha256", key).update(value).digest();
}
function encodeS3Path(key: string) {
  return key.split("/").map((part) => encodeURIComponent(part)).join("/");
}

/**
 * Adaptador S3-compatible (AWS S3, MinIO, Wasabi, etc.) mediante AWS Signature V4
 * implementado con criptografía nativa de Node. No requiere SDK externo.
 */
export class S3CompatibleStorageProvider implements StorageProvider {
  readonly name = "s3";
  private readonly config: S3Config;

  constructor(config?: Partial<S3Config>) {
    this.config = {
      endpoint: config?.endpoint ?? env.STORAGE_S3_ENDPOINT,
      region: config?.region ?? env.STORAGE_S3_REGION,
      bucket: config?.bucket ?? env.STORAGE_S3_BUCKET,
      accessKey: config?.accessKey ?? env.STORAGE_S3_ACCESS_KEY,
      secretKey: config?.secretKey ?? env.STORAGE_S3_SECRET_KEY,
      forcePathStyle: config?.forcePathStyle ?? env.STORAGE_S3_FORCE_PATH_STYLE,
      prefix: (config?.prefix ?? env.STORAGE_S3_PREFIX).replace(/^\/+|\/+$/g, ""),
    };
  }

  private objectKey(visibility: StorageVisibility, key: string) {
    const normalized = normalizeStorageKey(key);
    return [this.config.prefix, visibility, normalized].filter(Boolean).join("/");
  }

  private objectUrl(objectKey: string) {
    const endpoint = this.config.endpoint.replace(/\/+$/, "");
    const encoded = encodeS3Path(objectKey);
    if (this.config.forcePathStyle) return `${endpoint}/${encodeURIComponent(this.config.bucket)}/${encoded}`;
    const url = new URL(endpoint);
    return `${url.protocol}//${encodeURIComponent(this.config.bucket)}.${url.host}/${encoded}`;
  }

  private async signedRequest(method: "PUT" | "GET" | "DELETE" | "HEAD", objectKey?: string, body?: Buffer, contentType?: string) {
    if (!this.config.endpoint || !this.config.bucket || !this.config.accessKey || !this.config.secretKey) {
      throw new AppError(503, "STORAGE_S3_NOT_CONFIGURED", "Almacenamiento S3 no está configurado completamente");
    }
    const url = objectKey ? new URL(this.objectUrl(objectKey)) : new URL(`${this.config.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(this.config.bucket)}`);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(body ?? Buffer.alloc(0));
    const headers: Record<string, string> = { host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
    if (contentType) headers["content-type"] = contentType;
    const sortedHeaderKeys = Object.keys(headers).sort();
    const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headers[k]!.trim()}\n`).join("");
    const signedHeaders = sortedHeaderKeys.join(";");
    const canonicalRequest = [method, url.pathname, url.searchParams.toString(), canonicalHeaders, signedHeaders, payloadHash].join("\n");
    const scope = `${dateStamp}/${this.config.region}/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
    const signingKey = hmac(hmac(hmac(hmac(`AWS4${this.config.secretKey}`, dateStamp), this.config.region), "s3"), "aws4_request");
    const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
    headers.authorization = `AWS4-HMAC-SHA256 Credential=${this.config.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    const response = await fetch(url, { method, headers, body: body ? new Uint8Array(body) : undefined });
    if (!response.ok) throw new AppError(response.status === 404 ? 404 : 502, "STORAGE_S3_ERROR", `Almacenamiento S3 respondió ${response.status}`);
    return response;
  }

  async put(visibility: StorageVisibility, key: string, data: Buffer, options?: StoragePutOptions): Promise<StoragePutResult> {
    const mimeType = mimeFromKey(key, options?.contentType);
    const objectKey = this.objectKey(visibility, key);
    await this.signedRequest("PUT", objectKey, data, mimeType);
    return { remoteId: objectKey, checksum: sha256Hex(data), sizeBytes: data.length, mimeType, metadata: { objectKey } };
  }

  async get(visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<Buffer> {
    try {
      const objectKey = options?.remoteId ?? this.objectKey(visibility, key);
      const response = await this.signedRequest("GET", objectKey);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (error instanceof AppError && error.status === 404) throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
      throw error;
    }
  }

  async getStream(visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<Readable> {
    try {
      const objectKey = options?.remoteId ?? this.objectKey(visibility, key);
      const response = await this.signedRequest("GET", objectKey);
      if (!response.body) throw new AppError(502, "STORAGE_S3_EMPTY_RESPONSE", "El almacenamiento S3 no devolvió contenido");
      return Readable.fromWeb(response.body as never);
    } catch (error) {
      if (error instanceof AppError && error.status === 404) throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
      throw error;
    }
  }

  async delete(visibility: StorageVisibility, key: string, options?: StorageDeleteOptions) {
    try {
      await this.signedRequest("DELETE", options?.remoteId ?? this.objectKey(visibility, key));
    } catch (error) {
      if (error instanceof AppError && error.status === 404) return;
      throw error;
    }
  }

  async inspectRemote(visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<StorageRemoteInfo> {
    try {
      const response = await this.signedRequest("HEAD", options?.remoteId ?? this.objectKey(visibility, key));
      const length = Number(response.headers.get("content-length") ?? "");
      return { exists: true, sizeBytes: Number.isFinite(length) ? length : null, mimeType: response.headers.get("content-type") };
    } catch (error) {
      if (error instanceof AppError && error.status === 404) return { exists: false };
      throw error;
    }
  }

  async healthCheck(): Promise<StorageHealth> {
    try {
      await this.signedRequest("HEAD");
      return { ok: true, provider: this.name, detail: "Bucket S3 accesible" };
    } catch {
      return { ok: false, provider: this.name, detail: "No fue posible verificar el bucket S3 configurado" };
    }
  }

  describe() {
    let endpointHost = "no-configurado";
    try { endpointHost = new URL(this.config.endpoint).host; } catch { /* sin endpoint */ }
    return { provider: this.name, bucketConfigured: Boolean(this.config.bucket), region: this.config.region || null, endpointHost, forcePathStyle: this.config.forcePathStyle, prefixConfigured: Boolean(this.config.prefix), credentialsConfigured: Boolean(this.config.accessKey && this.config.secretKey) };
  }
}

export interface UnyxStorageConfig {
  baseUrl: string;
  apiKey: string;
  projectId?: string | null;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}

function toSafeNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return 0;
}
function sanitizeExternalRef(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._:/-]/g, "_").replace(/^[^A-Za-z0-9]+/, "");
  if (cleaned.length >= 1 && cleaned.length <= 128) return cleaned;
  return `ref-${sha256Hex(value).slice(0, 40)}`;
}
function categoryFor(visibility: StorageVisibility, mimeType: string, requested?: string): string {
  if (requested) return requested;
  if (mimeType === "application/pdf") return "general_document";
  if (visibility === "public" && /^image\/(jpeg|png|webp)$/i.test(mimeType)) return "catalog";
  return "general_document";
}

/**
 * Adaptador real para UNYX Storage (Fastify + PostgreSQL + Cloudflare R2),
 * según contrato docs/API.md del repositorio unyx-storage:
 * - Autenticación por X-API-Key (proyecto derivado de la clave; nunca query).
 * - POST /api/v1/files (multipart: file, category, external_*, metadata) + Idempotency-Key.
 * - GET /api/v1/files/:id/download?representation=... (stream)
 * - DELETE /api/v1/files/:id
 * - GET /api/v1/storage/stats
 */
export class UnyxStorageProvider implements StorageProvider {
  readonly name = "unyx";
  private readonly config: UnyxStorageConfig;

  constructor(config?: Partial<UnyxStorageConfig>) {
    this.config = {
      baseUrl: (config?.baseUrl ?? env.UNYX_STORAGE_API_URL).replace(/\/+$/, ""),
      apiKey: config?.apiKey ?? env.UNYX_STORAGE_API_KEY,
      projectId: config?.projectId ?? null,
      timeoutMs: config?.timeoutMs ?? env.UNYX_STORAGE_TIMEOUT_MS,
      fetchImpl: config?.fetchImpl ?? fetch,
    };
  }

  private requireConfig() {
    if (!this.config.baseUrl || !/^https?:\/\//i.test(this.config.baseUrl)) {
      throw new AppError(503, "UNYX_STORAGE_NOT_CONFIGURED", "UNYX Storage no tiene URL de API configurada");
    }
    if (!this.config.apiKey) {
      throw new AppError(503, "UNYX_STORAGE_NOT_CONFIGURED", "UNYX Storage no tiene API Key configurada para este sitio");
    }
  }

  private async request(method: "GET" | "POST" | "DELETE", pathname: string, init: RequestInit = {}, timeoutOverrideMs?: number): Promise<Response> {
    this.requireConfig();
    const headers = new Headers(init.headers ?? {});
    headers.set("X-API-Key", this.config.apiKey);
    headers.set("Accept", "application/json, application/octet-stream");
    let response: Response;
    try {
      response = await this.config.fetchImpl(`${this.config.baseUrl}${pathname}`, {
        ...init,
        method,
        headers,
        signal: AbortSignal.timeout(Math.max(1000, timeoutOverrideMs ?? this.config.timeoutMs)),
      });
    } catch (error) {
      const message = error instanceof Error && /timeout|abort/i.test(`${error.name} ${error.message}`) ? "Tiempo de espera agotado con UNYX Storage" : "No fue posible conectar con UNYX Storage";
      throw new AppError(503, "UNYX_STORAGE_UNAVAILABLE", message);
    }
    if (response.ok) return response;
    let upstreamCode = "";
    let upstreamMessage = "";
    try {
      const body = await response.json() as { error?: { code?: string; message?: string } };
      upstreamCode = body?.error?.code ?? "";
      upstreamMessage = body?.error?.message ?? "";
    } catch { /* respuesta no JSON */ }
    const sanitize = (value: string) => value
      .split(this.config.apiKey).join("[redacted]")
      .replace(/https?:\/\/\S+/gi, "[url-redacted]")
      .slice(0, 300);
    upstreamCode = sanitize(upstreamCode);
    upstreamMessage = sanitize(upstreamMessage);
    if (response.status === 404) throw new AppError(404, upstreamCode || "FILE_NOT_FOUND", upstreamMessage || "Archivo no encontrado en UNYX Storage");
    if (response.status === 401 || response.status === 403) {
      const reason = `HTTP ${response.status}${upstreamCode ? ` ${upstreamCode}` : ""}${upstreamMessage ? `: ${upstreamMessage}` : ""}`;
      throw new AppError(502, response.status === 403 ? "UNYX_STORAGE_FORBIDDEN" : "UNYX_STORAGE_AUTH_ERROR", `UNYX Storage rechazó la API Key o permisos del proyecto (${reason})`);
    }
    if (response.status === 413) throw new AppError(413, "UNYX_STORAGE_FILE_TOO_LARGE", "El archivo excede el tamaño permitido por UNYX Storage");
    if (response.status === 415) throw new AppError(415, upstreamCode || "UNYX_STORAGE_UNSUPPORTED_TYPE", "UNYX Storage no soporta este tipo de archivo");
    if (response.status === 409) throw new AppError(409, upstreamCode || "UNYX_STORAGE_CONFLICT", upstreamMessage || "Conflicto en UNYX Storage");
    if (response.status === 400 || response.status === 422) throw new AppError(400, upstreamCode || "UNYX_STORAGE_VALIDATION_ERROR", upstreamMessage || "Solicitud inválida para UNYX Storage");
    if (response.status === 429) throw new AppError(429, "UNYX_STORAGE_RATE_LIMITED", "UNYX Storage limitó temporalmente las solicitudes; reintenta más tarde");
    throw new AppError(503, "UNYX_STORAGE_UNAVAILABLE", `UNYX Storage no disponible (HTTP ${response.status})`);
  }

  async put(visibility: StorageVisibility, key: string, data: Buffer, options?: StoragePutOptions): Promise<StoragePutResult> {
    const normalizedKey = normalizeStorageKey(key);
    const checksum = sha256Hex(data);
    const mimeType = mimeFromKey(normalizedKey, options?.contentType);
    const originalName = options?.originalName || path.basename(normalizedKey);
    const category = categoryFor(visibility, mimeType, options?.category);
    if (category === "general_document" && visibility === "private" && mimeType !== "application/pdf") {
      throw new AppError(415, "UNYX_STORAGE_UNSUPPORTED_PRIVATE_TYPE", "UNYX Storage solo admite PDF para archivos digitales privados en este contrato");
    }
    const metadataPayload = { logical_key: normalizedKey, visibility, ...(options?.metadata ?? {}) };
    const metadataJson = JSON.stringify(metadataPayload);
    if (Buffer.byteLength(metadataJson, "utf8") > 16 * 1024) throw new AppError(400, "UNYX_STORAGE_METADATA_TOO_LARGE", "Los metadatos exceden el límite de UNYX Storage");
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(data)], { type: mimeType }), originalName.slice(0, 255));
    form.append("category", category);
    form.append("external_module", sanitizeExternalRef(options?.externalModule ?? "unyx-commerce"));
    form.append("external_entity_type", sanitizeExternalRef(options?.externalEntityType ?? visibility));
    form.append("external_entity_id", sanitizeExternalRef(options?.externalEntityId ?? normalizedKey));
    form.append("metadata", metadataJson);
    const idempotencyKey = options?.idempotencyKey ?? `uc-${sha256Hex(Buffer.from(`${visibility}:${normalizedKey}:${checksum}`)).slice(0, 48)}`;
    // Timeout específico para transferencias grandes: no depende del timeout corto de metadatos.
    const uploadTimeoutMs = Math.min(1_800_000, Math.max(this.config.timeoutMs, 120_000 + Math.ceil(data.length / (20 * 1024)) * 1000));
    const response = await this.request("POST", "/api/v1/files", { body: form, headers: { "Idempotency-Key": idempotencyKey } }, uploadTimeoutMs);
    const body = await response.json() as { success?: boolean; data?: Record<string, unknown> };
    const remote = body?.data;
    if (!body?.success || !remote || typeof remote.id !== "string") throw new AppError(502, "UNYX_STORAGE_INVALID_RESPONSE", "Respuesta inválida de UNYX Storage");
    if (remote.status && remote.status !== "READY") throw new AppError(502, "UNYX_STORAGE_NOT_READY", "UNYX Storage no dejó el archivo en estado READY");
    const originalSha = typeof remote.original_sha256 === "string" ? remote.original_sha256 : "";
    if (originalSha && originalSha !== checksum) throw new AppError(502, "UNYX_STORAGE_INTEGRITY_ERROR", "El checksum original reportado por UNYX Storage no coincide con el archivo enviado");
    return {
      remoteId: remote.id,
      checksum: originalSha || checksum,
      sizeBytes: toSafeNumber(remote.stored_size_bytes) || data.length,
      mimeType: typeof remote.mime_type === "string" ? remote.mime_type : mimeType,
      metadata: {
        storedSha256: typeof remote.stored_sha256 === "string" ? remote.stored_sha256 : null,
        originalSha256: originalSha || checksum,
        originalSizeBytes: toSafeNumber(remote.original_size_bytes) || data.length,
        storedSizeBytes: toSafeNumber(remote.stored_size_bytes) || data.length,
        storedPhysicalBytes: toSafeNumber(remote.stored_physical_bytes),
        originalRetained: Boolean(remote.original_retained),
        optimizationProfile: remote.optimization_profile ?? null,
        retentionPolicy: remote.retention_policy ?? null,
        primaryRepresentation: remote.primary_representation ?? null,
        optimizationStatus: remote.optimization_status ?? null,
        optimizationError: remote.optimization_error ?? null,
        compressionPercent: remote.compression_percent ?? remote.reduction_percent ?? null,
        processingTimeMs: remote.processing_time_ms ?? null,
        originalMimeType: typeof remote.original_mime_type === "string" ? remote.original_mime_type : mimeType,
        storedMimeType: typeof remote.mime_type === "string" ? remote.mime_type : mimeType,
        originalWidth: remote.original_width == null ? null : toSafeNumber(remote.original_width),
        originalHeight: remote.original_height == null ? null : toSafeNumber(remote.original_height),
        storedWidth: remote.stored_width == null ? null : toSafeNumber(remote.stored_width),
        storedHeight: remote.stored_height == null ? null : toSafeNumber(remote.stored_height),
        category: remote.category ?? category,
        visibility: remote.visibility ?? null,
        variants: Array.isArray(remote.variants) ? remote.variants : [],
      },
    };
  }

  async get(visibility: StorageVisibility, key: string, options?: StorageGetOptions): Promise<Buffer> {
    if (!options?.remoteId) throw new AppError(409, "UNYX_STORAGE_REMOTE_ID_REQUIRED", "El archivo no tiene identificador remoto de UNYX Storage; ejecuta la migración de almacenamiento");
    const representation = options.representation ?? (visibility === "private" ? "original" : "primary");
    const candidates = visibility === "private"
      ? [representation]
      : [...new Set([representation, "primary", "original"])];
    let response: Response | null = null;
    let lastError: unknown = null;
    const downloadTimeoutMs = Math.max(this.config.timeoutMs, 100_000);
    for (const candidate of candidates) {
      try {
        response = await this.request("GET", `/api/v1/files/${encodeURIComponent(options.remoteId)}/download?representation=${encodeURIComponent(candidate)}`, {}, downloadTimeoutMs);
        break;
      } catch (error) {
        lastError = error;
        if (error instanceof AppError && error.status === 404) continue;
        throw error;
      }
    }
    if (!response) {
      if (lastError instanceof AppError) throw lastError;
      throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado en UNYX Storage");
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (options.expectedSha256 && sha256Hex(buffer) !== options.expectedSha256) {
      throw new AppError(502, "UNYX_STORAGE_INTEGRITY_ERROR", "La integridad del archivo descargado desde UNYX Storage no coincide con el checksum esperado");
    }
    void key;
    return buffer;
  }

  async getStream(visibility: StorageVisibility, _key: string, options?: StorageGetOptions): Promise<Readable> {
    if (!options?.remoteId) throw new AppError(409, "UNYX_STORAGE_REMOTE_ID_REQUIRED", "El archivo no tiene identificador remoto de UNYX Storage");
    const representation = options.representation ?? (visibility === "private" ? "original" : "primary");
    const candidates = visibility === "private" ? [representation] : [...new Set([representation, "primary", "original"])];
    let response: Response | null = null;
    let lastError: unknown = null;
    const streamTimeoutMs = Math.max(this.config.timeoutMs, 1_800_000);
    for (const candidate of candidates) {
      try {
        response = await this.request("GET", `/api/v1/files/${encodeURIComponent(options.remoteId)}/download?representation=${encodeURIComponent(candidate)}`, {}, streamTimeoutMs);
        break;
      } catch (error) {
        lastError = error;
        if (error instanceof AppError && error.status === 404) continue;
        throw error;
      }
    }
    if (!response) {
      if (lastError instanceof AppError) throw lastError;
      throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado en UNYX Storage");
    }
    if (!response.body) throw new AppError(502, "UNYX_STORAGE_EMPTY_RESPONSE", "UNYX Storage no devolvió contenido para el archivo");
    return Readable.fromWeb(response.body as never);
  }

  async delete(_visibility: StorageVisibility, _key: string, options?: StorageDeleteOptions): Promise<void> {
    if (!options?.remoteId) throw new AppError(409, "UNYX_STORAGE_REMOTE_ID_REQUIRED", "El archivo no tiene identificador remoto de UNYX Storage");
    try {
      await this.request("DELETE", `/api/v1/files/${encodeURIComponent(options.remoteId)}`);
    } catch (error) {
      if (error instanceof AppError && error.status === 404) return;
      throw error;
    }
  }

  async inspectRemote(_visibility: StorageVisibility, _key: string, options?: StorageGetOptions): Promise<StorageRemoteInfo> {
    if (!options?.remoteId) return { exists: false };
    try {
      const response = await this.request("GET", `/api/v1/files/${encodeURIComponent(options.remoteId)}`);
      const body = await response.json() as { success?: boolean; data?: Record<string, unknown> };
      const data = body?.data;
      if (!body?.success || !data) return { exists: true, mimeType: null, sizeBytes: null };
      return {
        exists: true,
        mimeType: typeof data.mime_type === "string" ? data.mime_type : null,
        sizeBytes: data.stored_size_bytes == null ? null : toSafeNumber(data.stored_size_bytes),
        metadata: {
          originalMimeType: typeof data.original_mime_type === "string" ? data.original_mime_type : null,
          storedMimeType: typeof data.mime_type === "string" ? data.mime_type : null,
          originalSizeBytes: data.original_size_bytes == null ? null : toSafeNumber(data.original_size_bytes),
          storedSizeBytes: data.stored_size_bytes == null ? null : toSafeNumber(data.stored_size_bytes),
          storedPhysicalBytes: data.stored_physical_bytes == null ? null : toSafeNumber(data.stored_physical_bytes),
          originalRetained: Boolean(data.original_retained),
          primaryRepresentation: data.primary_representation ?? null,
          optimizationStatus: data.optimization_status ?? null,
          optimizationError: data.optimization_error ?? null,
          originalWidth: data.original_width == null ? null : toSafeNumber(data.original_width),
          originalHeight: data.original_height == null ? null : toSafeNumber(data.original_height),
          storedWidth: data.stored_width == null ? null : toSafeNumber(data.stored_width),
          storedHeight: data.stored_height == null ? null : toSafeNumber(data.stored_height),
          compressionPercent: data.compression_percent ?? null,
        },
      };
    } catch (error) {
      if (error instanceof AppError && error.status === 404) return { exists: false };
      throw error;
    }
  }

  async stats(): Promise<StorageStats | null> {
    const response = await this.request("GET", "/api/v1/storage/stats");
    const body = await response.json() as { success?: boolean; data?: Record<string, unknown> };
    const data = body?.data;
    if (!body?.success || !data) throw new AppError(502, "UNYX_STORAGE_INVALID_RESPONSE", "Estadísticas inválidas de UNYX Storage");
    const projectId = typeof data.project_id === "string" ? data.project_id : null;
    if (this.config.projectId && projectId && this.config.projectId !== projectId) {
      throw new AppError(409, "UNYX_STORAGE_PROJECT_MISMATCH", "La API Key de UNYX Storage no pertenece al proyecto configurado para este sitio");
    }
    return {
      projectId,
      fileCount: toSafeNumber(data.file_count),
      readyFileCount: toSafeNumber(data.ready_file_count),
      optimizedFileCount: toSafeNumber(data.optimized_file_count),
      storedBytes: toSafeNumber(data.stored_bytes),
      originalBytes: toSafeNumber(data.original_bytes),
      primaryBytes: toSafeNumber(data.primary_bytes),
      variantBytes: toSafeNumber(data.variant_bytes),
      netSavingsBytes: toSafeNumber(data.net_savings_bytes),
      quotaBytes: data.quota_bytes == null ? null : toSafeNumber(data.quota_bytes),
      remainingBytes: data.remaining_bytes == null ? null : toSafeNumber(data.remaining_bytes),
      byCategory: Array.isArray(data.by_category) ? (data.by_category as Array<Record<string, unknown>>).map((row) => ({ category: String(row.category ?? ""), fileCount: toSafeNumber(row.file_count), storedBytes: toSafeNumber(row.stored_bytes) })) : [],
    };
  }

  async healthCheck(): Promise<StorageHealth> {
    try {
      const stats = await this.stats();
      return { ok: true, provider: this.name, detail: `Conectado a UNYX Storage · proyecto ${stats?.projectId ?? this.config.projectId ?? "derivado de API Key"}` };
    } catch (error) {
      const detail = error instanceof AppError ? error.message : "No fue posible conectar con UNYX Storage";
      return { ok: false, provider: this.name, detail };
    }
  }

  describe() {
    let baseHost = "no-configurado";
    try { baseHost = new URL(this.config.baseUrl).host; } catch { /* sin URL */ }
    return {
      provider: this.name,
      implemented: true,
      baseUrlHost: baseHost,
      projectIdConfigured: Boolean(this.config.projectId),
      apiKeyConfigured: Boolean(this.config.apiKey),
      timeoutMs: this.config.timeoutMs,
      publicOptimizationCategory: "catalog (KEEP_ORIGINAL)",
      privateSupport: "PDF con representación original; ZIP/Office/EPUB/TXT no soportados por el contrato actual",
      contractReference: "unyx-storage docs/API.md (S08) + docs/ALTOSA_INTEGRATION.md",
    };
  }
}

let cachedDefaultStorage: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (cachedDefaultStorage) return cachedDefaultStorage;
  if (env.STORAGE_PROVIDER === "s3") cachedDefaultStorage = new S3CompatibleStorageProvider();
  else if (env.STORAGE_PROVIDER === "unyx") cachedDefaultStorage = new UnyxStorageProvider();
  else cachedDefaultStorage = new LocalStorageProvider();
  return cachedDefaultStorage;
}

export function resetStorageProviderForTests() {
  cachedDefaultStorage = null;
}
