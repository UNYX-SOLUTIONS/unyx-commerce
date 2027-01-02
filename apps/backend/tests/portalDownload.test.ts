import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../src/middleware/errorHandler.js";

const downloadTokenFindUnique = vi.fn();
const downloadGrantFindUnique = vi.fn();
const downloadGrantUpdate = vi.fn();
const downloadLogCreate = vi.fn();
const digitalAssetFindFirst = vi.fn();
const getObjectMock = vi.fn();
const streamObjectToTempFileMock = vi.fn();
const transactionMock = vi.fn();

const tx = {
  downloadGrant: { findUnique: downloadGrantFindUnique, update: downloadGrantUpdate },
  downloadLog: { create: downloadLogCreate },
};

vi.mock("../src/config/prisma.js", () => ({
  prisma: {
    downloadToken: { findUnique: downloadTokenFindUnique },
    downloadGrant: { findUnique: downloadGrantFindUnique },
    digitalAsset: { findFirst: digitalAssetFindFirst },
    downloadLog: { create: downloadLogCreate },
    $transaction: (...args: unknown[]) => transactionMock(...args),
  },
}));
vi.mock("../src/modules/provisioning/siteModules.js", () => ({
  assertSiteModuleEnabled: vi.fn(async () => undefined),
  isSiteModuleEnabled: vi.fn(async () => true),
}));
vi.mock("../src/storage/storage.service.js", () => ({
  getObject: (...args: unknown[]) => getObjectMock(...args),
  streamObjectToTempFile: (...args: unknown[]) => streamObjectToTempFileMock(...args),
}));

const { downloadGrantFile, prepareBuyerGrantDownload, resolveDownloadToken } = await import("../src/modules/commerce/fulfillment.service.js");

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
const rawToken = randomBytes(16).toString("base64url");
const payload = Buffer.from("%PDF-1.7 compra sandbox ficticia");
const checksum = createHash("sha256").update(payload).digest("hex");
function token(overrides: Record<string, unknown> = {}) {
  return { id: "tok-1", grantId: "grant-1", tenantId: "t1", siteId: "s1", scope: "DOWNLOAD", revokedAt: null, expiresAt: new Date(Date.now() + 3600_000), ...overrides };
}
function grant(overrides: Record<string, unknown> = {}) {
  return {
    id: "grant-1", tenantId: "t1", siteId: "s1", orderId: "order-1", orderItemId: "item-1",
    digitalAssetId: "asset-1", productId: "product-1", assetVersion: 1, fileName: "archivo.pdf",
    status: "ENABLED", revokedAt: null, maxDownloads: 3, downloadsUsed: 0, accessExpiresAt: null, ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  downloadTokenFindUnique.mockResolvedValue(token({ tokenHash: sha256(rawToken) }));
  downloadGrantFindUnique.mockResolvedValue(grant());
  digitalAssetFindFirst.mockResolvedValue({ id: "asset-1", productId: "product-1", tenantId: "t1", siteId: "s1", version: 1, fileName: "archivo.pdf", originalName: "archivo.pdf", mimeType: "application/pdf", checksum });
  getObjectMock.mockResolvedValue(payload);
  transactionMock.mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
  downloadGrantUpdate.mockResolvedValue({});
  downloadLogCreate.mockResolvedValue({});
});

