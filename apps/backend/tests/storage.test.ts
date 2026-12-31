import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalStorageProvider, S3CompatibleStorageProvider, UnyxStorageProvider, normalizeStorageKey } from "../src/storage/storage.provider.js";
import { isDevTestBlockedForEnvironment } from "../src/config/environment.js";

let tempRoot = "";
beforeAll(async () => { tempRoot = await mkdtemp(path.join(os.tmpdir(), "unyx-storage-test-")); });
afterAll(async () => { if (tempRoot) await rm(tempRoot, { recursive: true, force: true }); });

describe("Fase 9A - abstracción de almacenamiento", () => {
  it("almacena, lee y elimina archivos públicos y privados en local con separación de raíces", async () => {
    const storage = new LocalStorageProvider({ public: path.join(tempRoot, "public"), private: path.join(tempRoot, "private") });
    const data = Buffer.from("contenido-publico");
    await storage.put("public", "tenant/site/logo.png", data);
    expect(await storage.get("public", "tenant/site/logo.png")).toEqual(data);
    const secret = Buffer.from("pdf-privado");
    await storage.put("private", "tenant/site/product/guide.pdf", secret);
    expect(await storage.get("private", "tenant/site/product/guide.pdf")).toEqual(secret);
    await expect(storage.get("public", "tenant/site/product/guide.pdf")).rejects.toMatchObject({ code: "FILE_NOT_FOUND" });
    await storage.delete("private", "tenant/site/product/guide.pdf");
    await expect(storage.get("private", "tenant/site/product/guide.pdf")).rejects.toMatchObject({ code: "FILE_NOT_FOUND" });
    expect((await storage.healthCheck()).ok).toBe(true);
    expect(storage.describe()).toMatchObject({ provider: "local", localPersistent: true });
  });

  it("rechaza claves con traversal o segmentos inválidos", async () => {
    const storage = new LocalStorageProvider({ public: path.join(tempRoot, "public2"), private: path.join(tempRoot, "private2") });
    expect(() => normalizeStorageKey("../etc/passwd")).toThrow();
    await expect(storage.put("public", "tenant/../../secret.txt", Buffer.from("x"))).rejects.toMatchObject({ code: "INVALID_STORAGE_KEY" });
    await expect(storage.get("private", "tenant\\..\\secret.txt")).rejects.toMatchObject({ code: "INVALID_STORAGE_KEY" });
  });

  it("implementa S3-compatible con firma AWS V4 y path-style sin SDK externo", async () => {
    const objects = new Map<string, Buffer>();
    const requests: Array<{ method: string; url: string; auth: string }> = [];
    const server: Server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      req.on("end", () => {
        requests.push({ method: req.method ?? "", url: req.url ?? "", auth: String(req.headers.authorization ?? "") });
        const key = req.url ?? "/";
        if (req.method === "PUT") { objects.set(key, Buffer.concat(chunks)); res.statusCode = 200; res.end(); return; }
        if (req.method === "GET") { const body = objects.get(key); if (!body) { res.statusCode = 404; res.end(); return; } res.statusCode = 200; res.end(body); return; }
        if (req.method === "DELETE") { objects.delete(key); res.statusCode = 204; res.end(); return; }
        if (req.method === "HEAD") { res.statusCode = 200; res.end(); return; }
        res.statusCode = 405; res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const storage = new S3CompatibleStorageProvider({ endpoint: `http://127.0.0.1:${port}`, region: "us-east-1", bucket: "bucket-test", accessKey: "test-access", secretKey: "test-secret", forcePathStyle: true, prefix: "unyx-test" });
      await storage.put("private", "tenant/site/product/doc.pdf", Buffer.from("pdf"), { contentType: "application/pdf" });
      expect(requests[0]?.url).toBe("/bucket-test/unyx-test/private/tenant/site/product/doc.pdf");
      expect(requests[0]?.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=test-access\//);
      expect(await storage.get("private", "tenant/site/product/doc.pdf")).toEqual(Buffer.from("pdf"));
      await expect(storage.get("public", "tenant/site/missing.png")).rejects.toMatchObject({ code: "FILE_NOT_FOUND" });
      await storage.delete("private", "tenant/site/product/doc.pdf");
      expect(await storage.healthCheck()).toMatchObject({ ok: true, provider: "s3" });
      expect(JSON.stringify(storage.describe())).not.toContain("test-secret");
      expect(JSON.stringify(storage.describe())).not.toContain("test-access");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("exige configuración de UNYX Storage y bloquea devTest en producción", async () => {
    const unyx = new UnyxStorageProvider({ baseUrl: "", apiKey: "", projectId: null, timeoutMs: 1000 });
    await expect(unyx.put("public", "a/b/c.png", Buffer.from("x"))).rejects.toMatchObject({ code: "UNYX_STORAGE_NOT_CONFIGURED" });
    expect((await unyx.healthCheck()).ok).toBe(false);
    expect(isDevTestBlockedForEnvironment({ devTest: true }, "production")).toBe(true);
    expect(isDevTestBlockedForEnvironment({ devTest: true }, "staging")).toBe(false);
    expect(isDevTestBlockedForEnvironment({}, "production")).toBe(false);
  });
});
