import { api } from "@/config/api";
import type {
  AdminAccessLinkDto,
  ModuleProfile,
  PlatformModuleKey,
  SiteEnvironment,
  SiteStatus,
  StorefrontCredentialDto,
  StorefrontCredentialIssuedDto,
  TenantAdminDto,
  TenantStatus,
  TenantSummary,
} from "@unyx-commerce/shared-types";
import type { PlatformModuleProfileDto } from "@unyx-commerce/shared-types";

export interface TenantFormInput {
  name: string;
  legalName?: string;
  taxId?: string;
  slug: string;
  contactEmail?: string;
  contactPhone?: string;
  country: string;
  currency: string;
  timezone: string;
  status: TenantStatus;
}

export interface InitialSiteInput {
  name: string;
  slug?: string;
  domain?: string;
  environment?: SiteEnvironment;
  moduleProfile?: ModuleProfile;
}

export async function listTenants(): Promise<TenantSummary[]> {
  const { data } = await api.get<{ data: TenantSummary[] }>("/tenants");
  return data.data;
}

export async function getTenant(tenantId: string): Promise<TenantSummary> {
  const { data } = await api.get<TenantSummary>(`/tenants/${tenantId}`);
  return data;
}

export async function createTenant(input: TenantFormInput & { site?: InitialSiteInput }): Promise<TenantSummary> {
  const { data } = await api.post<TenantSummary>("/tenants", input);
  return data;
}

export async function updateTenant(tenantId: string, input: Partial<TenantFormInput>): Promise<TenantSummary> {
  const { data } = await api.put<TenantSummary>(`/tenants/${tenantId}`, input);
  return data;
}

export async function updateTenantStatus(tenantId: string, status: TenantStatus): Promise<TenantSummary> {
  const { data } = await api.put<TenantSummary>(`/tenants/${tenantId}`, { status });
  return data;
}

export interface SiteFormInput {
  name: string;
  slug: string;
  domain?: string;
  allowedOrigins?: string[];
  locale?: string;
  currency?: string;
  timezone?: string;
  environment?: SiteEnvironment;
  status?: SiteStatus;
  moduleProfile?: ModuleProfile;
  modules?: Partial<Record<PlatformModuleKey, boolean>>;
}

export async function listSites(tenantId: string) {
  const { data } = await api.get<{ data: Array<TenantSummary["sites"][number] & { tenantId: string; createdAt: string; updatedAt: string }> }>(`/tenants/${tenantId}/sites`);
  return data.data;
}

export async function createSite(tenantId: string, input: SiteFormInput) {
  const { data } = await api.post(`/tenants/${tenantId}/sites`, input);
  return data as { id: string; name: string; slug: string; status: SiteStatus };
}

export async function updateSite(tenantId: string, siteId: string, input: Partial<SiteFormInput>) {
  const { data } = await api.put(`/tenants/${tenantId}/sites/${siteId}`, input);
  return data;
}

export async function getModuleProfiles(): Promise<PlatformModuleProfileDto[]> {
  const { data } = await api.get<{ data: PlatformModuleProfileDto[] }>("/tenants/meta/profiles");
  return data.data;
}

export async function updateSiteModules(tenantId: string, siteId: string, input: { profile?: ModuleProfile; modules: Partial<Record<PlatformModuleKey, boolean>> }) {
  const { data } = await api.put(`/tenants/${tenantId}/sites/${siteId}/modules`, input);
  return data as { profile: ModuleProfile; modules: Record<PlatformModuleKey, boolean>; source: "site" | "legacy" };
}

export async function listAdmins(tenantId: string): Promise<TenantAdminDto[]> {
  const { data } = await api.get<{ data: TenantAdminDto[] }>(`/tenants/${tenantId}/admins`);
  return data.data;
}

export async function inviteAdmin(tenantId: string, input: { name: string; email: string }): Promise<AdminAccessLinkDto> {
  const { data } = await api.post<AdminAccessLinkDto>(`/tenants/${tenantId}/admins`, input);
  return data;
}

export async function updateAdmin(tenantId: string, userId: string, input: { name?: string; active?: boolean }): Promise<TenantAdminDto> {
  const { data } = await api.patch<TenantAdminDto>(`/tenants/${tenantId}/admins/${userId}`, input);
  return data;
}

export async function createAdminResetLink(tenantId: string, userId: string): Promise<AdminAccessLinkDto> {
  const { data } = await api.post<AdminAccessLinkDto>(`/tenants/${tenantId}/admins/${userId}/reset-link`, {});
  return data;
}

export async function listStorefrontCredentials(tenantId: string, siteId: string): Promise<StorefrontCredentialDto[]> {
  const { data } = await api.get<{ data: StorefrontCredentialDto[] }>(`/tenants/${tenantId}/sites/${siteId}/storefront-credentials`);
  return data.data;
}

export async function createStorefrontCredential(tenantId: string, siteId: string, input: { name: string; allowedOrigins: string[] }): Promise<StorefrontCredentialIssuedDto> {
  const { data } = await api.post<StorefrontCredentialIssuedDto>(`/tenants/${tenantId}/sites/${siteId}/storefront-credentials`, input);
  return data;
}

export async function rotateStorefrontCredential(tenantId: string, siteId: string, credentialId: string, input: { allowedOrigins?: string[] } = {}): Promise<StorefrontCredentialIssuedDto> {
  const { data } = await api.post<StorefrontCredentialIssuedDto>(`/tenants/${tenantId}/sites/${siteId}/storefront-credentials/${credentialId}/rotate`, input);
  return data;
}

export async function revokeStorefrontCredential(tenantId: string, siteId: string, credentialId: string): Promise<StorefrontCredentialDto> {
  const { data } = await api.post<StorefrontCredentialDto>(`/tenants/${tenantId}/sites/${siteId}/storefront-credentials/${credentialId}/revoke`, {});
  return data;
}

export async function acceptAdminAccess(input: { token: string; password: string }): Promise<{ ok: boolean; email: string; message: string }> {
  const { data } = await api.post<{ ok: boolean; email: string; message: string }>("/auth/accept-admin-access", input);
  return data;
}
