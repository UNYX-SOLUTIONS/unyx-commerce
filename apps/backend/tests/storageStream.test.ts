import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../src/middleware/errorHandler.js";

const hoisted = vi.hoisted(() => {
  const root = `${process.cwd().replace(/\\/g, "/")}/.tmp-stream-test-${process.pid}`;
  return { root, publicRoot: `${root}/public`, privateRoot: `${root}/private` };
});
const testRoot = hoisted.root;
const publicRoot = hoisted.publicRoot;
const privateRoot = hoisted.privateRoot;

const storageObjectMock = { findUnique: vi.fn() };
const storageConfigMock = { findUnique: vi.fn() };

vi.mock("../src/config/env.js", () => ({
  env: {
    NODE_ENV: "test",
    APP_ENV: "test",
    LOG_LEVEL: "silent",
    UPLOAD_DIR: hoisted.publicRoot,
    PRIVATE_UPLOAD_DIR: hoisted.privateRoot,
    STORAGE_PROVIDER: "local",
    STORAGE_S3_ENDPOINT: "",
    STORAGE_S3_REGION: "",
    STORAGE_S3_BUCKET: "",
    STORAGE_S3_ACCESS_KEY: "",
    STORAGE_S3_SECRET_KEY: "",
    STORAGE_S3_FORCE_PATH_STYLE: true,
    STORAGE_S3_PREFIX: "",
    UNYX_STORAGE_API_URL: "",
    UNYX_STORAGE_API_KEY: "",
    UNYX_STORAGE_TIMEOUT_MS: 1000,
    PAYMENT_ENCRYPTION_KEY: "test-key-for-stream-tests",
    MEDIA_MAX_UPLOAD_MB: 15,
    DIGITAL_MAX_UPLOAD_MB: 100,
    MAX_UPLOAD_MB: 15,
  },
}));
vi.mock("../src/config/prisma.js", () => ({
  prisma: { storageObject: storageObjectMock, storageConfiguration: storageConfigMock },
}));

const { streamObjectToTempFile, openObjectStream } = await import("../src/storage/storage.service.js");
const { LocalStorageProvider, UnyxStorageProvider } = await import("../src/storage/storage.provider.js");

