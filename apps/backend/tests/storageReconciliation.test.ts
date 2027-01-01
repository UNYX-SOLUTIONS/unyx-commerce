import { beforeEach, describe, expect, it, vi } from "vitest";

const inspectStoredObjectMock = vi.fn();
const tables = {
  mediaAsset: { findMany: vi.fn() },
  digitalAsset: { findMany: vi.fn() },
  storageObject: { findMany: vi.fn() },
  storageDeletionJob: { findMany: vi.fn() },
  adminAuditLog: { findMany: vi.fn() },
};

vi.mock("../src/config/prisma.js", () => ({ prisma: tables }));
vi.mock("../src/storage/storage.service.js", () => ({
  inspectStoredObject: (...args: unknown[]) => inspectStoredObjectMock(...args),
}));

const { runStorageReconciliation } = await import("../src/storage/storage.reconciliation.js");
const scope = { tenantId: "t1", siteId: "s1", site: {} as never };
const now = new Date("2027-01-01T00:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  tables.mediaAsset.findMany.mockResolvedValue([
    { id: "media-1", tenantId: "t1", siteId: "s1", fileName: "foto.jpg", originalName: "Foto.jpg", checksum: "a".repeat(64) },
  ]);
  tables.digitalAsset.findMany.mockResolvedValue([]);
  tables.storageObject.findMany.mockResolvedValue([
    {
      id: "obj-1", tenantId: "t1", siteId: "s1", provider: "unyx", visibility: "public", key: "t1/s1/foto.jpg",
      remoteId: "r1", mimeType: "image/webp", sizeBytes: 100, checksum: "a".repeat(64), status: "ACTIVE",
      createdAt: now, updatedAt: now,
    },
    {
      id: "obj-2", tenantId: "t1", siteId: "s1", provider: "unyx", visibility: "private", key: "t1/s1/huerfano.pdf",
      remoteId: "r2", mimeType: "application/pdf", sizeBytes: 100, checksum: "b".repeat(64), status: "ACTIVE",
      createdAt: now, updatedAt: now,
    },
  ]);
  tables.storageDeletionJob.findMany.mockResolvedValue([
    {
      id: "job-1", tenantId: "t1", siteId: "s1", entityType: "media_asset", entityId: "media-old", visibility: "public",
      provider: "unyx", objectKey: "t1/s1/old.jpg", remoteId: "rold", state: "FAILED", attempts: 1,
      lastError: "HTTP 403 INSUFFICIENT_SCOPE", lastErrorCode: "UNYX_STORAGE_FORBIDDEN", correlationId: "c1",
      createdAt: now, updatedAt: now, remoteDeletedAt: null, completedAt: null,
    },
  ]);
  tables.adminAuditLog.findMany.mockResolvedValue([
    { id: "a1", action: "STORAGE_DELETE_FAILED", actorUserId: "u1", createdAt: now, metadata: { jobId: "job-1" } },
  ]);
  inspectStoredObjectMock.mockResolvedValue({ provider: "unyx", exists: true });
});

describe("FIX-11 — reconciliación dry-run y acotada al sitio", () => {
  it("detecta eliminación fallida, objeto huérfano candidato y devuelve historial sin modificar datos", async () => {
    const report = await runStorageReconciliation(scope, { visibility: "all", entityType: "all", checkRemote: true });
    expect(report.dryRun).toBe(true);
    expect(tables.mediaAsset.findMany).toHaveBeenCalledWith({ where: { tenantId: "t1", siteId: "s1" }, orderBy: { createdAt: "desc" } });
    expect(report.findings.some((finding) => finding.category === "FAILED_DELETION" && finding.jobId === "job-1" && finding.retryable)).toBe(true);
    expect(report.findings.some((finding) => finding.category === "ORPHAN_OBJECT_CANDIDATE" && finding.objectKey === "t1/s1/huerfano.pdf")).toBe(true);
    expect(report.findings.some((finding) => finding.category === "REMOTE_OBJECT_MISSING")).toBe(false);
    expect(report.deletionJobs[0]).toMatchObject({ id: "job-1", state: "FAILED", attempts: 1 });
    expect(report.history[0]).toMatchObject({ action: "STORAGE_DELETE_FAILED" });
    expect(report.limitations.join(" ")).toContain("no expone un endpoint de listado");
  });

  it("filtra por visibilidad y tipo, y detecta objeto remoto ausente", async () => {
    inspectStoredObjectMock.mockImplementation(async (_scope: unknown, visibility: string, key: string) => ({
      provider: "unyx",
      exists: !(visibility === "public" && key.endsWith("foto.jpg")),
    }));
    const privateOnly = await runStorageReconciliation(scope, { visibility: "private", entityType: "all", checkRemote: true });
    expect(privateOnly.findings.every((finding) => finding.visibility === "private")).toBe(true);
    expect(privateOnly.findings.some((finding) => finding.objectKey === "t1/s1/foto.jpg")).toBe(false);

    tables.mediaAsset.findMany.mockResolvedValueOnce([
      { id: "media-1", tenantId: "t1", siteId: "s1", fileName: "foto.jpg", originalName: "Foto.jpg", checksum: "z".repeat(64) },
    ]);
    const mediaOnly = await runStorageReconciliation(scope, { visibility: "public", entityType: "media", checkRemote: true });
    expect(mediaOnly.findings.some((finding) => finding.entityType === "media" && finding.category === "CHECKSUM_MISMATCH")).toBe(true);
    expect(mediaOnly.findings.every((finding) => finding.entityType === "media")).toBe(true);

    const all = await runStorageReconciliation(scope, { visibility: "public", entityType: "object", checkRemote: true });
    expect(all.findings.some((finding) => finding.category === "REMOTE_OBJECT_MISSING" && finding.objectKey === "t1/s1/foto.jpg")).toBe(true);
  });

  it("detecta versiones digitales inconsistentes sin usar datos de otros sitios", async () => {
    tables.digitalAsset.findMany.mockResolvedValue([
      { id: "d1", tenantId: "t1", siteId: "s1", productId: "p1", fileName: "a.pdf", originalName: "a.pdf", version: 1, active: true, checksum: "x".repeat(64) },
      { id: "d2", tenantId: "t1", siteId: "s1", productId: "p1", fileName: "b.pdf", originalName: "b.pdf", version: 2, active: true, checksum: "y".repeat(64) },
    ]);
    tables.storageObject.findMany.mockResolvedValue([]);
    tables.storageDeletionJob.findMany.mockResolvedValue([]);
    inspectStoredObjectMock.mockResolvedValue({ provider: "unyx", exists: true });
    const report = await runStorageReconciliation(scope, { visibility: "all", entityType: "version", checkRemote: false });
    expect(report.findings.some((finding) => finding.category === "VERSION_INCONSISTENT" && finding.entityId === "p1")).toBe(true);
    expect(tables.digitalAsset.findMany).toHaveBeenCalledWith({ where: { tenantId: "t1", siteId: "s1" }, orderBy: [{ productId: "asc" }, { version: "desc" }] });
  });
});
