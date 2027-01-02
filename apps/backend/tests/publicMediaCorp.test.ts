import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../src/middleware/errorHandler.js";

const fetchObjectWithRecordMock = vi.fn();
vi.mock("../src/storage/storage.service.js", () => ({
  fetchObjectWithRecord: (...args: unknown[]) => fetchObjectWithRecordMock(...args),
}));

const { publicUploadsRouter } = await import("../src/storage/storage.routes.js");

function buildTestApp() {
  const app = express();
  app.use(helmet());
  app.use("/api/uploads", publicUploadsRouter);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof AppError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: "internal", code: "INTERNAL_ERROR" });
  });
  return app;
}

const webp = Buffer.from("RIFF\u0024\u0000\u0000\u0000WEBPVP8 ", "binary");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("INC-16 — CORP para multimedia pública", () => {
  it("entrega imagen pública con CORP cross-origin y conserva Content-Type real, ETag, cache y nosniff", async () => {
    fetchObjectWithRecordMock.mockResolvedValueOnce({
      buffer: webp,
      object: null,
      providerName: "unyx",
      representation: "primary",
    });
    const response = await request(buildTestApp()).get("/api/uploads/tenant-pao/site-pao/foto.jpg");
    expect(response.status).toBe(200);
    expect(fetchObjectWithRecordMock).toHaveBeenCalledWith(
      { tenantId: "tenant-pao", siteId: "site-pao" },
      "public",
      "tenant-pao/site-pao/foto.jpg"
    );
    expect(response.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(response.headers["content-type"]).toBe("image/webp");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-content-representation"]).toBe("primary");
    expect(response.headers["cache-control"]).toContain("public");
    expect(response.headers.etag).toBeTruthy();
  });

  it("soporta representaciones optimizadas de UNYX Storage y responde 304 manteniendo CORP cross-origin", async () => {
    fetchObjectWithRecordMock.mockResolvedValue({
      buffer: webp,
      object: null,
      providerName: "unyx",
      representation: "optimized",
    });
    const app = buildTestApp();
    const first = await request(app).get("/api/uploads/tenant-pao/site-pao/foto.jpg");
    expect(first.status).toBe(200);
    expect(first.headers["x-content-representation"]).toBe("optimized");
    expect(first.headers["content-type"]).toBe("image/webp");
    const cached = await request(app)
      .get("/api/uploads/tenant-pao/site-pao/foto.jpg")
      .set("If-None-Match", first.headers.etag!);
    expect(cached.status).toBe(304);
    expect(cached.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });

  it("archivo local público (representation original) también recibe CORP cross-origin", async () => {
    fetchObjectWithRecordMock.mockResolvedValueOnce({
      buffer: webp,
      object: null,
      providerName: "local",
      representation: "original",
    });
    const response = await request(buildTestApp()).get("/api/uploads/tenant-pao/site-pao/local.webp");
    expect(response.status).toBe(200);
    expect(response.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(response.headers["x-content-representation"]).toBe("original");
  });

  it("no convierte recursos privados/inexistentes en públicos: 404 conserva CORP restrictivo y nunca consulta visibilidad private", async () => {
    fetchObjectWithRecordMock.mockRejectedValueOnce(new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado"));
    const response = await request(buildTestApp()).get("/api/uploads/tenant-pao/site-pao/documento-privado.pdf");
    expect(response.status).toBe(404);
    expect(response.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(fetchObjectWithRecordMock).toHaveBeenCalledWith(
      { tenantId: "tenant-pao", siteId: "site-pao" },
      "public",
      "tenant-pao/site-pao/documento-privado.pdf"
    );
    expect(fetchObjectWithRecordMock.mock.calls.every((call) => call[1] === "public")).toBe(true);
  });

  it("rechaza traversal, segmentos anidados o manipulados sin consultar almacenamiento", async () => {
    const app = buildTestApp();
    const attempts = [
      "/api/uploads/tenant-pao/site-pao/..%2F..%2Fprivate%2Fsecreto.pdf",
      "/api/uploads/tenant-pao/site-pao/%2e%2e",
      "/api/uploads/tenant-pao/..%5Cprivate/x.jpg",
      "/api/uploads/tenant-pao/site-pao/sub%2Farchivo.jpg",
    ];
    for (const url of attempts) {
      const response = await request(app).get(url);
      expect(response.status).toBe(404);
      expect(response.headers["cross-origin-resource-policy"]).toBe("same-origin");
    }
    expect(fetchObjectWithRecordMock).not.toHaveBeenCalled();
  });

  it("aislamiento por tenant/site: un fileName público de otro scope no se sirve con el scope manipulado", async () => {
    fetchObjectWithRecordMock.mockImplementation(async (scope: { tenantId: string; siteId: string }, visibility: string, key: string) => {
      if (scope.tenantId === "tenant-otro" || visibility !== "public" || key !== `${scope.tenantId}/${scope.siteId}/foto.jpg`) {
        throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
      }
      return { buffer: webp, object: null, providerName: "local", representation: "original" };
    });
    const app = buildTestApp();
    const forbiddenScope = await request(app).get("/api/uploads/tenant-otro/site-otro/foto.jpg");
    expect(forbiddenScope.status).toBe(404);
    expect(forbiddenScope.headers["cross-origin-resource-policy"]).toBe("same-origin");
    const allowedScope = await request(app).get("/api/uploads/tenant-pao/site-pao/foto.jpg");
    expect(allowedScope.status).toBe(200);
    expect(allowedScope.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });
});
