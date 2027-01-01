import { Router } from "express";
import multer from "multer";
import { env } from "../../config/env.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { requireCmsPermission } from "./authorization.js";
import { requireSiteModule } from "../provisioning/siteModules.js";
import { isAllowedUploadMime } from "./media.service.js";
import * as controller from "./media.controller.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MEDIA_MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!isAllowedUploadMime(file.mimetype)) {
      callback(
        new AppError(
          400,
          "UNSUPPORTED_FILE_TYPE",
          "Tipo de archivo no permitido. Use JPG, PNG, WebP, GIF o PDF"
        )
      );
      return;
    }
    callback(null, true);
  },
});

export const mediaRouter = Router();

mediaRouter.use(requireAuth, requireSiteModule("CMS"));

const canRead = requireCmsPermission("cms:read");
const canWrite = requireCmsPermission("cms:write");

mediaRouter.get("/", canRead, controller.list);
mediaRouter.post("/", canWrite, upload.single("file"), controller.upload);
mediaRouter.get("/:id/references", canRead, controller.references);
mediaRouter.put("/:id", canWrite, controller.updateAlt);
mediaRouter.post("/:id/replace", canWrite, upload.single("file"), controller.replace);
mediaRouter.delete("/:id", canWrite, controller.remove);
