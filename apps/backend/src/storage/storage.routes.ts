import { createHash } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { AppError } from "../middleware/errorHandler.js";
import { normalizeStorageKey } from "./storage.provider.js";
import { fetchObjectWithRecord } from "./storage.service.js";
import { detectContentType } from "./contentType.js";

export const publicUploadsRouter = Router();

publicUploadsRouter.get("/:tenantId/:siteId/:fileName", async (req: Request, res: Response) => {
  const tenantId = String(req.params.tenantId ?? "");
  const siteId = String(req.params.siteId ?? "");
  const fileName = String(req.params.fileName ?? "");
  try {
    const key = normalizeStorageKey(`${tenantId}/${siteId}/${fileName}`);
    const fetched = await fetchObjectWithRecord({ tenantId, siteId }, "public", key);
    const buffer = fetched.buffer;
    // El Content-Type se deriva de los bytes reales entregados, no de la extensión
    // lógica (compatibilidad URL .jpg con representación optimizada WebP).
    const contentType = detectContentType(buffer, fileName);
    const etag = `"${createHash("sha256").update(buffer).digest("hex").slice(0, 32)}"`;
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", String(buffer.length));
    res.setHeader("ETag", etag);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
    res.setHeader("X-Content-Representation", fetched.representation);
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    res.send(buffer);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
    throw error;
  }
});
