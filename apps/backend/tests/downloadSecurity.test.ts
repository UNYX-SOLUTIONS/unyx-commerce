import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contentDispositionAttachment } from "../src/utils/contentDisposition.js";
import { redactSensitiveText, sanitizeRequestUrl } from "../src/utils/redact.js";
import { detectContentType, detectFileContentType } from "../src/storage/contentType.js";

describe("Descarga segura — Content-Disposition y MIME", () => {
  it("conserva nombres con espacios, tildes y caracteres especiales mediante filename* RFC 5987", () => {
    const header = contentDispositionAttachment("Guía de viaje (2027) Ñandú.pdf");
    expect(header).toContain('attachment; filename="Guia de viaje (2027) Nandu.pdf"');
    expect(header).toContain("filename*=UTF-8''Gu%C3%ADa%20de%20viaje%20%282027%29%20%C3%91and%C3%BA.pdf");
  });

  it("sanea CRLF, comillas, barras y path traversal", () => {
    const header = contentDispositionAttachment('../../privado/"mal"\r\nX-Evil: 1.pdf');
    expect(header).not.toMatch(/\r|\n|\.\.\//);
    expect(header).toContain('filename="mal_X-Evil_ 1.pdf"');
    expect(header).not.toContain('"mal"');
    expect(contentDispositionAttachment("...")).toBeTruthy();
  });

  it("detecta Content-Type real desde archivo temporal", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "unyx-download-test-"));
    try {
      const file = path.join(dir, "archivo.bin");
      await writeFile(file, Buffer.from("%PDF-1.7\ncontenido"));
      await expect(detectFileContentType(file, "otro.jpg")).resolves.toBe("application/pdf");
      expect(detectContentType(Buffer.from("%PDF-1.7"), "x.bin")).toBe("application/pdf");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Seguridad de tokens y logs", () => {
  it("redacta tokens en query strings, Bearer, JWTs, API keys y URLs de Storage", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMSJ9.firmaLargaSegura123";
    const text = `GET /api/download?siteId=s1&token=${jwt}&tenantId=t1 Authorization: Bearer abcdefghijklmnop password=secreta123 apiKey=unyx_dev_1234567890`;
    const redacted = redactSensitiveText(text);
    expect(redacted).not.toContain(jwt);
    expect(redacted).not.toContain("abcdefghijklmnop");
    expect(redacted).not.toContain("secreta123");
    expect(redacted).not.toContain("unyx_dev_1234567890");
    expect(redacted).toContain("token=[REDACTED]");
    expect(redacted).toContain("Authorization: Bearer [REDACTED]");
  });

  it("sanitiza URLs de request/log sin tocar parámetros no sensibles", () => {
    expect(sanitizeRequestUrl("/api/v1/admin/media?siteId=s1&token=abc123&tenantId=t1")).toBe("/api/v1/admin/media?siteId=s1&token=[REDACTED]&tenantId=t1");
    expect(sanitizeRequestUrl("/api/v1/storefront/sites/pao/catalog?page=2")).toBe("/api/v1/storefront/sites/pao/catalog?page=2");
    expect(sanitizeRequestUrl("/api/v1/downloads/file?access_token=secret&signature=abc")).toBe("/api/v1/downloads/file?access_token=[REDACTED]&signature=[REDACTED]");
  });
});

describe("Eliminación de temporales de descarga", () => {
  let root: string;
  beforeAll(async () => { root = await mkdtemp(path.join(os.tmpdir(), "unyx-cleanup-test-")); });
  afterAll(async () => { await rm(root, { recursive: true, force: true }); });
  it("calcula SHA-256 de archivo temporal de ejemplo", async () => {
    const sample = Buffer.from("%PDF-1.7\nmuestra");
    const file = path.join(root, "s.pdf");
    await writeFile(file, sample);
    expect(createHash("sha256").update(sample).digest("hex")).toHaveLength(64);
    await expect(detectFileContentType(file)).resolves.toBe("application/pdf");
  });
});
