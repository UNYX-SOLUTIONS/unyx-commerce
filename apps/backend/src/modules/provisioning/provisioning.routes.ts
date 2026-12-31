import { Router } from "express";
import { requireAuth, requireSuperAdmin } from "../../middleware/auth.js";
import * as controller from "./provisioning.controller.js";

/**
 * Aprovisionamiento multitenant. Todas las operaciones son exclusivas de SUPER_ADMIN.
 * Se monta antes de tenantsRouter para que /meta y rutas anidadas no colisionen con /:id.
 * No usar router.use global: permitiría interceptar GET/POST de /api/tenants antes de tenantsRouter.
 */
export const provisioningRouter = Router();
const superAdmin = [requireAuth, requireSuperAdmin] as const;

provisioningRouter.get("/meta/profiles", ...superAdmin, controller.profiles);

provisioningRouter.get("/:tenantId/sites", ...superAdmin, controller.listSites);
provisioningRouter.post("/:tenantId/sites", ...superAdmin, controller.createSite);
provisioningRouter.get("/:tenantId/sites/:siteId", ...superAdmin, controller.getSite);
provisioningRouter.put("/:tenantId/sites/:siteId", ...superAdmin, controller.updateSite);
provisioningRouter.get("/:tenantId/sites/:siteId/modules", ...superAdmin, controller.getSiteModules);
provisioningRouter.put("/:tenantId/sites/:siteId/modules", ...superAdmin, controller.updateSiteModules);

provisioningRouter.get("/:tenantId/admins", ...superAdmin, controller.listAdmins);
provisioningRouter.post("/:tenantId/admins", ...superAdmin, controller.inviteAdmin);
provisioningRouter.patch("/:tenantId/admins/:userId", ...superAdmin, controller.updateAdmin);
provisioningRouter.post("/:tenantId/admins/:userId/reset-link", ...superAdmin, controller.resetAdminLink);

provisioningRouter.get("/:tenantId/sites/:siteId/storefront-credentials", ...superAdmin, controller.listCredentials);
provisioningRouter.post("/:tenantId/sites/:siteId/storefront-credentials", ...superAdmin, controller.createCredential);
provisioningRouter.post("/:tenantId/sites/:siteId/storefront-credentials/:credentialId/rotate", ...superAdmin, controller.rotateCredential);
provisioningRouter.post("/:tenantId/sites/:siteId/storefront-credentials/:credentialId/revoke", ...superAdmin, controller.revokeCredential);
