import { api } from "@/config/api";
import type {
  SuperAdminDashboard,
  TenantDashboard,
} from "@unyx-commerce/shared-types";

export async function getSuperAdminDashboard(): Promise<SuperAdminDashboard> {
  const { data } = await api.get<SuperAdminDashboard>("/dashboard/superadmin");
  return data;
}

export async function getTenantDashboard(tenantId?: string): Promise<TenantDashboard> {
  const { data } = await api.get<TenantDashboard>("/dashboard/tenant", {
    params: tenantId ? { tenantId } : undefined,
  });
  return data;
}
