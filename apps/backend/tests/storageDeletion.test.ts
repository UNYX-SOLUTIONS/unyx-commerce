import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../src/middleware/errorHandler.js";

const deleteObjectMock = vi.fn();
const getStorageConfigurationMock = vi.fn();
const auditCreateMock = vi.fn();

type JobRecord = {
  id: string;
  tenantId: string;
  siteId: string;
  entityType: string;
  entityId: string;
  visibility: string;
  provider: string;
  objectKey: string;
  remoteId: string | null;
  state: string;
  attempts: number;
  lastError: string | null;
  lastErrorCode: string | null;
  correlationId: string | null;
  requestedById: string | null;
  metadata: unknown;
  remoteDeletedAt: Date | null;
  completedAt: Date | null;
};

let job: JobRecord;

const storageDeletionJob = {
  create: vi.fn(async ({ data }: { data: Partial<JobRecord> }) => {
    job = {
      id: "job-1",
      tenantId: data.tenantId!,
      siteId: data.siteId!,
      entityType: data.entityType!,
      entityId: data.entityId!,
      visibility: data.visibility!,
      provider: data.provider!,
      objectKey: data.objectKey!,
      remoteId: data.remoteId ?? null,
      state: data.state ?? "PENDING",
      attempts: data.attempts ?? 0,
      lastError: data.lastError ?? null,
      lastErrorCode: data.lastErrorCode ?? null,
      correlationId: data.correlationId ?? null,
      requestedById: data.requestedById ?? null,
      metadata: data.metadata ?? {},
      remoteDeletedAt: null,
      completedAt: null,
    };
    return { ...job };
  }),
  findUnique: vi.fn(async () => ({ ...job })),
  findFirst: vi.fn(async () => ({ ...job })),
  update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
    if (typeof data.state === "string") job.state = data.state;
    if (typeof data.lastError === "string") job.lastError = data.lastError;
    if (typeof data.lastErrorCode === "string") job.lastErrorCode = data.lastErrorCode;
    if (data.attempts && typeof data.attempts === "object" && "increment" in data.attempts) {
      job.attempts += Number((data.attempts as { increment: number }).increment);
    }
    if (data.remoteDeletedAt instanceof Date) job.remoteDeletedAt = data.remoteDeletedAt;
    if (data.completedAt instanceof Date) job.completedAt = data.completedAt;
    return { ...job };
  }),
};
const storageObject = { findUnique: vi.fn() };
const mediaAsset = { deleteMany: vi.fn() };
const digitalAsset = { deleteMany: vi.fn() };
const adminAuditLog = { create: vi.fn(async (args: unknown) => { auditCreateMock(args); return { id: "audit-1" }; }) };

vi.mock("../src/config/prisma.js", () => ({
  prisma: { storageDeletionJob, storageObject, mediaAsset, digitalAsset, adminAuditLog },
}));
vi.mock("../src/storage/storage.service.js", () => ({
  deleteObject: (...args: unknown[]) => deleteObjectMock(...args),
  effectiveProviderNames: () => ({ public: "unyx", private: "unyx" }),
  getStorageConfiguration: (...args: unknown[]) => getStorageConfigurationMock(...args),
}));

const { deleteStoredResource, retryDeletionJob } = await import("../src/storage/storage.deletion.js");

const scope = { tenantId: "t1", siteId: "s1", site: {} as never };

function baseInput() {
  return {
    scope,
    entityType: "media_asset" as const,
    entityId: "media-1",
    visibility: "public" as const,
    objectKey: "t1/s1/file.jpg",
    requestedById: "admin-1",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  storageObject.findUnique.mockResolvedValue({ provider: "unyx", remoteId: "remote-1" });
  getStorageConfigurationMock.mockResolvedValue({});
  mediaAsset.deleteMany.mockResolvedValue({ count: 1 });
  digitalAsset.deleteMany.mockResolvedValue({ count: 1 });
});

