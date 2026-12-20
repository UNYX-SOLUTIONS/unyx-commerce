import { useNavigate } from "react-router-dom";
import type { TenantSummary } from "@unyx-commerce/shared-types";
import { ActionButton, DataTable, StatusBadge, type DataTableColumn } from "@/components/common";
import {
  TENANT_STATUS_LABELS,
  formatDateTime,
} from "@/modules/comun/utils/labels";

export interface TenantsTableProps {
  tenants: TenantSummary[];
  emptyMessage?: string;
}

export default function TenantsTable({
  tenants,
  emptyMessage = "No hay clientes para mostrar.",
}: TenantsTableProps) {
  const navigate = useNavigate();

  const headers: Array<DataTableColumn<TenantSummary> | string> = [
    {
      key: "name",
      label: "Cliente",
      render: (tenant) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
            {tenant.name}
          </p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-blue-600 dark:text-blue-400">
            {tenant.slug}
          </p>
        </div>
      ),
    },
    {
      key: "sites",
      label: "Sitios web",
      render: (tenant) => (
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {tenant.sites.length}
          </p>
          <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
            {tenant.sites.length
              ? tenant.sites
                  .map((site) => site.domain || site.name)
                  .join(", ")
              : "Sin sitios"}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      label: "Estado",
      render: (tenant) => (
        <StatusBadge status={TENANT_STATUS_LABELS[tenant.status]} />
      ),
    },
    {
      key: "usersCount",
      label: "Administradores",
      render: (tenant) => (
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {tenant.usersCount}
        </span>
      ),
    },
    {
      key: "updatedAt",
      label: "Actualizado",
      render: (tenant) => (
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {formatDateTime(tenant.updatedAt)}
        </span>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      render: (tenant) => (
        <ActionButton
          label="Ver dashboard"
          size="sm"
          onClick={() => navigate(`/clientes/${tenant.id}`)}
        />
      ),
    },
  ];

  return <DataTable headers={headers} rows={tenants} getRowKey={(tenant) => tenant.id} emptyMessage={emptyMessage} />;
}
