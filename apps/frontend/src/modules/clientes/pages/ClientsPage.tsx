import { useMemo, useState } from "react";
import { Building2, RefreshCw, Search } from "lucide-react";
import type { TenantStatus } from "@unyx-commerce/shared-types";

import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import ActionButton from "@/components/common/ActionButton";
import TenantsTable from "@/modules/clientes/components/TenantsTable";
import { useTenant } from "@/hooks/useTenant";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

export default function ClientsPage() {
  const { tenants, loading, error, refreshTenants } = useTenant();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"ALL" | TenantStatus>("ALL");

  const debouncedSearch = useDebouncedValue(search);
  const normalizedSearch = debouncedSearch.trim().toLowerCase();

  const filteredTenants = useMemo(() => {
    return tenants.filter((tenant) => {
      const matchesStatus = status === "ALL" || tenant.status === status;
      if (!matchesStatus) return false;
      if (!normalizedSearch) return true;

      const haystack = [
        tenant.name,
        tenant.slug,
        tenant.contactEmail || "",
        ...tenant.sites.map((site) => `${site.name} ${site.domain || ""}`),
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(normalizedSearch);
    });
  }, [normalizedSearch, status, tenants]);

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Clientes"
        description="Empresas y sitios web administrados desde UNYX Commerce"
        action={
          <ActionButton
            variant="secondary"
            size="sm"
            onClick={() => void refreshTenants()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Actualizar
          </ActionButton>
        }
      />

      <InfoBadge variant="info">
        El alta y edición de clientes se incorporará en una siguiente entrega.
        Por ahora esta vista permite consultar los clientes existentes y entrar a
        su dashboard individual.
      </InfoBadge>

      {error && <InfoBadge variant="error">{error}</InfoBadge>}

      <Card hover={false}>
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6 dark:border-slate-800 dark:bg-slate-950">
          <label className="relative w-full sm:max-w-sm">
            <span className="sr-only">Buscar cliente</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nombre, slug, sitio o correo..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
            />
          </label>

          <label className="w-full sm:w-48">
            <span className="sr-only">Filtrar por estado</span>
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value as "ALL" | TenantStatus)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="ALL">Todos los estados</option>
              <option value="ACTIVE">Activo</option>
              <option value="PENDING">Pendiente</option>
              <option value="SUSPENDED">Inactivo</option>
            </select>
          </label>
        </div>

        <div className="p-4 sm:p-5">
          {loading && tenants.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10">
              <LoadingSpinner size="md" />
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                Cargando clientes...
              </p>
            </div>
          ) : (
            <>
              <TenantsTable
                tenants={filteredTenants}
                emptyMessage={
                  tenants.length === 0
                    ? "Todavía no hay clientes registrados."
                    : "No hay clientes que coincidan con los filtros."
                }
              />
              <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                Mostrando <span className="font-bold">{filteredTenants.length}</span> de{" "}
                <span className="font-bold">{tenants.length}</span> cliente(s)
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
