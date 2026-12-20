import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveTenantId, type TenantActor } from "../../middleware/tenantScope.js";
import type { Site } from "@prisma/client";

export interface SiteScope {
  tenantId: string;
  siteId: string;
  site: Site;
}

export interface SiteScopeParams {
  siteId?: unknown;
  tenantId?: unknown;
}

/**
 * Resuelve el tenant y el sitio sobre los que puede operar el usuario.
 * - CLIENT_ADMIN queda forzado a su tenant; si el sitio pertenece a otro
 *   cliente responde 403.
 * - SUPER_ADMIN debe indicar siteId; si envía tenantId debe coincidir con el
 *   tenant dueño del sitio.
 * Todos los servicios CMS filtran por tenantId + siteId usando este resultado.
 */
export async function resolveSiteScope(
  actor: TenantActor,
  params: SiteScopeParams
): Promise<SiteScope> {
  const siteId = typeof params.siteId === "string" ? params.siteId.trim() : "";
  if (!siteId) {
    throw new AppError(400, "SITE_REQUIRED", "Debe indicar el sitio web");
  }

  const requestedTenantId =
    typeof params.tenantId === "string" && params.tenantId.trim()
      ? params.tenantId.trim()
      : undefined;

  if (actor.role === "CLIENT_ADMIN") {
    const ownTenantId = resolveTenantId(actor, requestedTenantId);
    const site = await prisma.site.findUnique({ where: { id: siteId } });
    if (!site) {
      throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
    }
    if (site.tenantId !== ownTenantId) {
      throw new AppError(
        403,
        "FORBIDDEN_TENANT",
        "No tiene acceso a la información de este cliente"
      );
    }
    return { tenantId: ownTenantId, siteId: site.id, site };
  }

  const site = await prisma.site.findUnique({ where: { id: siteId } });
  if (!site) {
    throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
  }
  if (requestedTenantId && requestedTenantId !== site.tenantId) {
    throw new AppError(
      403,
      "FORBIDDEN_TENANT",
      "El sitio indicado no pertenece al cliente seleccionado"
    );
  }

  return { tenantId: site.tenantId, siteId: site.id, site };
}
