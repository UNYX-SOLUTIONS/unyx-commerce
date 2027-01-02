import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prepareMock = vi.fn();
const resolveSiteScopeMock = vi.fn();
const getActorMock = vi.fn();

vi.mock("../src/modules/commerce/commerce.service.js", () => ({
  prepareDigitalAssetAdminDownload: (...args: unknown[]) => prepareMock(...args),
}));
vi.mock("../src/modules/cms/scope.js", () => ({
  resolveSiteScope: (...args: unknown[]) => resolveSiteScopeMock(...args),
}));
vi.mock("../src/modules/cms/cms.utils.js", () => ({
  getActor: (...args: unknown[]) => getActorMock(...args),
  getParam: (req: { params?: Record<string, string> }, name: string) => req.params?.[name] ?? "",
}));

const { downloadDigitalAsset } = await import("../src/modules/commerce/commerce.controller.js");

let tempDir = "";
beforeEach(() => {
  vi.clearAllMocks();
  getActorMock.mockReturnValue({ id: "admin-1", role: "CLIENT_ADMIN", tenantId: "t1" });
  resolveSiteScopeMock.mockResolvedValue({ tenantId: "t1", siteId: "s1", site: { id: "s1" } });
});
afterEach(async () => {
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
  tempDir = "";
});

function fakeResponse() {
  const chunks: Buffer[] = [];
  const res = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });
  const headers: Record<string, string> = {};
  Object.assign(res, {
    headers,
    headersSent: false,
    setHeader(name: string, value: unknown) { headers[name.toLowerCase()] = String(value); },
    status(code: number) { res.statusCode = code; return res; },
    json(payload: unknown) { chunks.push(Buffer.from(JSON.stringify(payload))); return res; },
  });
  // headersSent es read-only en Writable: usar getter dinámico vía defineProperty
  Object.defineProperty(res, "headersSent", { get: () => res.writableEnded });
  return { res: res as never, chunks, headers };
}

describe("Descarga administrativa segura — controller", () => {
  it("streaming autenticado con headers privados, Content-Type real y nombre seguro", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "unyx-admin-dl-"));
    const filePath = path.join(tempDir, "asset.bin");
    const payload = Buffer.from("%PDF-1.7\narchivo sintético 19KB-ficticio");
    await writeFile(filePath, payload);
    let cleaned = false;
    prepareMock.mockResolvedValue({
      asset: { id: "asset-1", productId: "p1", tenantId: "t1", siteId: "s1", originalName: "Guía de viaje (2027) Ñandú.pdf", fileName: "x.pdf", mimeType: "application/pdf", sizeBytes: payload.length, checksum: "a".repeat(64) },
      filePath,
      sizeBytes: payload.length,
      checksum: "a".repeat(64),
      cleanup: async () => { cleaned = true; await rm(tempDir, { recursive: true, force: true }); tempDir = ""; },
    });
    const { res, chunks, headers } = fakeResponse();
    const req = { query: { siteId: "s1", tenantId: "t1" }, params: { id: "p1", assetId: "asset-1" }, headers: { authorization: "Bearer test" } };
    await downloadDigitalAsset(req as never, res);
    expect(resolveSiteScopeMock).toHaveBeenCalledWith(expect.objectContaining({ id: "admin-1" }), { siteId: "s1", tenantId: "t1" });
    expect(prepareMock).toHaveBeenCalledWith({ tenantId: "t1", siteId: "s1", site: { id: "s1" } }, "p1", "asset-1");
    expect(headers["content-type"]).toBe("application/pdf");
    expect(headers["content-disposition"]).toContain("attachment;");
    expect(headers["content-disposition"]).toContain("filename*=UTF-8''Gu%C3%ADa%20de%20viaje%20%282027%29%20%C3%91and%C3%BA.pdf");
    expect(headers["content-length"]).toBe(String(payload.length));
    expect(headers["cache-control"]).toBe("private, no-store");
    expect(headers["pragma"]).toBe("no-cache");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["x-download-kind"]).toBe("admin");
    expect(Buffer.concat(chunks)).toEqual(payload);
    expect(cleaned).toBe(true);
  });

  it("error de alcance/permiso o asset inexistente ocurre antes de enviar headers de descarga", async () => {
    const error = Object.assign(new Error("No tiene acceso a la información de este cliente"), { status: 403, code: "FORBIDDEN_TENANT" });
    resolveSiteScopeMock.mockRejectedValueOnce(error);
    const { res } = fakeResponse();
    await expect(downloadDigitalAsset({ query: { siteId: "s-ajeno" }, params: { id: "p1", assetId: "a1" }, headers: {} } as never, res)).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_TENANT" });
    expect(prepareMock).not.toHaveBeenCalled();
  });

  it("archivo inexistente no fija Content-Type PDF ni envía JSON como si fuera PDF", async () => {
    prepareMock.mockRejectedValueOnce(Object.assign(new Error("Archivo digital no encontrado"), { status: 404, code: "ASSET_NOT_FOUND" }));
    const { res, headers, chunks } = fakeResponse();
    await expect(downloadDigitalAsset({ query: { siteId: "s1" }, params: { id: "p1", assetId: "missing" }, headers: {} } as never, res)).rejects.toMatchObject({ status: 404, code: "ASSET_NOT_FOUND" });
    expect(headers["content-type"]).toBeUndefined();
    expect(chunks.length).toBe(0);
  });

  it("checksum inválido falla antes de entregar archivo", async () => {
    prepareMock.mockRejectedValueOnce(Object.assign(new Error("La integridad del archivo no coincide con su checksum"), { status: 409, code: "ASSET_CORRUPTED" }));
    const { res, headers, chunks } = fakeResponse();
    await expect(downloadDigitalAsset({ query: { siteId: "s1" }, params: { id: "p1", assetId: "bad" }, headers: {} } as never, res)).rejects.toMatchObject({ status: 409, code: "ASSET_CORRUPTED" });
    expect(headers["content-type"]).toBeUndefined();
    expect(chunks.length).toBe(0);
  });
});
