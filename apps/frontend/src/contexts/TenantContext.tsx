import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { TenantSummary } from "@unyx-commerce/shared-types";
import { useAuth } from "@/hooks/useAuth";
import { listTenants } from "@/modules/clientes/services/tenantService";

const ACTIVE_TENANT_KEY = "unyx_commerce_active_tenant";

export interface TenantContextValue {
  tenants: TenantSummary[];
  activeTenant: TenantSummary | null;
  activeTenantId: string | null;
  loading: boolean;
  error: string | null;
  setActiveTenantId: (tenantId: string) => void;
  refreshTenants: () => Promise<void>;
}

export const TenantContext = createContext<TenantContextValue | null>(null);

export function TenantProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [activeTenantId, setActiveTenantIdState] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_TENANT_KEY)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshTenants = useCallback(async () => {
    if (!user) {
      setTenants([]);
      setActiveTenantIdState(null);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await listTenants();
      setTenants(data);

      if (user.role === "CLIENT_ADMIN") {
        const ownTenantId = user.tenantId ?? user.tenant?.id ?? null;
        setActiveTenantIdState(ownTenantId);
        if (ownTenantId) {
          localStorage.setItem(ACTIVE_TENANT_KEY, ownTenantId);
        } else {
          localStorage.removeItem(ACTIVE_TENANT_KEY);
        }
      } else {
        const stored = localStorage.getItem(ACTIVE_TENANT_KEY);
        const nextId = data.find((tenant) => tenant.id === stored)?.id ?? data[0]?.id ?? null;
        setActiveTenantIdState(nextId);
        if (nextId) {
          localStorage.setItem(ACTIVE_TENANT_KEY, nextId);
        } else {
          localStorage.removeItem(ACTIVE_TENANT_KEY);
        }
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

  const setActiveTenantId = useCallback(
    (tenantId: string) => {
      if (!user || user.role === "CLIENT_ADMIN") {
        if (user?.tenantId) setActiveTenantIdState(user.tenantId);
        return;
      }

      if (!tenants.some((tenant) => tenant.id === tenantId)) return;

      setActiveTenantIdState(tenantId);
      localStorage.setItem(ACTIVE_TENANT_KEY, tenantId);
    },
    [tenants, user]
  );

  const activeTenant = useMemo(
    () => tenants.find((tenant) => tenant.id === activeTenantId) ?? null,
    [activeTenantId, tenants]
  );

  const value = useMemo(
    () => ({
      tenants,
      activeTenant,
      activeTenantId,
      loading,
      error,
      setActiveTenantId,
      refreshTenants,
    }),
    [
      tenants,
      activeTenant,
      activeTenantId,
      loading,
      error,
      setActiveTenantId,
      refreshTenants,
    ]
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}
