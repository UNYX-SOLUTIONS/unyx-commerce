import { Router, type Request, type Response } from "express";
import { AppError } from "../middleware/errorHandler.js";
import { normalizeStorageKey } from "./storage.provider.js";
import { getObject } from "./storage.service.js";

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
};

export const publicUploadsRouter = Router();

publicUploadsRouter.get("/:tenantId/:siteId/:fileName", async (req: Request, res: Response) => {
  const tenantId = String(req.params.tenantId ?? "");
  const siteId = String(req.params.siteId ?? "");
  const fileName = String(req.params.fileName ?? "");
  try {
    const key = normalizeStorageKey(`${tenantId}/${siteId}/${fileName}`);
    const buffer = await getObject({ tenantId, siteId }, "public", key);
    const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
    res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(buffer);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) throw new AppError(404, "FILE_NOT_FOUND", "Archivo no encontrado");
    throw error;
  }
});
