import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../../middleware/auth.js";
import { requireCmsPermission } from "../cms/authorization.js";
import { requireSiteModule, requireStorefrontModule } from "../provisioning/siteModules.js";
import * as controller from "./payments.controller.js";

export const paymentsAdminRouter = Router();
paymentsAdminRouter.use(requireAuth, requireSiteModule("PAYMENTS"));
const read = requireCmsPermission("cms:read");
const finance = requireCmsPermission("cms:publish");
paymentsAdminRouter.get("/providers", read, controller.adminProviders);
paymentsAdminRouter.post("/configs", finance, controller.adminUpsertConfig);
paymentsAdminRouter.put("/configs/:id", finance, controller.adminUpsertConfig);
paymentsAdminRouter.post("/configs/:id/test", finance, controller.adminTestConfig);
paymentsAdminRouter.get("/configs/:id/history", read, controller.adminConfigHistory);
paymentsAdminRouter.get("/", read, controller.adminListPayments);
paymentsAdminRouter.get("/reconciliation", read, controller.adminReconciliation);
paymentsAdminRouter.post("/reconciliation/checkout-sessions", finance, controller.adminReconcileCheckoutSessions);
paymentsAdminRouter.get("/:id", read, controller.adminGetPayment);
paymentsAdminRouter.post("/:id/reconcile", finance, controller.adminReconcile);

export const paymentsStorefrontRouter = Router();
const publicLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
paymentsStorefrontRouter.use("/:siteKey/orders", requireStorefrontModule("PAYMENTS"));
paymentsStorefrontRouter.get("/:siteKey/orders/:orderNumber/payment-methods", publicLimiter, controller.publicPaymentMethods);
paymentsStorefrontRouter.post("/:siteKey/orders/:orderNumber/payments", publicLimiter, controller.publicCreatePayment);
paymentsStorefrontRouter.get("/:siteKey/orders/:orderNumber/payments/:paymentId", publicLimiter, controller.publicGetPayment);
paymentsStorefrontRouter.post("/:siteKey/orders/:orderNumber/payments/:paymentId/sandbox-simulate", publicLimiter, controller.publicSimulateSandboxPayment);

export const paymentsWebhookRouter = Router();
paymentsWebhookRouter.post("/:provider/:configId", publicLimiter, controller.webhook);
