import type { RequestHandler } from "express";
import type { UserRole } from "@prisma/client";
import { AppError } from "../../middleware/errorHandler.js";

export type CmsAction = "cms:read" | "cms:write" | "cms:publish";

/**
 * Matriz de permisos por recurso CMS. Los roles futuros (Editor CMS, etc.)
 * se incorporarán aquí sin repartir reglas ad hoc por controladores.
 */
const ROLE_PERMISSIONS: Record<UserRole, CmsAction[]> = {
  SUPER_ADMIN: ["cms:read", "cms:write", "cms:publish"],
  CLIENT_ADMIN: ["cms:read", "cms:write", "cms:publish"],
};

export function hasCmsPermission(role: UserRole, action: CmsAction): boolean {
  return ROLE_PERMISSIONS[role]?.includes(action) ?? false;
}

export function assertCmsPermission(actor: { role: UserRole }, action: CmsAction): void {
  if (!hasCmsPermission(actor.role, action)) {
    throw new AppError(403, "FORBIDDEN_CMS_ACTION", "No tiene permisos para esta acción del CMS");
  }
}

export function requireCmsPermission(action: CmsAction): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(401, "UNAUTHORIZED", "No autorizado"));
      return;
    }
    if (!hasCmsPermission(req.user.role, action)) {
      next(
        new AppError(
          403,
          "FORBIDDEN_CMS_ACTION",
          "No tiene permisos para esta acción del CMS"
        )
      );
      return;
    }
    next();
  };
}
