import { useTenant } from "@/hooks/useTenant";

export function useCmsSite() {
  const { activeTenant, activeTenantId, activeSite, activeSiteId, loading } = useTenant();

  return {
    tenantId: activeTenantId,
    siteId: activeSiteId,
    tenant: activeTenant,
    site: activeSite,
    loading,
    ready: Boolean(activeTenantId && activeSiteId),
  };
}
