import { beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.fn();
vi.mock("@/config/api", () => ({ api: { get: (...args: unknown[]) => getMock(...args) } }));

const { downloadAuthenticatedFile, getDownloadTimeoutMs, parseContentDispositionFilename } = await import("./download");
const { getApiErrorMessage } = await import("./apiError");

beforeEach(() => vi.clearAllMocks());

describe("FIX descarga administrativa — cliente autenticado y nombres seguros", () => {
  it("parsea filename* RFC 5987 con espacios/tildes y filename ASCII", () => {
    expect(parseContentDispositionFilename("attachment; filename=\"Guia de viaje.pdf\"; filename*=UTF-8''Gu%C3%ADa%20de%20viaje%20%C3%91.pdf"))
      .toBe("Guía de viaje Ñ.pdf");
    expect(parseContentDispositionFilename('attachment; filename="simple archivo.pdf"')).toBe("simple archivo.pdf");
    expect(parseContentDispositionFilename("attachment; filename=plano.pdf")).toBe("plano.pdf");
    expect(parseContentDispositionFilename(null)).toBeNull();
  });

  it("timeout de descarga separado del timeout normal y escalado por tamaño", () => {
    expect(getDownloadTimeoutMs(19 * 1024)).toBeGreaterThanOrEqual(120_000);
    expect(getDownloadTimeoutMs(100 * 1024 * 1024)).toBeGreaterThan(getDownloadTimeoutMs(19 * 1024));
    expect(getDownloadTimeoutMs(100 * 1024 * 1024)).toBeLessThanOrEqual(1_800_000);
  });

  it("descarga con Authorization (interceptor) sin JWT en URL, responseType blob y progreso", async () => {
    const blob = new Blob(["%PDF-1.7 contenido"], { type: "application/pdf" });
    getMock.mockImplementation(async (_url: string, config: { onDownloadProgress?: (e: { loaded: number; total: number }) => void; headers?: Record<string, string> }) => {
      config.onDownloadProgress?.({ loaded: 12, total: 20 });
      config.onDownloadProgress?.({ loaded: 20, total: 20 });
      expect(config.headers?.["X-Request-Id"]).toBeTruthy();
      return {
        status: 200,
        data: blob,
        headers: { "content-type": "application/pdf", "content-disposition": "attachment; filename=\"Guia.pdf\"; filename*=UTF-8''Gu%C3%ADa%20de%20viaje.pdf" },
      };
    });
    const progress: Array<{ loaded: number; percent: number }> = [];
    const result = await downloadAuthenticatedFile({
      url: "/v1/admin/commerce/products/p1/assets/a1/download",
      params: { siteId: "s1", tenantId: "t1" },
      fallbackFileName: "respaldo.pdf",
      expectedSizeBytes: 20,
      onProgress: (update) => progress.push({ loaded: update.loaded, percent: update.percent }),
    });
    expect(result.filename).toBe("Guía de viaje.pdf");
    expect(result.contentType).toBe("application/pdf");
    expect(result.blob.size).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toMatchObject({ percent: 100 });
    const [url, config] = getMock.mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe("/v1/admin/commerce/products/p1/assets/a1/download");
    expect(url).not.toContain("token=");
    expect(String(config.params ? JSON.stringify(config.params) : "")).not.toContain("token");
    expect(config.responseType).toBe("blob");
    expect(Number(config.timeout)).toBeGreaterThanOrEqual(120_000);
    expect(config.signal).toBeInstanceOf(AbortSignal);
  });

  it("convierte error JSON recibido como Blob en mensaje comprensible con correlación", async () => {
    const error = Object.assign(new Error("Request failed with status code 404"), {
      response: { status: 404, data: new Blob([JSON.stringify({ error: "Archivo digital no encontrado", code: "ASSET_NOT_FOUND", requestId: "req-abc" })], { type: "application/json" }) },
    });
    getMock.mockRejectedValue(error);
    await expect(downloadAuthenticatedFile({ url: "/x", fallbackFileName: "a.pdf" })).rejects.toBeTruthy();
    try {
      await downloadAuthenticatedFile({ url: "/x", fallbackFileName: "a.pdf" });
    } catch (thrown) {
      expect(getApiErrorMessage(thrown, "fallback")).toBe("Archivo digital no encontrado [Ref: req-abc]");
      expect((thrown as { response?: { data?: { code?: string } } }).response?.data?.code).toBe("ASSET_NOT_FOUND");
    }
  });

  it("rechaza respuesta 200 con HTML/JSON como error, no como PDF", async () => {
    getMock.mockResolvedValue({
      status: 200,
      data: new Blob(["<html>error</html>"], { type: "text/html" }),
      headers: { "content-type": "text/html" },
    });
    await expect(downloadAuthenticatedFile({ url: "/x", fallbackFileName: "guia.pdf" })).rejects.toBeTruthy();
    getMock.mockResolvedValue({ status: 502, data: new Blob([], { type: "application/octet-stream" }), headers: { "content-type": "application/octet-stream" } });
    // Blob vacío/sin cabecera no debe entregarse como PDF válido si el servidor devolvió error.
    await expect(downloadAuthenticatedFile({ url: "/x", fallbackFileName: "guia.pdf" })).rejects.toMatchObject({ response: { data: { code: "EMPTY_DOWNLOAD" } } });
  });

  it("propaga cancelación explícita del AbortController", async () => {
    const controller = new AbortController();
    controller.abort();
    getMock.mockRejectedValue({ code: "ERR_CANCELED", name: "CanceledError", message: "canceled" });
    await expect(downloadAuthenticatedFile({ url: "/x", fallbackFileName: "a.pdf", signal: controller.signal })).rejects.toMatchObject({ code: "ERR_CANCELED" });
  });
});
