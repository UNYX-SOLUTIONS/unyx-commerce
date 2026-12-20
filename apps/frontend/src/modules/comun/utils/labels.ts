import type { SiteStatus, TenantStatus, UserRole } from "@unyx-commerce/shared-types";

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Superadministrador UNYX",
  CLIENT_ADMIN: "Administrador de cliente",
};

export const TENANT_STATUS_LABELS: Record<TenantStatus, "Activo" | "Pendiente" | "Inactivo"> = {
  ACTIVE: "Activo",
  PENDING: "Pendiente",
  SUSPENDED: "Inactivo",
};

export const SITE_STATUS_LABELS: Record<SiteStatus, "Activo" | "Pendiente"> = {
  ACTIVE: "Activo",
  PENDING: "Pendiente",
};

export function roleLabel(role: UserRole): string {
  return ROLE_LABELS[role] ?? role;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("es-EC", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}