async function collect(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

beforeAll(async () => {
  await mkdir(privateRoot, { recursive: true });
  await mkdir(publicRoot, { recursive: true });
});
afterAll(async () => {
  await rm(testRoot, { recursive: true, force: true });
});
beforeEach(() => {
  vi.clearAllMocks();
  storageObjectMock.findUnique.mockResolvedValue(null);
  storageConfigMock.findUnique.mockResolvedValue(null);
});

describe("Streaming de descarga privada (local y UNYX Storage)", () => {
  it("descarga archivo local a temporal con SHA-256 verificado y lo limpia", async () => {
    const payload = Buffer.from("%PDF-1.7\n" + "contenido privado ".repeat(1000));
    const key = "t1/s1/p1/archivo.pdf";
    const target = path.join(privateRoot, key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, payload);
    const checksum = createHash("sha256").update(payload).digest("hex");
    const result = await streamObjectToTempFile({ tenantId: "t1", siteId: "s1" }, "private", key, checksum);
    try {
      expect(result.sizeBytes).toBe(payload.length);
      expect(result.checksum).toBe(checksum);
      expect(await readFile(result.filePath)).toEqual(payload);
      expect(path.basename(result.filePath)).not.toContain("tenant");
    } finally {
      await result.cleanup();
    }
    await expect(readFile(result.filePath)).rejects.toThrow();
  });

  it("rechaza checksum incorrecto antes de entregar y elimina el temporal", async () => {
    const key = "t1/s1/p1/otro.pdf";
    const target = path.join(privateRoot, key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, Buffer.from("%PDF-1.7\ncontenido"));
    await expect(streamObjectToTempFile({ tenantId: "t1", siteId: "s1" }, "private", key, "0".repeat(64)))
      .rejects.toMatchObject({ code: "ASSET_CORRUPTED", status: 409 });
  });

  it("archivo inexistente devuelve 404", async () => {
    await expect(streamObjectToTempFile({ tenantId: "t1", siteId: "s1" }, "private", "t1/s1/p1/no-existe.pdf"))
      .rejects.toMatchObject({ code: "FILE_NOT_FOUND", status: 404 });
  });

  it("LocalStorageProvider expone getStream real y 404", async () => {
    const provider = new LocalStorageProvider({ public: publicRoot, private: privateRoot });
    const bytes = Buffer.from("local-stream");
    await mkdir(path.join(privateRoot, "x", "y"), { recursive: true });
    await writeFile(path.join(privateRoot, "x", "y", "a.bin"), bytes);
    expect(await collect(await provider.getStream!("private", "x/y/a.bin"))).toEqual(bytes);
    await expect(provider.getStream!("private", "x/y/missing.bin")).rejects.toMatchObject({ status: 404 });
  });

  it("UnyxStorageProvider getStream usa representación original privada y API Key cifrada del sitio", async () => {
    const payload = Buffer.from("%PDF-1.7\nstream-unyx");
    const calls: Array<{ url: string; apiKey: string | null }> = [];
    const provider = new UnyxStorageProvider({
      baseUrl: "https://storage.test.invalid",
      apiKey: "unyx_site_key_test_123456",
      projectId: "p1",
      timeoutMs: 1000,
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), apiKey: new Headers(init?.headers).get("x-api-key") });
        return new Response(payload, { status: 200, headers: { "content-type": "application/pdf" } });
      }) as typeof fetch,
    });
    const stream = await provider.getStream!("private", "t1/s1/p1/doc.pdf", { remoteId: "remote-1" });
    expect(await collect(stream)).toEqual(payload);
    expect(calls[0]!.url).toContain("/api/v1/files/remote-1/download?representation=original");
    expect(calls[0]!.apiKey).toBe("unyx_site_key_test_123456");
  });

  it("UnyxStorageProvider getStream propaga 403/503 sin exponer API Key en el mensaje", async () => {
    const apiKey = "unyx_secret_key_should_not_leak";
    const provider = new UnyxStorageProvider({
      baseUrl: "https://storage.test.invalid",
      apiKey,
      projectId: "p1",
      timeoutMs: 1000,
      fetchImpl: (async () => new Response(JSON.stringify({ error: { code: "INSUFFICIENT_SCOPE", message: `missing scope https://signed.r2/${apiKey}` } }), { status: 403, headers: { "content-type": "application/json" } })) as typeof fetch,
    });
    try {
      await provider.getStream!("private", "t/s/p/a.pdf", { remoteId: "r1" });
      throw new Error("should fail");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const message = (error as AppError).message;
      expect((error as AppError).code).toBe("UNYX_STORAGE_FORBIDDEN");
      expect(message).not.toContain(apiKey);
      expect(message).not.toContain("https://signed.r2");
    }
  });

  it("archivos sintéticos 19 KB, 7.5 MB, 25 MB y 100 MB se transmiten en streaming con SHA-256 correcto", async () => {
    const sizes = [
      { label: "19kb", bytes: 19 * 1024 },
      { label: "7_5mb", bytes: Math.round(7.5 * 1024 * 1024) },
      { label: "25mb", bytes: 25 * 1024 * 1024 },
      { label: "100mb", bytes: 100 * 1024 * 1024 },
    ];
    for (const item of sizes) {
      const header = Buffer.from(`%PDF-1.7\narchivo-sintetico-${item.label}\n`);
      const total = item.bytes;
      const buffer = Buffer.alloc(total, 0x20);
      header.copy(buffer, 0);
      const key = `t1/s1/p1/sintetico-${item.label}.pdf`;
      const target = path.join(privateRoot, key);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, buffer);
      const expected = createHash("sha256").update(buffer).digest("hex");
      const result = await streamObjectToTempFile({ tenantId: "t1", siteId: "s1" }, "private", key, expected);
      try {
        expect(result.sizeBytes).toBe(total);
        expect(result.checksum).toBe(expected);
      } finally {
        await result.cleanup();
      }
      await rm(target, { force: true });
    }
  }, 60_000);

  it("objeto StorageObject privado activo usa proveedor local configurado en el registro", async () => {
    const payload = Buffer.from("objeto-registrado");
    const key = "t1/s1/p1/registrado.bin";
    const target = path.join(privateRoot, key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, payload);
    storageObjectMock.findUnique.mockResolvedValue({
      id: "obj-1", tenantId: "t1", siteId: "s1", provider: "local", visibility: "private", key,
      remoteId: null, mimeType: "application/pdf", sizeBytes: payload.length, checksum: createHash("sha256").update(payload).digest("hex"), status: "ACTIVE", metadata: {},
    });
    const opened = await openObjectStream({ tenantId: "t1", siteId: "s1" }, "private", key);
    expect(await collect(opened.stream)).toEqual(payload);
    expect(opened.providerName).toBe("local");
    expect(opened.expectedSha256).toHaveLength(64);
  });
});
