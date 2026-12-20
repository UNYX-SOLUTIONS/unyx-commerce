export type UserRole = "SUPER_ADMIN" | "CLIENT_ADMIN";

export type TenantStatus = "ACTIVE" | "PENDING" | "SUSPENDED";

export type SiteStatus = "ACTIVE" | "PENDING";

export interface TenantSite {
  id: string;
  name: string;
  domain: string | null;
  status: SiteStatus;
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  contactEmail: string | null;
  status: TenantStatus;
  sites: TenantSite[];
  usersCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  tenantId: string | null;
  tenant: Pick<TenantSummary, "id" | "name" | "slug"> | null;
}

export interface SuperAdminStats {
  tenantsTotal: number;
  tenantsActive: number;
  sitesTotal: number;
  clientAdminsTotal: number;
  modulesPending: number;
}

export interface SuperAdminDashboard {
  stats: SuperAdminStats;
  tenants: TenantSummary[];
}

export type ModuleImplementationStatus = "PENDING";

export interface PlatformModule {
  key: string;
  group: string;
  label: string;
  route: string;
  status: ModuleImplementationStatus;
}

export interface TenantDashboard {
  tenant: TenantSummary;
  modules: PlatformModule[];
  generatedAt: string;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
}
