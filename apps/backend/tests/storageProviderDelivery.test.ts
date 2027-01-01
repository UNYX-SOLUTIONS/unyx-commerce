import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { UnyxStorageProvider } from "../src/storage/storage.provider.js";

const BASE = "https://storage.test.invalid";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe("FIX-01/05 — transporte UNYX Storage: representación, metadatos y errores reales", () => {
  it("descarga por defecto primary (optimizado) y hace fallback a original si primary no existe", async () => {
    const calls: string[] = [];
    const provider = new UnyxStorageProvider({
      baseUrl: BASE, apiKey: "unyx_dev_test_key", projectId: "p1", timeoutMs: 1000,
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.includes("representation=primary")) return new Response(JSON.stringify({ error: { code: "FILE_NOT_FOUND", message: "not found" } }), { status: 404 });
        return new Response(JPEG, { status: 200, headers: { "content-type": "image/jpeg" } });
      }) as typeof fetch,
    });
    const result = await provider.get("public", "t/s/img.jpg", { remoteId: "remote-1" });
    expect(result).toEqual(JPEG);
    expect(calls[0]).toContain("representation=primary");
    expect(calls.some((url) => url.includes("representation=original"))).toBe(true);
  });

  it("conserva metadatos originales/optimizados entregados por UNYX Storage", async () => {
    const sent = Buffer.from("jpeg-simulado");
    const sentSha = createHash("sha256").update(sent).digest("hex");
    const provider = new UnyxStorageProvider({
      baseUrl: BASE, apiKey: "unyx_dev_test_key", projectId: "p1", timeoutMs: 1000,
      fetchImpl: (async () => new Response(JSON.stringify({
        success: true,
        data: {
          id: "remote-9", status: "READY", original_sha256: sentSha, stored_sha256: "b".repeat(64),
          original_size_bytes: 4_582_000, stored_size_bytes: 118_784, stored_physical_bytes: 4_700_784,
          original_retained: true, primary_representation: "optimized", optimization_status: "COMPLETED",
          original_mime_type: "image/jpeg", mime_type: "image/webp",
          original_width: 2592, original_height: 3888, stored_width: 1280, stored_height: 1920,
          compression_percent: 97.4, category: "catalog", variants: [{ type: "optimized", mime_type: "image/webp" }],
        },
      }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch,
    });
    const result = await provider.put("public", "t/s/img.jpg", sent, { contentType: "image/jpeg", originalName: "IMG.jpg" });
    expect(result.mimeType).toBe("image/webp");
    expect(result.metadata).toMatchObject({
      originalSizeBytes: 4_582_000,
      storedSizeBytes: 118_784,
      storedPhysicalBytes: 4_700_784,
      originalRetained: true,
      originalMimeType: "image/jpeg",
      storedMimeType: "image/webp",
      originalWidth: 2592,
      storedWidth: 1280,
      optimizationStatus: "COMPLETED",
      primaryRepresentation: "optimized",
    });
    expect(JSON.stringify(result.metadata)).not.toContain("unyx_dev_test_key");
  });

  it("mapea HTTP 403 a UNYX_STORAGE_FORBIDDEN con motivo real y HTTP 429 a rate limit", async () => {
    const make = (status: number, code: string, message: string) => new UnyxStorageProvider({
      baseUrl: BASE, apiKey: "unyx_dev_test_key", timeoutMs: 1000,
      fetchImpl: (async () => new Response(JSON.stringify({ error: { code, message } }), { status, headers: { "content-type": "application/json" } })) as typeof fetch,
    });
    await expect(make(403, "INSUFFICIENT_SCOPE", "Missing scope files:delete").delete("public", "t/s/a.jpg", { remoteId: "r1" }))
      .rejects.toMatchObject({ code: "UNYX_STORAGE_FORBIDDEN" });
    await expect(make(403, "INSUFFICIENT_SCOPE", "Missing scope files:delete").delete("public", "t/s/a.jpg", { remoteId: "r1" }))
      .rejects.toThrowError(/HTTP 403 INSUFFICIENT_SCOPE: Missing scope files:delete/);
    await expect(make(429, "RATE_LIMITED", "slow down").put("public", "t/s/b.jpg", Buffer.from("x"), { contentType: "image/jpeg" }))
      .rejects.toMatchObject({ code: "UNYX_STORAGE_RATE_LIMITED" });
  });

  it("inspectRemote reporta existencia/ausencia sin descargar archivo", async () => {
    const calls: string[] = [];
    const provider = new UnyxStorageProvider({
      baseUrl: BASE, apiKey: "unyx_dev_test_key", timeoutMs: 1000,
      fetchImpl: (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(JSON.stringify({ error: { code: "FILE_NOT_FOUND", message: "not found" } }), { status: 404 });
      }) as typeof fetch,
    });
    await expect(provider.inspectRemote("private", "t/s/p/a.pdf", { remoteId: "remote-x" })).resolves.toMatchObject({ exists: false });
    expect(calls[0]).toContain("/api/v1/files/remote-x");
    expect(calls[0]).not.toContain("download");
  });
});
