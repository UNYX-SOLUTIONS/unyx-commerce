import { type Request } from "express";
import type { UserRole } from "@prisma/client";
import { AppError } from "./errorHandler.js";

export interface TenantActor {
  role: UserRole;
  tenantId: string | null;
}

/**
 * Resuelve el tenant sobre el que puede operar el usuario.
 * - SUPER_ADMIN debe indicar explícitamente el cliente.
 * - CLIENT_ADMIN solo puede operar sobre su propio tenant.
 * Toda consulta de negocio debe pasar por esta función para garantizar
 * el aislamiento de datos entre clientes desde el backend.
 */
export function resolveTenantId(actor: TenantActor, requestedTenantId?: string): string {
  if (actor.role === "SUPER_ADMIN") {
    if (!requestedTenantId) {
      throw new AppError(
        400,
        "TENANT_REQUIRED",
        "Debe indicar el cliente sobre el cual operar"
      );
    }
    return requestedTenantId;
  }

  if (!actor.tenantId) {
    throw new AppError(403, "TENANT_NOT_ASSIGNED", "El usuario no tiene un cliente asignado");
  }

  if (requestedTenantId && requestedTenantId !== actor.tenantId) {
    throw new AppError(403, "FORBIDDEN_TENANT", "No tiene acceso a la información de este cliente");
  }

  return actor.tenantId;
}

export function getRequestedTenantId(req: Request): string | undefined {
  const queryValue = req.query.tenantId;
  if (typeof queryValue === "string" && queryValue.trim()) {
    return queryValue.trim();
  }

  const headerValue = req.headers["x-tenant-id"];
  if (typeof headerValue === "string" && headerValue.trim()) {
    return headerValue.trim();
  }

  return undefined;
}
