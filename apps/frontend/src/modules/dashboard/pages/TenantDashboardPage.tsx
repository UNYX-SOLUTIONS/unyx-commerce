import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Building2,
  Clock,
  Globe,
  ListChecks,
  Users,
} from "lucide-react";

import PageHeader from "@/components/common/PageHeader";
import SummaryCard from "@/components/common/SummaryCard";
import Card from "@/components/common/Card";
import DataTable, { type DataTableColumn } from "@/components/common/DataTable";
import EmptyState from "@/components/common/EmptyState";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import StatusBadge from "@/components/common/StatusBadge";
import { useAuth } from "@/hooks/useAuth";
import { useTenant } from "@/hooks/useTenant";
import { getTenantDashboard } from "@/modules/dashboard/services/dashboardService";
import {
  TENANT_STATUS_LABELS,
  formatDateTime,
} from "@/modules/comun/utils/labels";
import { getApiErrorMessage } from "@/utils/apiError";
import type { PlatformModule, TenantDashboard } from "@unyx-commerce/shared-types";

export default function TenantDashboardPage() {
  const { tenantId: routeTenantId } = useParams<{ tenantId: string }>();
  const { user } = useAuth();
  const { activeTenantId } = useTenant();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const [dashboard, setDashboard] = useState<TenantDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const tenantId = isSuperAdmin
    ? routeTenantId ?? activeTenantId ?? undefined
    : undefined;

  useEffect(() => {
    let active = true;

    async function load() {
      if (isSuperAdmin && !tenantId) {
        setError("Selecciona un cliente para visualizar su dashboard.");
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError("");
        const data = await getTenantDashboard(tenantId);
        if (active) setDashboard(data);
      } catch (loadError) {
        if (active) {
          setDashboard(null);
          setError(
            getApiErrorMessage(
              loadError,
              "No fue posible cargar la información del cliente."
            )
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [isSuperAdmin, tenantId]);

  if (loading) {
    return (
      <div className="w-full space-y-6">
        <PageHeader title="Dashboard del cliente" description="Cargando información del cliente..." />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div
              key={index}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="flex justify-center py-8">
          <LoadingSpinner size="md" />
        </div>
      </div>
    );
  }

  if (error || !dashboard) {
    return (
      <div className="w-full space-y-6">
        <PageHeader
          title="Dashboard del cliente"
          description="Información individual del cliente en UNYX Commerce"
        />
        <InfoBadge variant="error">
          {error || "No fue posible cargar la información del cliente."}
        </InfoBadge>
        {isSuperAdmin && (
          <Link
            to="/clientes"
            className="inline-flex rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Volver a clientes
          </Link>
        )}
      </div>
    );
  }

  const { tenant, modules } = dashboard;
  const activeSites = tenant.sites.filter((site) => site.status === "ACTIVE").length;

  const moduleHeaders: Array<DataTableColumn<PlatformModule> | string> = [
    {
      key: "label",
      label: "Módulo",
      render: (module) => (
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {module.label}
        </span>
      ),
    },
    {
      key: "group",
      label: "Grupo",
      render: (module) => (
        <span className="text-slate-600 dark:text-slate-400">{module.group}</span>
      ),
    },
    {
      key: "status",
      label: "Estado",
      render: () => <StatusBadge status="Pendiente" />,
    },
    {
      key: "route",
      label: "Estructura",
      render: (module) => (
        <Link
          to={module.route}
          className="text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 dark:text-blue-400"
        >
          Abrir estructura
        </Link>
      ),
    },
  ];

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title={tenant.name}
        subtitle="Dashboard individual del cliente · UNYX Commerce"
        action={
          isSuperAdmin ? (
            <Link
              to="/clientes"
              className="inline-flex rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Volver a clientes
            </Link>
          ) : undefined
        }
      />

      <InfoBadge variant="info">
        Indicadores reales del cliente. Los ingresos Sandbox se muestran separados de operaciones reales y las reservas pendientes de pago no se contabilizan como ingresos.
      </InfoBadge>

      {dashboard.bookings && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Indicadores de reservas</h2>
            <Link to="/reservas/calendario" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">Abrir calendario</Link>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            {[
              { label: "Hoy", value: dashboard.bookings.indicators.today },
              { label: "Próximas", value: dashboard.bookings.indicators.upcoming },
              { label: "Pendientes de pago", value: dashboard.bookings.indicators.pendingPayment },
              { label: "Confirmadas", value: dashboard.bookings.indicators.confirmed },
              { label: "Completadas", value: dashboard.bookings.indicators.completed },
              { label: "Canceladas", value: dashboard.bookings.indicators.cancelled },
              { label: "No asistidas", value: dashboard.bookings.indicators.noShow },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">{item.value}</p>
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card hover={false} className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Tiempo de ocupación (próximos 30 días)</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{dashboard.bookings.indicators.occupancyMinutesNext30Days} min</p>
            </Card>
            <Card hover={false} className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Ingresos cobrados Sandbox (pruebas)</p>
              <p className="mt-1 font-display text-2xl font-bold text-amber-700 dark:text-amber-300">${(dashboard.bookings.revenue.sandboxPaidCents / 100).toFixed(2)}</p>
            </Card>
            <Card hover={false} className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Ingresos cobrados reales</p>
              <p className="mt-1 font-display text-2xl font-bold text-emerald-700 dark:text-emerald-300">${(dashboard.bookings.revenue.realOperationsPaidCents / 100).toFixed(2)}</p>
            </Card>
          </div>
          {dashboard.bookings.byService.length > 0 && (
            <Card hover={false} className="p-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Reservas por servicio</p>
              <div className="flex flex-wrap gap-2">
                {dashboard.bookings.byService.map((row) => <span key={row.serviceId} className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">{row.serviceName}: {row.count}</span>)}
              </div>
            </Card>
          )}
        </section>
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          title="Estado del cliente"
          value={<StatusBadge status={TENANT_STATUS_LABELS[tenant.status]} />}
          hint={`Identificador: ${tenant.slug}`}
          icon={<Building2 className="h-4 w-4" aria-hidden="true" />}
          color="blue"
        />
        <SummaryCard
          title="Sitios web"
          value={tenant.sites.length}
          hint={`${activeSites} sitio(s) activo(s)`}
          icon={<Globe className="h-4 w-4" aria-hidden="true" />}
          color="green"
        />
        <SummaryCard
          title="Administradores"
          value={tenant.usersCount}
          hint="Usuarios con acceso a este cliente"
          icon={<Users className="h-4 w-4" aria-hidden="true" />}
          color="blue"
        />
        <SummaryCard
          title="Módulos pendientes"
          value={modules.length}
          hint="Se habilitarán en siguientes fases"
          icon={<ListChecks className="h-4 w-4" aria-hidden="true" />}
          color="orange"
        />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card hover={false} className="p-5">
          <h2 className="mb-1 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Datos del cliente
          </h2>
          <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
            Información registrada en UNYX Commerce.
          </p>

          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 dark:bg-slate-800/60">
              <dt className="text-slate-600 dark:text-slate-400">Nombre</dt>
              <dd className="font-semibold text-slate-900 dark:text-slate-100">
                {tenant.name}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 dark:bg-slate-800/60">
              <dt className="text-slate-600 dark:text-slate-400">Slug</dt>
              <dd className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                {tenant.slug}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 dark:bg-slate-800/60">
              <dt className="text-slate-600 dark:text-slate-400">Contacto</dt>
              <dd className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {tenant.contactEmail || "Sin correo registrado"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 dark:bg-slate-800/60">
              <dt className="text-slate-600 dark:text-slate-400">Registrado</dt>
              <dd className="font-semibold text-slate-900 dark:text-slate-100">
                {formatDateTime(tenant.createdAt)}
              </dd>
            </div>
          </dl>
        </Card>

        <Card hover={false} className="p-5 lg:col-span-2">
          <h2 className="mb-1 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Sitios web del cliente
          </h2>
          <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
            Sitios asociados a este cliente. La administración de contenido se
            habilitará en el módulo Sitio web.
          </p>

          {tenant.sites.length === 0 ? (
            <EmptyState
              icon={<Globe className="h-10 w-10 text-slate-300" aria-hidden="true" />}
              title="Sin sitios registrados"
              description="Este cliente todavía no tiene sitios web asociados."
            />
          ) : (
            <ul className="space-y-3">
              {tenant.sites.map((site) => (
                <li
                  key={site.id}
                  className="flex flex-col gap-2 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {site.name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {site.domain || "Dominio pendiente de configurar"}
                    </p>
                  </div>
                  <StatusBadge
                    status={site.status === "ACTIVE" ? "Activo" : "Pendiente"}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card hover={false}>
        <div className="border-b border-slate-100 p-5 dark:border-slate-800">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            <Clock className="h-4 w-4 text-amber-500" aria-hidden="true" />
            Módulos pendientes de implementación
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Estas secciones ya tienen una estructura de navegación base, pero no
            ejecutan operaciones reales ni almacenan información todavía.
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <DataTable
            headers={moduleHeaders}
            rows={modules}
            getRowKey={(module) => module.key}
            emptyMessage="No hay módulos pendientes registrados."
          />
        </div>
      </Card>
    </div>
  );
}
