import { describe, expect, it } from "vitest";
import type { MediaAsset, StorageObject } from "@prisma/client";
import { detectContentType } from "../src/storage/contentType.js";
import { buildMediaOptimization } from "../src/modules/cms/media.service.js";

function asset(overrides: Partial<MediaAsset> = {}): MediaAsset {
  const now = new Date("2027-01-01T00:00:00Z");
  return {
    id: "media-1",
    tenantId: "t1",
    siteId: "s1",
    fileName: "abc.jpg",
    originalName: "IMG_1432.jpg",
    mimeType: "image/jpeg",
    kind: "IMAGE",
    sizeBytes: 4_582_000,
    width: 2592,
    height: 3888,
    altText: "",
    checksum: "a".repeat(64),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function storageObject(metadata: Record<string, unknown>, overrides: Partial<StorageObject> = {}): StorageObject {
  const now = new Date("2027-01-01T00:00:00Z");
  return {
    id: "obj-1",
    tenantId: "t1",
    siteId: "s1",
    provider: "unyx",
    visibility: "public",
    key: "t1/s1/abc.jpg",
    remoteId: "remote-1",
    mimeType: "image/webp",
    sizeBytes: 118_784,
    checksum: "b".repeat(64),
    status: "ACTIVE",
    migrationBatchId: null,
    metadata,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("FIX-01 — Content-Type según bytes reales", () => {
  it("detecta WebP aunque la URL lógica conserve .jpg", () => {
    const webp = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38]);
    expect(detectContentType(webp, "abc.jpg")).toBe("image/webp");
  });

  it("detecta JPEG, PNG con transparencia, GIF, PDF y respaldo por extensión", () => {
    expect(detectContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "x.webp")).toBe("image/jpeg");
    expect(detectContentType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), "x.jpg")).toBe("image/png");
    expect(detectContentType(Buffer.from("GIF89a..."), "x.jpg")).toBe("image/gif");
    expect(detectContentType(Buffer.from("%PDF-1.7\n..."), "x.bin")).toBe("application/pdf");
    expect(detectContentType(Buffer.from("sin-firma"), "archivo.jpg")).toBe("image/jpeg");
    expect(detectContentType(Buffer.from("sin-firma"), "archivo.desconocido")).toBe("application/octet-stream");
  });
});

describe("FIX-02 — metadatos de optimización", () => {
  it("expone original y optimizado, formatos, dimensiones, reducción y espacio físico", () => {
    const result = buildMediaOptimization(asset(), storageObject({
      originalSizeBytes: 4_582_000,
      storedSizeBytes: 118_784,
      storedPhysicalBytes: 4_700_784,
      storedSha256: "b".repeat(64),
      originalRetained: true,
      primaryRepresentation: "primary",
      optimizationStatus: "COMPLETED",
      originalMimeType: "image/jpeg",
      storedMimeType: "image/webp",
      originalWidth: 2592,
      originalHeight: 3888,
      storedWidth: 1280,
      storedHeight: 1920,
    }));
    expect(result.status).toBe("OPTIMIZED");
    expect(result.provider).toBe("unyx");
    expect(result.originalSizeBytes).toBe(4_582_000);
    expect(result.optimizedSizeBytes).toBe(118_784);
    expect(result.originalMimeType).toBe("image/jpeg");
    expect(result.deliveredMimeType).toBe("image/webp");
    expect(result.originalWidth).toBe(2592);
    expect(result.optimizedWidth).toBe(1280);
    expect(result.reductionPercent).toBeGreaterThan(97);
    expect(result.originalRetained).toBe(true);
    expect(result.physicalSizeBytes).toBe(4_700_784);
    expect(result.physicalSavingsBytes).toBe(4_582_000 - 4_700_784);
    expect(result.fallbackUsed).toBe(false);
  });

  it("PNG con transparencia optimizado a WebP conserva dimensiones y proveedor", () => {
    const result = buildMediaOptimization(asset({ originalName: "logo.png", fileName: "logo.png", mimeType: "image/png", sizeBytes: 500_000, width: 800, height: 600 }), storageObject({
      originalSizeBytes: 500_000,
      storedSizeBytes: 120_000,
      originalRetained: true,
      primaryRepresentation: "OPTIMIZED",
      optimizationStatus: "COMPLETED",
      originalMimeType: "image/png",
      storedMimeType: "image/webp",
      originalWidth: 800,
      originalHeight: 600,
      storedWidth: 800,
      storedHeight: 600,
    }, { mimeType: "image/webp" }));
    expect(result.status).toBe("OPTIMIZED");
    expect(result.deliveredMimeType).toBe("image/webp");
    expect(result.optimizedWidth).toBe(800);
    expect(result.optimizedHeight).toBe(600);
  });

  it("marca fallback cuando la optimización falla y conserva el original", () => {
    const result = buildMediaOptimization(asset(), storageObject({
      originalSizeBytes: 4_582_000,
      storedSizeBytes: 4_582_000,
      originalRetained: true,
      optimizationStatus: "FAILED",
      optimizationError: "optimizer unavailable",
      originalMimeType: "image/jpeg",
      storedMimeType: "image/jpeg",
    }, { mimeType: "image/jpeg" }));
    expect(result.status).toBe("FALLBACK");
    expect(result.fallbackUsed).toBe(true);
    expect(result.fallbackReason).toContain("optimizer unavailable");
    expect(result.deliveredMimeType).toBe("image/jpeg");
    expect(result.reductionPercent).toBe(0);
  });

  it("archivos locales sin metadatos siguen funcionando con valores originales coherentes", () => {
    const result = buildMediaOptimization(asset({ sizeBytes: 2048, width: 100, height: 50 }), storageObject({}, { provider: "local", mimeType: "image/jpeg", sizeBytes: 2048 }));
    expect(result.status).toBe("NOT_AVAILABLE");
    expect(result.provider).toBe("local");
    expect(result.optimizedSizeBytes).toBe(2048);
    expect(result.optimizedWidth).toBe(100);
    expect(result.optimizedHeight).toBe(50);
    expect(result.originalRetained).toBe(true);
    expect(result.fallbackReason).toBeTruthy();
  });

  it("sin StorageObject reporta almacenamiento local y no falla", () => {
    const result = buildMediaOptimization(asset(), null);
    expect(result.provider).toBe("local");
    expect(result.status).toBe("NOT_AVAILABLE");
    expect(result.optimizedSizeBytes).toBe(result.originalSizeBytes);
  });
});
