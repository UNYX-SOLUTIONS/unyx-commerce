import { beforeEach, describe, expect, it, vi } from "vitest";

const digitalAssetFindFirst = vi.fn();
const streamMock = vi.fn();
const downloadGrantUpdate = vi.fn();
const downloadGrantFindUnique = vi.fn();

vi.mock("../src/config/prisma.js", () => ({
  prisma: {
    digitalAsset: { findFirst: digitalAssetFindFirst },
    downloadGrant: { update: downloadGrantUpdate, findUnique: downloadGrantFindUnique },
    storageObject: { findUnique: vi.fn() },
    storageConfiguration: { findUnique: vi.fn() },
  },
}));
vi.mock("../src/modules/provisioning/siteModules.js", () => ({
  assertSiteModuleEnabled: vi.fn(async () => undefined),
  getSiteModules: vi.fn(),
}));
vi.mock("../src/storage/storage.service.js", () => ({
  getEffectiveUploadLimits: vi.fn(),
  getObject: vi.fn(),
  putObject: vi.fn(),
  streamObjectToTempFile: (...args: unknown[]) => streamMock(...args),
}));
vi.mock("../src/storage/storage.deletion.js", () => ({ deleteStoredResource: vi.fn() }));

const { prepareDigitalAssetAdminDownload } = await import("../src/modules/commerce/commerce.service.js");

const scope = { tenantId: "t1", siteId: "s1", site: { id: "s1" } as never };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Descarga administrativa — aislamiento y no consumo de grants", () => {
  it("consulta asset dentro de tenant/site/producto y usa almacenamiento privado del sitio con checksum", async () => {
    const asset = { id: "asset-1", productId: "p1", tenantId: "t1", siteId: "s1", fileName: "archivo.pdf", originalName: "Archivo.pdf", checksum: "abc123" };
    digitalAssetFindFirst.mockResolvedValue(asset);
    streamMock.mockResolvedValue({ filePath: "/tmp/fake.bin", sizeBytes: 10, checksum: "abc123", cleanup: vi.fn() });
    const result = await prepareDigitalAssetAdminDownload(scope, "p1", "asset-1");
    expect(digitalAssetFindFirst).toHaveBeenCalledWith({ where: { id: "asset-1", productId: "p1", tenantId: "t1", siteId: "s1" } });
    expect(streamMock).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", siteId: "s1" }), "private", "t1/s1/p1/archivo.pdf", "abc123");
    expect(result.asset).toEqual(asset);
    expect(downloadGrantUpdate).not.toHaveBeenCalled();
    expect(downloadGrantFindUnique).not.toHaveBeenCalled();
  });

  it("no permite acceder a un asset de otro tenant/sitio manipulando productId/assetId", async () => {
    digitalAssetFindFirst.mockResolvedValue(null);
    await expect(prepareDigitalAssetAdminDownload({ tenantId: "t2", siteId: "s2", site: { id: "s2" } as never }, "p1", "asset-1"))
      .rejects.toMatchObject({ status: 404, code: "ASSET_NOT_FOUND" });
    expect(digitalAssetFindFirst).toHaveBeenCalledWith({ where: { id: "asset-1", productId: "p1", tenantId: "t2", siteId: "s2" } });
    expect(streamMock).not.toHaveBeenCalled();
  });

  it("no permite producto de otro sitio aunque assetId exista", async () => {
    digitalAssetFindFirst.mockResolvedValue(null);
    await expect(prepareDigitalAssetAdminDownload(scope, "producto-ajeno", "asset-1")).rejects.toMatchObject({ code: "ASSET_NOT_FOUND" });
    expect(streamMock).not.toHaveBeenCalled();
  });
});
