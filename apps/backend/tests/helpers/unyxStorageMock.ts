import { createHash, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";

export interface MockUnyxFile {
  id: string;
  projectId: string;
  originalFilename: string;
  originalMimeType: string;
  mimeType: string;
  bytes: Buffer;
  originalSha: string;
  storedSha: string;
  category: string;
  externalModule: string | null;
  externalEntityType: string | null;
  externalEntityId: string | null;
  metadata: unknown;
  visibility: "PRIVATE";
  status: string;
  retentionPolicy: string;
  primaryRepresentation: string;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface UnyxMockState {
  url: string;
  files: Map<string, MockUnyxFile>;
  uploads: Array<{ headers: Record<string, string | string[] | undefined>; fields: Record<string, string>; filename: string; mimeType: string; size: number }>;
  requests: Array<{ method: string; url: string; headers: Record<string, string | string[] | undefined> }>;
  failNextUploads: number;
  close: () => Promise<void>;
}

function sha256(buffer: Buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Mock contractual de UNYX Storage S08 (docs/API.md):
 * X-API-Key -> proyecto, POST /api/v1/files multipart, GET /files/:id,
 * GET /files/:id/download, DELETE /files/:id, GET /api/v1/storage/stats.
 * Solo para pruebas locales; no reemplaza la validación contra el servicio real/R2.
 */
export async function startUnyxStorageMock(options: { apiKeys: Record<string, string> }): Promise<UnyxMockState> {
  const state: UnyxMockState = {
    url: "",
    files: new Map(),
    uploads: [],
    requests: [],
    failNextUploads: 0,
    close: async () => undefined,
  };
  const idempotency = new Map<string, { id: string; sha: string }>();

  function projectFor(req: { headers: Record<string, string | string[] | undefined> }): string | null {
    const raw = req.headers["x-api-key"];
    const key = Array.isArray(raw) ? raw[0] : raw;
    if (!key) return "__MISSING__";
    return options.apiKeys[key] ?? null;
  }
  function send(res: import("node:http").ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
    const json = JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(json), ...headers });
    res.end(json);
  }
  function error(res: import("node:http").ServerResponse, status: number, code: string, message: string) {
    send(res, status, { success: false, error: { code, message, request_id: randomUUID() } });
  }
  function fileResponse(file: MockUnyxFile) {
    const size = String(file.bytes.length);
    return {
      id: file.id,
      original_filename: file.originalFilename,
      original_mime_type: file.originalMimeType,
      original_extension: file.originalFilename.split(".").pop() ?? "",
      mime_type: file.mimeType,
      extension: file.mimeType === "image/webp" ? "webp" : (file.originalFilename.split(".").pop() ?? ""),
      original_size_bytes: size,
      stored_size_bytes: size,
      stored_physical_bytes: size,
      original_sha256: file.originalSha,
      stored_sha256: file.storedSha,
      original_width: null,
      original_height: null,
      stored_width: null,
      stored_height: null,
      original_retained: true,
      optimization_profile: file.category,
      retention_policy: file.retentionPolicy,
      primary_representation: file.primaryRepresentation,
      optimization_status: "NOT_REQUIRED",
      optimization_error: null,
      processing_time_ms: 1,
      compression_percent: null,
      category: file.category,
      external_module: file.externalModule,
      external_entity_type: file.externalEntityType,
      external_entity_id: file.externalEntityId,
      metadata: file.metadata,
      status: file.status,
      visibility: file.visibility,
      created_at: file.createdAt.toISOString(),
      updated_at: file.createdAt.toISOString(),
      deleted_at: file.deletedAt?.toISOString() ?? null,
      variants: [
        { id: randomUUID(), variant_type: "ORIGINAL", mime_type: file.originalMimeType, size_bytes: size, sha256: file.originalSha, width: null, height: null, quality: null, created_at: file.createdAt.toISOString() },
      ],
    };
  }

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", async () => {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      state.requests.push({ method, url: req.url ?? "", headers: req.headers });
      const projectId = projectFor(req);
      try {
        if (url.pathname === "/health") { send(res, 200, { status: "ok", service: "unyx-storage-api", version: "0.1.0" }); return; }
        if (url.pathname === "/ready") { send(res, 200, { status: "ready", checks: { database: { status: "up" }, storage: { status: "up", provider: "r2" } } }); return; }
        if (url.pathname === "/api/v1/storage/stats" && method === "GET") {
          if (projectId === "__MISSING__") return error(res, 401, "API_KEY_REQUIRED", "X-API-Key header is required.");
          if (!projectId) return error(res, 401, "INVALID_API_KEY", "API Key inválida.");
          const files = [...state.files.values()].filter((f) => f.projectId === projectId && !f.deletedAt);
          const stored = files.reduce((sum, f) => sum + f.bytes.length, 0);
          const byCategory = new Map<string, { count: number; bytes: number }>();
          for (const f of files) { const row = byCategory.get(f.category) ?? { count: 0, bytes: 0 }; row.count += 1; row.bytes += f.bytes.length; byCategory.set(f.category, row); }
          send(res, 200, { success: true, data: {
            project_id: projectId, file_count: files.length, ready_file_count: files.length, optimized_file_count: 0,
            stored_bytes: String(stored), original_bytes: String(stored), primary_bytes: String(stored), variant_bytes: "0", net_savings_bytes: "0",
            quota_bytes: "104857600", remaining_bytes: String(104857600 - stored),
            by_category: [...byCategory.entries()].map(([category, row]) => ({ category, file_count: row.count, stored_bytes: String(row.bytes) })),
            by_mime_type: [],
          } as Record<string, unknown> });
          return;
        }
        const fileMatch = /^\/api\/v1\/files\/([^/]+)(\/download|\/thumbnail)?$/.exec(url.pathname);
        if (url.pathname === "/api/v1/files" && method === "POST") {
          if (projectId === "__MISSING__") return error(res, 401, "API_KEY_REQUIRED", "X-API-Key header is required.");
          if (!projectId) return error(res, 401, "INVALID_API_KEY", "API Key inválida.");
          if (state.failNextUploads > 0) { state.failNextUploads -= 1; return error(res, 503, "OPTIMIZATION_BUSY", "Cola de procesamiento ocupada (simulado)"); }
          const contentType = String(req.headers["content-type"] ?? "");
          if (!contentType.startsWith("multipart/form-data")) return error(res, 415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be multipart/form-data.");
          const form = await new Response(Buffer.concat(chunks), { headers: { "content-type": contentType } }).formData();
          const filePart = form.get("file");
          if (!filePart || typeof filePart === "string") return error(res, 400, "FILE_REQUIRED", "A file part named 'file' is required.");
          const bytes = Buffer.from(await filePart.arrayBuffer());
          const fields: Record<string, string> = {};
          for (const [key, value] of form.entries()) {
            if (key === "file") continue;
            if (key === "project_id") return error(res, 400, "UNKNOWN_FORM_FIELD", "Unknown form field: project_id.");
            fields[key] = String(value);
          }
          const category = fields.category ?? "general_document";
          if (!/^[a-z][a-z0-9_]{1,63}$/.test(category)) return error(res, 400, "VALIDATION_ERROR", "Invalid category");
          const metadata = fields.metadata ? JSON.parse(fields.metadata) : null;
          const originalSha = sha256(bytes);
          const idemKey = typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : "";
          if (idemKey) {
            const existing = idempotency.get(`${projectId}:${idemKey}`);
            if (existing) {
              if (existing.sha !== originalSha) return error(res, 409, "IDEMPOTENCY_CONFLICT", "Idempotency key reused with different content.");
              const file = state.files.get(existing.id)!;
              send(res, 201, { success: true, data: fileResponse(file) }, { "Idempotency-Replayed": "true" });
              return;
            }
          }
          state.uploads.push({ headers: req.headers, fields, filename: typeof filePart.name === "string" ? filePart.name : "file", mimeType: filePart.type || "", size: bytes.length });
          const mimeType = String(filePart.type || "application/octet-stream");
          const id = randomUUID();
          const file: MockUnyxFile = {
            id, projectId, originalFilename: filePart.name || "file", originalMimeType: mimeType, mimeType,
            bytes, originalSha, storedSha: originalSha, category,
            externalModule: fields.external_module ?? null, externalEntityType: fields.external_entity_type ?? null, externalEntityId: fields.external_entity_id ?? null,
            metadata, visibility: "PRIVATE", status: "READY",
            retentionPolicy: category === "catalog" ? "KEEP_ORIGINAL" : "ORIGINAL_ONLY",
            primaryRepresentation: "ORIGINAL", deletedAt: null, createdAt: new Date(),
          };
          state.files.set(id, file);
          if (idemKey) idempotency.set(`${projectId}:${idemKey}`, { id, sha: originalSha });
          send(res, 201, { success: true, data: fileResponse(file) });
          return;
        }
        if (fileMatch) {
          if (projectId === "__MISSING__") return error(res, 401, "API_KEY_REQUIRED", "X-API-Key header is required.");
          if (!projectId) return error(res, 401, "INVALID_API_KEY", "API Key inválida.");
          const id = decodeURIComponent(fileMatch[1]!);
          const file = state.files.get(id);
          if (!file || file.projectId !== projectId) return error(res, 404, "FILE_NOT_FOUND", "File not found.");
          const sub = fileMatch[2];
          if (sub === "/download" && method === "GET") {
            if (file.deletedAt) return error(res, 404, "FILE_NOT_FOUND", "File not found.");
            const rep = url.searchParams.get("representation") ?? "primary";
            if (!["primary", "original", "optimized", "thumbnail"].includes(rep)) return error(res, 404, "REPRESENTATION_NOT_FOUND", "Representation not found.");
            res.writeHead(200, { "Content-Type": file.mimeType, "Content-Length": file.bytes.length, "Cache-Control": "private, no-store" });
            res.end(file.bytes);
            return;
          }
          if (sub === "/thumbnail" && method === "GET") {
            res.writeHead(200, { "Content-Type": file.mimeType, "Content-Length": file.bytes.length });
            res.end(file.bytes);
            return;
          }
          if (!sub && method === "GET") { send(res, 200, { success: true, data: fileResponse(file) }); return; }
          if (!sub && method === "DELETE") {
            if (!file.deletedAt) file.deletedAt = new Date();
            send(res, 200, { success: true, data: fileResponse(file) });
            return;
          }
        }
        if (url.pathname.startsWith("/api/v1/files") && method === "PATCH") return error(res, 400, "VALIDATION_ERROR", "No implementado en mock");
        send(res, 404, { success: false, error: { code: "NOT_FOUND", message: "Endpoint no encontrado" } });
      } catch (err) {
        error(res, 500, "MOCK_ERROR", err instanceof Error ? err.message : "Mock error");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  state.url = `http://127.0.0.1:${port}`;
  state.close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  return state;
}