describe("FIX-05 — eliminación segura Commerce ↔ Storage", () => {
  it("si Storage rechaza (403 sin files:delete) conserva la referencia local y registra el job FAILED", async () => {
    deleteObjectMock.mockRejectedValue(new AppError(502, "UNYX_STORAGE_FORBIDDEN", "UNYX Storage rechazó la API Key o permisos del proyecto (HTTP 403 FORBIDDEN: Insufficient scope: files:delete)"));
    await expect(deleteStoredResource(baseInput())).rejects.toMatchObject({ code: "UNYX_STORAGE_FORBIDDEN" });
    expect(mediaAsset.deleteMany).not.toHaveBeenCalled();
    expect(job.state).toBe("FAILED");
    expect(job.lastErrorCode).toBe("UNYX_STORAGE_FORBIDDEN");
    expect(job.lastError).toContain("403");
    expect(auditCreateMock).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "STORAGE_DELETE_FAILED" }) }));
  });

  it("si el remoto se elimina pero falla la limpieza local, deja el job REMOTE_DELETED recuperable", async () => {
    deleteObjectMock.mockResolvedValue(undefined);
    mediaAsset.deleteMany.mockRejectedValue(new Error("db down"));
    await expect(deleteStoredResource(baseInput())).rejects.toMatchObject({ code: "STORAGE_DELETION_LOCAL_FAILED" });
    expect(job.state).toBe("REMOTE_DELETED");
    expect(job.lastErrorCode).toBe("LOCAL_CLEANUP_FAILED");
    expect(job.remoteDeletedAt).toBeInstanceOf(Date);
  });

  it("eliminación exitosa: remoto, limpieza local por tenant/sitio/archivo, estado COMPLETED y auditoría", async () => {
    deleteObjectMock.mockResolvedValue(undefined);
    const result = await deleteStoredResource(baseInput());
    expect(result.state).toBe("COMPLETED");
    expect(mediaAsset.deleteMany).toHaveBeenCalledWith({ where: { id: "media-1", tenantId: "t1", siteId: "s1", fileName: "file.jpg" } });
    expect(job.state).toBe("COMPLETED");
    expect(auditCreateMock).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "STORAGE_DELETE_COMPLETED" }) }));
  });

  it("reintento idempotente: un job COMPLETED no vuelve a llamar a Storage", async () => {
    await deleteStoredResource(baseInput());
    deleteObjectMock.mockClear();
    const again = await retryDeletionJob(scope, "job-1", "admin-1");
    expect(again.state).toBe("COMPLETED");
    expect(deleteObjectMock).not.toHaveBeenCalled();
  });

  it("reintento de job REMOTE_DELETED no repite eliminación remota y completa limpieza local", async () => {
    await deleteStoredResource(baseInput());
    job.state = "REMOTE_DELETED";
    job.completedAt = null;
    deleteObjectMock.mockClear();
    mediaAsset.deleteMany.mockClear();
    const retried = await retryDeletionJob(scope, "job-1", "admin-1");
    expect(deleteObjectMock).not.toHaveBeenCalled();
    expect(mediaAsset.deleteMany).toHaveBeenCalledTimes(1);
    expect(retried.state).toBe("COMPLETED");
    expect(auditCreateMock).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "STORAGE_RECONCILIATION_RETRY_DELETION" }) }));
  });

  it("reintento de job FAILED vuelve a solicitar eliminación remota y conserva local si vuelve a fallar", async () => {
    deleteObjectMock.mockRejectedValueOnce(new AppError(502, "UNYX_STORAGE_FORBIDDEN", "403"));
    await expect(deleteStoredResource(baseInput())).rejects.toBeTruthy();
    deleteObjectMock.mockRejectedValueOnce(new AppError(502, "UNYX_STORAGE_FORBIDDEN", "403"));
    mediaAsset.deleteMany.mockClear();
    await expect(retryDeletionJob(scope, "job-1", "admin-1")).rejects.toMatchObject({ code: "UNYX_STORAGE_FORBIDDEN" });
    expect(deleteObjectMock).toHaveBeenCalledTimes(2);
    expect(mediaAsset.deleteMany).not.toHaveBeenCalled();
    expect(job.state).toBe("FAILED");
    expect(job.attempts).toBeGreaterThanOrEqual(2);
  });

  it("aislamiento por sitio: un job de otro sitio no puede reintentarse", async () => {
    await deleteStoredResource(baseInput());
    storageDeletionJob.findFirst.mockResolvedValueOnce(null);
    await expect(retryDeletionJob({ tenantId: "t2", siteId: "s2", site: {} as never }, "job-1", "admin-1")).rejects.toMatchObject({ code: "DELETION_JOB_NOT_FOUND" });
  });
});
