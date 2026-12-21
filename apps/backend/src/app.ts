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
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { pagesRouter } from "./modules/cms/pages.routes.js";
import { mediaRouter } from "./modules/cms/media.routes.js";
import { themeRouter } from "./modules/cms/theme.routes.js";
import { menusRouter } from "./modules/cms/menus.routes.js";
import { globalsRouter } from "./modules/cms/globals.routes.js";import { commerceAdminRouter, commerceStorefrontRouter } from "./modules/commerce/commerce.routes.js";
import { paymentsAdminRouter, paymentsStorefrontRouter, paymentsWebhookRouter } from "./modules/payments/payments.routes.js";
import { notificationsAdminRouter } from "./modules/notifications/notifications.routes.js";
import { portalPublicRouter, portalAdminRouter } from "./modules/commerce/portal.routes.js";
import { storefrontRouter } from "./modules/storefront/storefront.routes.js";
import { getUploadRoot } from "./config/uploads.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";

export const app = express();

app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
app.use(express.json({ limit: "10mb" }));
app.use(
  pinoHttp({
    logger,
    autoLogging: { ignore: (req) => req.url === "/api/health" },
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
app.use("/api/tenants", tenantsRouter);
app.use("/api/dashboard", dashboardRouter);
app.use(
  "/api/uploads",
  express.static(getUploadRoot(), {
    index: false,
    dotfiles: "deny",
    fallthrough: true,
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "public, max-age=3600");
    },
  })
);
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
app.use("/api/v1/admin/commerce", portalAdminRouter);
app.use("/api/v1/storefront", storefrontRouter);

app.use(notFound);
app.use(errorHandler);
