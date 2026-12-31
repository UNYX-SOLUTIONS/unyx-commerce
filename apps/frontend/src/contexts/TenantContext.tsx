import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { TenantSite, TenantSummary } from "@unyx-commerce/shared-types";
import { useAuth } from "@/hooks/useAuth";
import { listTenants } from "@/modules/clientes/services/tenantService";

const ACTIVE_TENANT_KEY = "unyx_commerce_active_tenant";
const ACTIVE_SITE_KEY = "unyx_commerce_active_site";

export interface TenantContextValue {
  tenants: TenantSummary[];
  activeTenant: TenantSummary | null;
  activeTenantId: string | null;
  activeSite: TenantSite | null;
  activeSiteId: string | null;
  loading: boolean;
  error: string | null;
  setActiveTenantId: (tenantId: string) => void;
  setActiveSiteId: (siteId: string) => void;
  activateTenantSite: (tenantId: string, siteId: string | null) => void;
  refreshTenants: () => Promise<void>;
}

export const TenantContext = createContext<TenantContextValue | null>(null);

function pickSiteId(tenant: TenantSummary | undefined, storedSiteId: string | null) {
  if (!tenant) return null;
  const stored = storedSiteId ? tenant.sites.find((site) => site.id === storedSiteId) : undefined;
  return stored?.id ?? tenant.sites[0]?.id ?? null;
}

export function TenantProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [activeTenantId, setActiveTenantIdState] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_TENANT_KEY)
  );
  const [activeSiteId, setActiveSiteIdState] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_SITE_KEY)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshTenants = useCallback(async () => {
    if (!user) {
      setTenants([]);
      setActiveTenantIdState(null);
      setActiveSiteIdState(null);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await listTenants();
      setTenants(data);

      const storedTenantId = localStorage.getItem(ACTIVE_TENANT_KEY);
      const storedSiteId = localStorage.getItem(ACTIVE_SITE_KEY);

      let nextTenantId: string | null;
      if (user.role === "CLIENT_ADMIN") {
        nextTenantId = user.tenantId ?? user.tenant?.id ?? data[0]?.id ?? null;
      } else {
        nextTenantId =
          data.find((tenant) => tenant.id === storedTenantId)?.id ?? data[0]?.id ?? null;
      }

      const nextTenant = data.find((tenant) => tenant.id === nextTenantId);
      const nextSiteId = pickSiteId(nextTenant, storedSiteId);

      setActiveTenantIdState(nextTenantId);
      setActiveSiteIdState(nextSiteId);

      if (nextTenantId) {
        localStorage.setItem(ACTIVE_TENANT_KEY, nextTenantId);
      } else {
        localStorage.removeItem(ACTIVE_TENANT_KEY);
      }
      if (nextSiteId) {
        localStorage.setItem(ACTIVE_SITE_KEY, nextSiteId);
      } else {
        localStorage.removeItem(ACTIVE_SITE_KEY);
      }
    } catch {
      setError("No fue posible cargar los clientes administrados.");
      setTenants([]);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void refreshTenants();
  }, [refreshTenants]);

  const activeTenant = useMemo(
    () => tenants.find((tenant) => tenant.id === activeTenantId) ?? null,
    [activeTenantId, tenants]
  );

  const activeSite = useMemo(
    () => activeTenant?.sites.find((site) => site.id === activeSiteId) ?? null,
    [activeSiteId, activeTenant]
  );

  const setActiveTenantId = useCallback(
    (tenantId: string) => {
      if (!user || user.role === "CLIENT_ADMIN") {
        if (user?.tenantId) setActiveTenantIdState(user.tenantId);
        return;
      }

      const tenant = tenants.find((item) => item.id === tenantId);
      if (!tenant) return;

      const storedSiteId = localStorage.getItem(ACTIVE_SITE_KEY);
      const nextSiteId = pickSiteId(tenant, storedSiteId);

      setActiveTenantIdState(tenantId);
      setActiveSiteIdState(nextSiteId);
      localStorage.setItem(ACTIVE_TENANT_KEY, tenantId);

      if (nextSiteId) {
        localStorage.setItem(ACTIVE_SITE_KEY, nextSiteId);
      } else {
        localStorage.removeItem(ACTIVE_SITE_KEY);
      }
    },
    [tenants, user]
  );

  const setActiveSiteId = useCallback(
    (siteId: string) => {
      if (!activeTenant?.sites.some((site) => site.id === siteId)) return;
      setActiveSiteIdState(siteId);
      localStorage.setItem(ACTIVE_SITE_KEY, siteId);
    },
    [activeTenant]
  );

  const activateTenantSite = useCallback((tenantId: string, siteId: string | null) => {
    setActiveTenantIdState(tenantId);
    setActiveSiteIdState(siteId);
    localStorage.setItem(ACTIVE_TENANT_KEY, tenantId);
    if (siteId) localStorage.setItem(ACTIVE_SITE_KEY, siteId);
    else localStorage.removeItem(ACTIVE_SITE_KEY);
  }, []);

  const value = useMemo(
    () => ({
      tenants,
      activeTenant,
      activeTenantId,
      activeSite,
      activeSiteId,
      loading,
      error,
      setActiveTenantId,
      setActiveSiteId,
      activateTenantSite,
      refreshTenants,
    }),
    [
      tenants,
      activeTenant,
      activeTenantId,
      activeSite,
      activeSiteId,
      loading,
      error,
      setActiveTenantId,
      setActiveSiteId,
      activateTenantSite,
      refreshTenants,
    ]
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}
