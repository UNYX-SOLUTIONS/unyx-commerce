import type { TenantSummary } from "@unyx-commerce/shared-types";
import { ActionButton, DataTable, StatusBadge, type DataTableColumn } from "@/components/common";
import { TENANT_STATUS_LABELS, formatDateTime } from "@/modules/comun/utils/labels";

export interface TenantsTableProps {
  tenants: TenantSummary[];
  emptyMessage?: string;
  onEdit?: (tenant: TenantSummary) => void;
  onManage?: (tenant: TenantSummary) => void;
  onToggleStatus?: (tenant: TenantSummary) => void;
  onViewDashboard?: (tenant: TenantSummary) => void;
}

export default function TenantsTable({
  tenants,
  emptyMessage = "No hay clientes para mostrar.",
  onEdit,
  onManage,
  onToggleStatus,
  onViewDashboard,
}: TenantsTableProps) {
  const headers: Array<DataTableColumn<TenantSummary> | string> = [
    {
      key: "name",
      label: "Cliente",
      render: (tenant) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{tenant.name}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-blue-600 dark:text-blue-400">{tenant.slug}</p>
          {tenant.legalName && <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{tenant.legalName}{tenant.taxId ? ` · ${tenant.taxId}` : ""}</p>}
        </div>
      ),
    },
    {
      key: "sites",
      label: "Sitios web",
      render: (tenant) => (
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 dark:text-slate-100">{tenant.sites.length}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
            {tenant.sites.length ? tenant.sites.map((site) => site.domain || site.name).join(", ") : "Sin sitios"}
          </p>
        </div>
      ),
    },
    {
      key: "admins",
      label: "Administradores",
      render: (tenant) => <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tenant.adminsCount ?? tenant.usersCount}</span>,
    },
    {
      key: "status",
      label: "Estado",
      render: (tenant) => <StatusBadge status={TENANT_STATUS_LABELS[tenant.status]} />,
    },
    {
      key: "createdAt",
      label: "Creación",
      render: (tenant) => <span className="text-xs text-slate-500 dark:text-slate-400">{formatDateTime(tenant.createdAt)}</span>,
    },
    {
      key: "actions",
      label: "Acciones",
      render: (tenant) => (
        <div className="flex flex-wrap gap-1.5">
          {onManage && <ActionButton size="sm" onClick={() => onManage(tenant)}>Gestionar</ActionButton>}
          {onViewDashboard && <ActionButton size="sm" variant="secondary" onClick={() => onViewDashboard(tenant)}>Dashboard</ActionButton>}
          {onEdit && <ActionButton size="sm" variant="secondary" onClick={() => onEdit(tenant)}>Editar</ActionButton>}
          {onToggleStatus && (
            <ActionButton size="sm" variant={tenant.status === "ACTIVE" ? "danger" : "success"} onClick={() => onToggleStatus(tenant)}>
              {tenant.status === "ACTIVE" ? "Suspender" : "Activar"}
            </ActionButton>
          )}
        </div>
      ),
    },
  ];

  return <DataTable headers={headers} rows={tenants} getRowKey={(tenant) => tenant.id} emptyMessage={emptyMessage} />;
}
