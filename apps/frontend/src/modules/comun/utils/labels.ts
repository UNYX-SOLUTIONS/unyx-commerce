import type {
  MediaKind,
  MenuLinkType,
  MenuLocation,
  PageStatus,
  SiteStatus,
  TenantStatus,
  UserRole,
} from "@unyx-commerce/shared-types";

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Superadministrador UNYX",
  CLIENT_ADMIN: "Administrador de cliente",
};

export const TENANT_STATUS_LABELS: Record<TenantStatus, "Activo" | "Pendiente" | "Inactivo"> = {
  ACTIVE: "Activo",
  PENDING: "Pendiente",
  SUSPENDED: "Inactivo",
};

export const SITE_STATUS_LABELS: Record<SiteStatus, "Activo" | "Pendiente" | "Suspendido"> = {
  ACTIVE: "Activo",
  PENDING: "Pendiente",
  SUSPENDED: "Suspendido",
};

export const SITE_ENVIRONMENT_LABELS: Record<string, string> = {
  DEVELOPMENT: "Desarrollo",
  STAGING: "Staging",
  PRODUCTION: "Producción",
};

export const MODULE_PROFILE_LABELS: Record<string, string> = {
  INFORMATIONAL: "Sitio informativo",
  DIGITAL_STORE: "Tienda digital",
  PHYSICAL_STORE: "Tienda física",
  SERVICES: "Servicios",
  BOOKINGS: "Reservas",
  MIXED: "Modelo mixto",
  CUSTOM: "Personalizado",
};

export const PAGE_STATUS_LABELS: Record<PageStatus, "Borrador" | "Publicado" | "Archivado"> = {
  DRAFT: "Borrador",
  PUBLISHED: "Publicado",
  ARCHIVED: "Archivado",
};

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  IMAGE: "Imagen",
  DOCUMENT: "Documento",
};

export const MENU_LOCATION_LABELS: Record<MenuLocation, string> = {
  HEADER: "Encabezado",
  FOOTER: "Pie de página",
};

export const MENU_LINK_TYPE_LABELS: Record<MenuLinkType, string> = {
  INTERNAL: "Enlace interno",
  EXTERNAL: "Enlace externo",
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

export function formatDateTimeWithTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("es-EC", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