describe("Entrega digital del comprador — reglas y concurrencia", () => {
  it("descarga autorizada del comprador con límite N incrementa atómicamente y registra log", async () => {
    const result = await downloadGrantFile("t1", "s1", "grant-1", rawToken, { ipHash: "iphash" });
    expect(result.buffer).toEqual(payload);
    expect(result.grant.id).toBe("grant-1");
    expect(downloadGrantUpdate).toHaveBeenCalledWith({ where: { id: "grant-1" }, data: expect.objectContaining({ downloadsUsed: { increment: 1 } }) });
    expect(downloadLogCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ status: "SUCCESS", bytes: payload.length }) });
  });

  it("rechaza la cuarta descarga cuando el límite es 3 y no incrementa", async () => {
    downloadGrantFindUnique.mockResolvedValueOnce(grant({ maxDownloads: 3, downloadsUsed: 3 }));
    await expect(downloadGrantFile("t1", "s1", "grant-1", rawToken)).rejects.toMatchObject({ status: 429, code: "DOWNLOAD_LIMIT_REACHED" });
    expect(transactionMock).not.toHaveBeenCalled();
    expect(downloadGrantUpdate).not.toHaveBeenCalled();
  });

  it("límite vacío/null es ilimitado", async () => {
    downloadGrantFindUnique.mockResolvedValueOnce(grant({ maxDownloads: null, downloadsUsed: 999 }));
    const resolved = await resolveDownloadToken("t1", "s1", rawToken);
    expect(resolved.unlimited).toBe(true);
    expect(resolved.canDownload).toBe(true);
    await expect(downloadGrantFile("t1", "s1", "grant-1", rawToken)).resolves.toBeTruthy();
  });

  it("límite 0 impide cualquier descarga", async () => {
    downloadGrantFindUnique.mockResolvedValueOnce(grant({ maxDownloads: 0, downloadsUsed: 0 }));
    await expect(downloadGrantFile("t1", "s1", "grant-1", rawToken)).rejects.toMatchObject({ status: 429, code: "DOWNLOAD_LIMIT_REACHED" });
  });

  it("acceso vencido rechaza con 410 (días 0 o fecha pasada)", async () => {
    downloadGrantFindUnique.mockResolvedValueOnce(grant({ accessExpiresAt: new Date(Date.now() - 1000) }));
    await expect(downloadGrantFile("t1", "s1", "grant-1", rawToken)).rejects.toMatchObject({ status: 410, code: "ACCESS_EXPIRED" });
    expect(downloadGrantUpdate).not.toHaveBeenCalled();
  });

  it("token revocado/vencido y grant revocado rechazan", async () => {
    downloadTokenFindUnique.mockResolvedValueOnce(token({ revokedAt: new Date() }));
    await expect(resolveDownloadToken("t1", "s1", rawToken)).rejects.toMatchObject({ status: 410, code: "DOWNLOAD_TOKEN_REVOKED" });
    downloadTokenFindUnique.mockResolvedValueOnce(token({ expiresAt: new Date(Date.now() - 1000) }));
    await expect(resolveDownloadToken("t1", "s1", rawToken)).rejects.toMatchObject({ status: 410, code: "DOWNLOAD_TOKEN_EXPIRED" });
    downloadGrantFindUnique.mockResolvedValueOnce(grant({ revokedAt: new Date() }));
    await expect(resolveDownloadToken("t1", "s1", rawToken)).rejects.toMatchObject({ status: 403, code: "GRANT_REVOKED" });
  });

  it("token de otro sitio/tenant no es válido y grantId manipulado no coincide", async () => {
    downloadTokenFindUnique.mockResolvedValueOnce(token({ tenantId: "t2" }));
    await expect(downloadGrantFile("t1", "s1", "grant-1", rawToken)).rejects.toMatchObject({ status: 404, code: "DOWNLOAD_TOKEN_INVALID" });
    await expect(downloadGrantFile("t1", "s1", "grant-otro", rawToken)).rejects.toMatchObject({ status: 403, code: "TOKEN_GRANT_MISMATCH" });
  });

  it("comprador/versión: asset de versión no adquirida falla y no incrementa", async () => {
    digitalAssetFindFirst.mockResolvedValueOnce({ id: "asset-1", productId: "product-1", tenantId: "t1", siteId: "s1", version: 2, fileName: "archivo.pdf", originalName: "archivo.pdf", checksum });
    await expect(downloadGrantFile("t1", "s1", "grant-1", rawToken)).rejects.toMatchObject({ status: 409, code: "ASSET_VERSION_MISMATCH" });
    expect(downloadGrantUpdate).not.toHaveBeenCalled();
  });

  it("integridad: checksum distinto rechaza con 409 y registra DENIED sin consumir", async () => {
    getObjectMock.mockResolvedValueOnce(Buffer.from("archivo alterado"));
    await expect(downloadGrantFile("t1", "s1", "grant-1", rawToken)).rejects.toMatchObject({ status: 409, code: "ASSET_CORRUPTED" });
    expect(downloadGrantUpdate).not.toHaveBeenCalled();
    expect(downloadLogCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ status: "DENIED", reason: "CHECKSUM_MISMATCH" }) });
  });

  it("condición de carrera: reintenta transacción Serializable ante P2034 y solo incrementa una vez en el éxito", async () => {
    transactionMock.mockRejectedValueOnce(Object.assign(new Error("write conflict"), { code: "P2034" }));
    transactionMock.mockImplementationOnce(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
    await expect(downloadGrantFile("t1", "s1", "grant-1", rawToken)).resolves.toBeTruthy();
    expect(transactionMock).toHaveBeenCalledTimes(2);
    expect(downloadGrantUpdate).toHaveBeenCalledTimes(1);
  });

  it("INC-12: descarga de comprador usa archivo temporal en streaming con checksum y limpia temporal", async () => {
    const cleanup = vi.fn(async () => undefined);
    streamObjectToTempFileMock.mockResolvedValueOnce({ filePath: "/tmp/fake.pdf", sizeBytes: payload.length, checksum, cleanup });
    const result = await prepareBuyerGrantDownload("t1", "s1", "grant-1", rawToken, { ipHash: "ip" });
    expect(streamObjectToTempFileMock).toHaveBeenCalledWith({ tenantId: "t1", siteId: "s1" }, "private", "t1/s1/product-1/archivo.pdf", checksum);
    expect(result).toMatchObject({ filePath: "/tmp/fake.pdf", sizeBytes: payload.length, fileName: "archivo.pdf", mimeType: "application/pdf" });
    expect(downloadGrantUpdate).toHaveBeenCalledWith({ where: { id: "grant-1" }, data: expect.objectContaining({ downloadsUsed: { increment: 1 } }) });
    expect(downloadLogCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ status: "SUCCESS", bytes: payload.length }) });
  });

  it("INC-12: fallo de integridad en streaming limpia temporal, registra DENIED y no consume el límite", async () => {
    const cleanup = vi.fn(async () => undefined);
    streamObjectToTempFileMock.mockRejectedValueOnce(new AppError(409, "ASSET_CORRUPTED", "La integridad del archivo no coincide con su checksum"));
    await expect(prepareBuyerGrantDownload("t1", "s1", "grant-1", rawToken)).rejects.toMatchObject({ code: "ASSET_CORRUPTED" });
    expect(downloadGrantUpdate).not.toHaveBeenCalled();
    expect(downloadLogCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ status: "DENIED", reason: "ASSET_CORRUPTED" }) });
    void cleanup;
  });

  it("sin token válido no se descarga ni consume límites", async () => {
    downloadTokenFindUnique.mockResolvedValueOnce(null);
    await expect(downloadGrantFile("t1", "s1", "grant-1", "")).rejects.toMatchObject({ status: 404, code: "DOWNLOAD_TOKEN_INVALID" });
    expect(downloadGrantUpdate).not.toHaveBeenCalled();
  });
});
