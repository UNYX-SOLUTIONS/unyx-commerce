import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, Building2, CheckCircle2, CircleDashed, Globe, MinusCircle, RefreshCw, ArrowRight, ListChecks } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import ActionButton from "@/components/common/ActionButton";
import EmptyState from "@/components/common/EmptyState";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import InfoBadge from "@/components/common/InfoBadge";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { useTenant } from "@/hooks/useTenant";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { getSetupChecklist, type ChecklistItem, type ChecklistStatus, type SetupChecklistResponse } from "../services/setupService";

const STATUS_LABELS: Record<ChecklistStatus, string> = {
  COMPLETED: "Completado",
  PENDING: "Pendiente",
  ATTENTION: "Requiere atención",
  NOT_APPLICABLE: "No aplica",
};
const STATUS_STYLES: Record<ChecklistStatus, string> = {
  COMPLETED: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  PENDING: "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  ATTENTION: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200",
  NOT_APPLICABLE: "border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500",
};
const MODEL_LABELS: Record<string, string> = {
  DIGITAL_STORE: "Tienda digital",
  PHYSICAL_STORE: "Tienda física",
  SERVICES: "Negocio de servicios",
  BOOKINGS: "Negocio de reservas",
  MIXED: "Modelo mixto",
  GENERAL: "General",
};

function StatusIcon({ status }: { status: ChecklistStatus }) {
  if (status === "COMPLETED") return <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  if (status === "ATTENTION") return <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />;
  if (status === "NOT_APPLICABLE") return <MinusCircle className="h-4 w-4 text-slate-400" aria-hidden="true" />;
  return <CircleDashed className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />;
}

