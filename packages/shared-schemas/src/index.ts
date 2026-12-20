import { z } from "zod";

export const userRoleEnum = z.enum(["SUPER_ADMIN", "CLIENT_ADMIN"]);

export const tenantStatusEnum = z.enum(["ACTIVE", "PENDING", "SUSPENDED"]);

export const siteStatusEnum = z.enum(["ACTIVE", "PENDING"]);

export const loginSchema = z.object({
  email: z.email("Ingresa un correo electrónico válido").toLowerCase(),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(6, "La contraseña actual debe tener al menos 6 caracteres"),
  newPassword: z.string().min(8, "La nueva contraseña debe tener al menos 8 caracteres"),
});

export const tenantSiteInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  domain: z.string().trim().min(3).max(180).optional().or(z.literal("")),
  status: siteStatusEnum.default("PENDING"),
});

export const tenantCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "El slug solo admite minúsculas, números y guiones"),
  contactEmail: z.email().optional().or(z.literal("")),
  status: tenantStatusEnum.default("PENDING"),
  site: tenantSiteInputSchema.optional(),
});

export const tenantUpdateSchema = tenantCreateSchema.partial();

export const tenantQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: tenantStatusEnum.optional(),
});

export type UserRoleInput = z.infer<typeof userRoleEnum>;
export type TenantStatusInput = z.infer<typeof tenantStatusEnum>;
export type SiteStatusInput = z.infer<typeof siteStatusEnum>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type TenantCreateInput = z.infer<typeof tenantCreateSchema>;
export type TenantUpdateInput = z.infer<typeof tenantUpdateSchema>;
export type TenantQueryInput = z.infer<typeof tenantQuerySchema>;
