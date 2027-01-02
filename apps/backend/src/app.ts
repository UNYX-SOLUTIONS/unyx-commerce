import express from "express";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { rateLimit } from "express-rate-limit";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { tenantsRouter } from "./modules/tenants/tenants.routes.js";
import { provisioningRouter } from "./modules/provisioning/provisioning.routes.js";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { pagesRouter } from "./modules/cms/pages.routes.js";
import { mediaRouter } from "./modules/cms/media.routes.js";
import { themeRouter } from "./modules/cms/theme.routes.js";
import { menusRouter } from "./modules/cms/menus.routes.js";
import { globalsRouter } from "./modules/cms/globals.routes.js";import { commerceAdminRouter, commerceStorefrontRouter } from "./modules/commerce/commerce.routes.js";
import { paymentsAdminRouter, paymentsStorefrontRouter, paymentsWebhookRouter } from "./modules/payments/payments.routes.js";
import { notificationsAdminRouter } from "./modules/notifications/notifications.routes.js";
import { portalPublicRouter, portalAdminRouter } from "./modules/commerce/portal.routes.js";
import { bookingsAdminRouter, bookingsStorefrontRouter } from "./modules/bookings/bookings.routes.js";
import { setupAdminRouter } from "./modules/setup/setup.routes.js";
import { systemAdminRouter } from "./modules/system/system.routes.js";
import { storageAdminRouter } from "./modules/storage/storage.routes.js";
import { storefrontRouter } from "./modules/storefront/storefront.routes.js";
import { publicUploadsRouter } from "./storage/storage.routes.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { sanitizeRequestUrl } from "./utils/redact.js";
import { randomUUID } from "node:crypto";

export const app = express();

const allowedOrigins = new Set([
  env.CORS_ORIGIN,
  ...env.STOREFRONT_ALLOWED_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean),
]);

app.use(helmet());
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
}));
app.use(express.json({
  limit: "10mb",
  verify: (req, _res, buffer) => {
    // Conserva el cuerpo original para verificación de firma de webhooks.
    (req as express.Request & { rawBody?: string }).rawBody = Buffer.from(buffer).toString("utf8");
  },
}));
app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const existing = typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"].trim() : "";
      const id = existing && existing.length <= 128 ? existing : randomUUID();
      res.setHeader("x-request-id", id);
      return id;
    },
    autoLogging: { ignore: (req) => req.url === "/api/health" },
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: sanitizeRequestUrl(req.url ?? ""), remoteAddress: req.remoteAddress }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  })
);
app.use("/api", rateLimit({ windowMs: 60_000, limit: 300 }));

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: env.LOGIN_RATE_LIMIT_MAX,
  message: { error: "Demasiados intentos de inicio de sesión", code: "TOO_MANY_REQUESTS" },
});

app.use("/api/health", healthRouter);
app.use("/api/auth/login", loginLimiter);
app.use("/api/auth", authRouter);
app.use("/api/tenants", provisioningRouter);
app.use("/api/tenants", tenantsRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/uploads", publicUploadsRouter);
app.use("/api/v1/admin/pages", pagesRouter);
app.use("/api/v1/admin/media", mediaRouter);
app.use("/api/v1/admin/theme", themeRouter);
app.use("/api/v1/admin/menus", menusRouter);
app.use("/api/v1/admin/globals", globalsRouter);app.use("/api/v1/admin/commerce", commerceAdminRouter);app.use("/api/v1/storefront/sites", commerceStorefrontRouter);
app.use("/api/v1/admin/payments", paymentsAdminRouter);
app.use("/api/v1/storefront/sites", paymentsStorefrontRouter);
app.use("/api/v1/payments/webhooks", paymentsWebhookRouter);
app.use("/api/v1/admin/notifications", notificationsAdminRouter);
app.use("/api/v1/storefront/sites", portalPublicRouter);
app.use("/api/v1/admin/bookings", bookingsAdminRouter);
app.use("/api/v1/admin/setup", setupAdminRouter);
app.use("/api/v1/admin/system", systemAdminRouter);
app.use("/api/v1/admin/storage", storageAdminRouter);
app.use("/api/v1/storefront/sites", bookingsStorefrontRouter);
app.use("/api/v1/admin/commerce", portalAdminRouter);
app.use("/api/v1/storefront", storefrontRouter);

app.use(notFound);
app.use(errorHandler);