export default function SetupAssistantPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const { tenants, activeTenant, loading: tenantLoading, error: tenantError } = useTenant();
  const navigate = useNavigate();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showError } = useToast();
  const [data, setData] = useState<SetupChecklistResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"ALL" | ChecklistStatus>("ALL");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true); setError("");
      setData(await getSetupChecklist(scope));
    } catch (loadError) {
      const message = getApiErrorMessage(loadError, "No fue posible calcular el asistente de configuración.");
      setError(message);
      showError(message);
    } finally { setLoading(false); }
  }, [ready, scope, showError]);
  useEffect(() => { void load(); }, [load]);

  if (tenantLoading && tenants.length === 0) {
    return <div className="space-y-4"><PageHeader title="Asistente de configuración" subtitle="Cargando clientes y sitios..." /><SkeletonLoader count={5} /></div>;
  }

  if (tenants.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Asistente de configuración" subtitle="A. Incorporación de un nuevo cliente y sitio. Cuando existan clientes podrás continuar con B. Configuración funcional de un sitio existente." />
        {tenantError && <InfoBadge variant="error">{tenantError}</InfoBadge>}
        <Card hover={false}>
          <EmptyState
            icon={<Building2 className="h-10 w-10 text-slate-300" />}
            title="Todavía no hay clientes"
            description="Para configurar un sitio primero debes crear un cliente y su sitio web. El asistente de 17 controles se abrirá automáticamente al crear el sitio."
            action={<ActionButton onClick={() => navigate("/clientes?nuevo=1")}>Crear primer cliente</ActionButton>}
          />
        </Card>
      </div>
    );
  }

  if (activeTenant && activeTenant.sites.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Asistente de configuración" subtitle="B. Configuración funcional de un sitio existente. Aún no hay sitios para el cliente seleccionado." />
        <Card hover={false}>
          <EmptyState
            icon={<Globe className="h-10 w-10 text-slate-300" />}
            title={`${activeTenant.name} aún no tiene sitios web`}
            description="Crea el primer sitio del cliente con su perfil modular. Al guardarlo se seleccionará automáticamente y volverás a este asistente con los 17 controles reales."
            action={<ActionButton onClick={() => navigate(`/clientes/${activeTenant.id}/gestion?nuevoSitio=1`)}>Crear primer sitio</ActionButton>}
          />
        </Card>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="space-y-6">
        <PageHeader title="Asistente de configuración" subtitle="B. Configuración funcional de un sitio existente." />
        <Card hover={false}>
          <EmptyState
            icon={<Globe className="h-10 w-10 text-slate-300" />}
            title="Selecciona un cliente y sitio web"
            description="Usa el selector superior para elegir el sitio que deseas configurar, o créalo desde la gestión del cliente."
            action={<ActionButton onClick={() => navigate("/clientes")}>Gestionar clientes</ActionButton>}
          />
        </Card>
      </div>
    );
  }

  const items = (data?.items ?? []).filter((item) => filter === "ALL" || item.status === filter);
  const grouped = items.reduce<Record<string, ChecklistItem[]>>((acc, item) => {
    acc[item.group] = [...(acc[item.group] ?? []), item];
    return acc;
  }, {});
  const groups = ["Configuración", "Sitio web", "Comercio", "Reservas", "Gestión"].filter((group) => grouped[group]?.length);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Asistente de configuración"
        subtitle="B. Configuración funcional del sitio existente: 17 controles calculados con datos reales del entorno. Los módulos deshabilitados se muestran como no aplicables."
        action={<ActionButton variant="secondary" onClick={() => void load()} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Recalcular</ActionButton>}
      />

      <InfoBadge variant="info">
        Crear un cliente o un sitio es una incorporación (A) y se realiza desde Clientes. Este asistente es la configuración funcional (B) del sitio seleccionado, con permisos y validaciones reales de backend.
      </InfoBadge>

      {error && <InfoBadge variant="error">{error}</InfoBadge>}

      {loading && !data ? <SkeletonLoader count={6} /> : !data ? (
        <EmptyState title="Sin datos de configuración" description="No fue posible calcular el estado del sitio." />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card hover={false} className="p-5 lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Cliente / sitio</p>
                  <h2 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-slate-100">{data.tenant.name} · {data.site.name}</h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{data.site.domain ?? "Sin dominio configurado"} · {data.site.status} · {data.site.timezone}</p>
                  {data.modules && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Perfil modular: {MODEL_LABELS[data.modules.profile] ?? data.modules.profile} · {Object.values(data.modules.modules).filter(Boolean).length} módulo(s) habilitado(s)</p>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {data.businessModels.map((model) => <span key={model} className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300">{MODEL_LABELS[model] ?? model}</span>)}
                  <Link to="/clientes" className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300">Gestionar módulos del sitio</Link>
                </div>
              </div>
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300"><span>Avance de configuración</span><span>{data.summary.completionPct}% · {data.summary.completed} de {data.summary.totalApplicable} aplicables</span></div>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className={`h-full rounded-full transition-all ${data.summary.overallStatus === "COMPLETED" ? "bg-emerald-500" : data.summary.attention > 0 ? "bg-amber-500" : "bg-blue-500"}`} style={{ width: `${data.summary.completionPct}%` }} /></div>
              </div>
            </Card>
            <Card hover={false} className="p-5">
              <div className="flex items-center gap-2"><ListChecks className="h-4 w-4 text-slate-500" /><p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Estado general</p></div>
              <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{STATUS_LABELS[data.summary.overallStatus]}</p>
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 dark:border-emerald-500/30 dark:bg-emerald-500/10"><p className="font-bold text-emerald-700 dark:text-emerald-300">{data.summary.completed}</p><p className="text-emerald-700/80 dark:text-emerald-300/80">Completados</p></div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 dark:border-amber-500/30 dark:bg-amber-500/10"><p className="font-bold text-amber-800 dark:text-amber-200">{data.summary.attention}</p><p className="text-amber-800/80 dark:text-amber-200/80">Requieren atención</p></div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800"><p className="font-bold text-slate-700 dark:text-slate-200">{data.summary.pending}</p><p className="text-slate-500 dark:text-slate-400">Pendientes</p></div>
                <div className="rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900"><p className="font-bold text-slate-500">{data.summary.notApplicable}</p><p className="text-slate-400">No aplican</p></div>
              </div>
            </Card>
          </div>

          <div className="flex flex-wrap gap-2">
            {(["ALL", "ATTENTION", "PENDING", "COMPLETED", "NOT_APPLICABLE"] as const).map((status) => (
              <button key={status} type="button" onClick={() => setFilter(status)} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${filter === status ? "border-[#390c0e] bg-[#390c0e] text-white dark:border-amber-300 dark:bg-amber-300 dark:text-slate-900" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
                {status === "ALL" ? "Todos" : STATUS_LABELS[status]}
              </button>
            ))}
          </div>

          {groups.length === 0 ? <EmptyState title="Sin elementos para este filtro" description="Cambia el filtro de estado para ver el checklist completo." /> : (
            <div className="space-y-5">
              {groups.map((group) => (
                <section key={group}>
                  <h2 className="mb-2 font-display text-base font-bold text-slate-900 dark:text-slate-100">{group}</h2>
                  <div className="grid gap-3 md:grid-cols-2">
                    {grouped[group]!.map((item) => (
                      <article key={item.key} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2"><span className="mt-0.5"><StatusIcon status={item.status} /></span><div><h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{item.label}</h3><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{item.description}</p></div></div>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${STATUS_STYLES[item.status]}`}>{STATUS_LABELS[item.status]}</span>
                          </div>
                          <p className={`mt-3 rounded-lg border px-3 py-2 text-xs ${STATUS_STYLES[item.status]}`}>{item.detail}</p>
                        </div>
                        <div className="mt-3 flex justify-end">
                          {item.status !== "NOT_APPLICABLE" ? <Link to={item.route} className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">Ir al módulo <ArrowRight className="h-3.5 w-3.5" /></Link> : <span className="text-[11px] text-slate-400">No requiere configuración para este modelo</span>}
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
