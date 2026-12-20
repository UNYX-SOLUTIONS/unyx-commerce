import { api } from "@/config/api";
import type { TenantSummary } from "@unyx-commerce/shared-types";

export async function listTenants(): Promise<TenantSummary[]> {
  const { data } = await api.get<{ data: TenantSummary[] }>("/tenants");
  return data.data;
}

export async function getTenant(tenantId: string): Promise<TenantSummary> {
  const { data } = await api.get<TenantSummary>(`/tenants/${tenantId}`);
  return data;
}
