import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, Globe, ListChecks, ShieldCheck } from "lucide-react";

import PageHeader from "@/components/common/PageHeader";
import SummaryCard from "@/components/common/SummaryCard";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import TenantsTable from "@/modules/clientes/components/TenantsTable";
import { getSuperAdminDashboard } from "@/modules/dashboard/services/dashboardService";
import { getApiErrorMessage } from "@/utils/apiError";
import type {
  SuperAdminDashboard as SuperAdminDashboardData,
} from "@unyx-commerce/shared-types";

export default function SuperAdminDashboard() {
  const navigate = useNavigate();
  const [data, setData] = useState<SuperAdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      setData(await getSuperAdminDashboard());
    } catch (loadError) {
      setError(
        getApiErrorMessage(loadError, "No fue posible cargar el resumen general.")
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="w-full space-y-6">
        <PageHeader
          title="Dashboard"
          description="Resumen general de UNYX Commerce"
        />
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

  if (error || !data) {
    return (
      <div className="w-full space-y-6">
        <PageHeader
          title="Dashboard"
          description="Resumen general de UNYX Commerce"
        />
        <InfoBadge variant="error">
          {error || "No fue posible cargar el resumen general."}
        </InfoBadge>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg bg-blue-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-600"
        >
          Reintentar
        </button>
      </div>
    );
  }

  const { stats, tenants } = data;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Dashboard"
        description="Resumen general de UNYX Commerce"
        action={
          <button
            type="button"
            onClick={() => navigate("/clientes")}
            className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-blue-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-600"
          >
            <Building2 className="h-4 w-4" aria-hidden="true" />
            Ver clientes
          </button>
        }
      />

      <InfoBadge variant="info">
        Plataforma SaaS multicliente consolidada: CMS, comercio, pagos Sandbox, entrega digital, reservas, notificaciones y asistente de configuración. El diagnóstico técnico está disponible para superadministradores en Sistema → Diagnóstico.
      </InfoBadge>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          title="Clientes administrados"
          value={stats.tenantsTotal}
          hint={`${stats.tenantsActive} activo(s)`}
          icon={<Building2 className="h-4 w-4" aria-hidden="true" />}
          color="blue"
        />
        <SummaryCard
          title="Sitios web"
          value={stats.sitesTotal}
          hint="Sitios registrados en la plataforma"
          icon={<Globe className="h-4 w-4" aria-hidden="true" />}
          color="green"
        />
        <SummaryCard
          title="Administradores de cliente"
          value={stats.clientAdminsTotal}
          hint="Usuarios con alcance por cliente"
          icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          color="orange"
        />
        <SummaryCard
          title="Módulos pendientes"
          value={stats.modulesPending}
          hint="Se habilitarán en las siguientes fases"
          icon={<ListChecks className="h-4 w-4" aria-hidden="true" />}
          color="blue"
        />
      </section>

      <Card hover={false}>
        <div className="flex flex-col gap-2 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Clientes recientes
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Empresas registradas y sus sitios web.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/clientes")}
            className="self-start text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 sm:self-auto dark:text-blue-400"
          >
            Ver todos
          </button>
        </div>

        <div className="p-4 sm:p-5">
          <TenantsTable
            tenants={tenants.slice(0, 5)}
            emptyMessage="Todavía no hay clientes registrados."
          />
        </div>
      </Card>
    </div>
  );
}
