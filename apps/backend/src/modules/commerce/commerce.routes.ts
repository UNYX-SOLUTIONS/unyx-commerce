import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { env } from "../../config/env.js";
import { getUploadTempRoot } from "../../config/uploads.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { requireCmsPermission } from "../cms/authorization.js";
import { requireSiteModule, requireStorefrontModule } from "../provisioning/siteModules.js";
import * as controller from "./commerce.controller.js";
import * as sales from "./commerce.sales.controller.js";

const ALLOWED_DIGITAL = new Set([
  "application/pdf",
  "application/zip",
  "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/epub+zip",
  "text/plain",
]);
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => {
      const dir = getUploadTempRoot();
      void mkdir(dir, { recursive: true }).then(() => callback(null, dir)).catch((error) => callback(error as Error, dir));
    },
    filename: (_req, file, callback) => {
      callback(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0, 12)}`);
    },
  }),
  limits: { fileSize: env.DIGITAL_MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_DIGITAL.has(file.mimetype)) { cb(new AppError(400, "UNSUPPORTED_DIGITAL_FILE", "Formato digital no permitido (PDF, ZIP, DOCX, XLSX, PPTX, EPUB, TXT)")); return; }
    cb(null, true);
  },
});

export const commerceAdminRouter = Router();
commerceAdminRouter.use(requireAuth, requireSiteModule("CATALOG"));
const read = requireCmsPermission("cms:read");
const write = requireCmsPermission("cms:write");
const publish = requireCmsPermission("cms:publish");

commerceAdminRouter.get("/products", read, controller.listProducts);
commerceAdminRouter.post("/products", write, controller.createProduct);
commerceAdminRouter.get("/products/:id", read, controller.getProduct);
commerceAdminRouter.put("/products/:id", write, controller.updateProduct);
commerceAdminRouter.post("/products/:id/publish", publish, controller.publishProduct);
commerceAdminRouter.post("/products/:id/archive", write, controller.archiveProduct);
commerceAdminRouter.post("/products/:id/duplicate", write, controller.duplicateProduct);
commerceAdminRouter.get("/products/:id/assets", read, controller.listDigitalAssets);
commerceAdminRouter.post("/products/:id/assets", write, upload.single("file"), controller.uploadDigitalAsset);
commerceAdminRouter.get("/products/:id/assets/:assetId/download", read, controller.downloadDigitalAsset);
commerceAdminRouter.delete("/products/:id/assets/:assetId", write, controller.deleteDigitalAsset);
commerceAdminRouter.get("/categories", read, controller.listCategories);
commerceAdminRouter.post("/categories", write, controller.createCategory);
commerceAdminRouter.put("/categories/:id", write, controller.updateCategory);
commerceAdminRouter.post("/categories/:id/publish", publish, controller.publishCategory);
commerceAdminRouter.delete("/categories/:id", write, controller.deleteCategory);
commerceAdminRouter.get("/orders", read, sales.adminListOrders);
commerceAdminRouter.get("/orders/:id", read, sales.adminGetOrder);
commerceAdminRouter.post("/orders/:id/cancel", publish, sales.adminCancelOrder);
commerceAdminRouter.get("/customers", requireSiteModule("BUYER_MANAGEMENT"), read, sales.adminListCustomers);
commerceAdminRouter.get("/customers/:id", requireSiteModule("BUYER_MANAGEMENT"), read, sales.adminGetCustomer);

export const commerceStorefrontRouter = Router();
commerceStorefrontRouter.use(["/:siteKey/catalog", "/:siteKey/cart", "/:siteKey/checkout", "/:siteKey/orders"], requireStorefrontModule("CATALOG"));
commerceStorefrontRouter.get("/:siteKey/catalog", controller.storefrontCatalog);
commerceStorefrontRouter.get("/:siteKey/catalog/products/:slug", controller.storefrontProduct);
commerceStorefrontRouter.get("/:siteKey/catalog/categories", controller.storefrontCategories);
commerceStorefrontRouter.get("/:siteKey/catalog/featured", controller.storefrontFeatured);
commerceStorefrontRouter.get("/:siteKey/catalog/products/:slug/related", controller.storefrontRelated);
commerceStorefrontRouter.post("/:siteKey/cart", sales.createCart);
commerceStorefrontRouter.get("/:siteKey/cart", sales.getCart);
commerceStorefrontRouter.post("/:siteKey/cart/items", sales.addItem);
commerceStorefrontRouter.patch("/:siteKey/cart/items/:itemId", sales.updateItem);
commerceStorefrontRouter.delete("/:siteKey/cart/items/:itemId", sales.removeItem);
commerceStorefrontRouter.delete("/:siteKey/cart", sales.clearCart);
commerceStorefrontRouter.post("/:siteKey/cart/validate", sales.validateCart);
commerceStorefrontRouter.post("/:siteKey/cart/merge", sales.mergeCart);
commerceStorefrontRouter.post("/:siteKey/checkout", requireStorefrontModule("PAYMENTS"), sales.checkout);
commerceStorefrontRouter.post("/:siteKey/checkout/sessions", requireStorefrontModule("PAYMENTS"), sales.createCheckoutSession);
commerceStorefrontRouter.get("/:siteKey/checkout/sessions/current", requireStorefrontModule("PAYMENTS"), sales.getCheckoutSession);
commerceStorefrontRouter.post("/:siteKey/checkout/sessions/current/verify", requireStorefrontModule("PAYMENTS"), sales.verifyCheckoutSession);
commerceStorefrontRouter.post("/:siteKey/checkout/sessions/current/retry", requireStorefrontModule("PAYMENTS"), sales.retryCheckoutSession);
commerceStorefrontRouter.post("/:siteKey/checkout/sessions/current/sandbox-simulate", requireStorefrontModule("PAYMENTS"), sales.simulateSandboxCheckout);
commerceStorefrontRouter.get("/:siteKey/orders", sales.listMyOrders);
commerceStorefrontRouter.get("/:siteKey/orders/:orderNumber", sales.getPublicOrder);
