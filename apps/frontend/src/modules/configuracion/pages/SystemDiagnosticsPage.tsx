import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Database, HardDrive, RefreshCw, Server, ShieldAlert, Clock, RefreshCcw } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import ActionButton from "@/components/common/ActionButton";
import EmptyState from "@/components/common/EmptyState";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import InfoBadge from "@/components/common/InfoBadge";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { getSuperAdminOverview, retryFailedWorkGlobal, type SuperAdminOverview } from "../services/systemService";

function statusTone(status: string) {
  if (["UP", "up", "ok"].includes(status)) return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300";
  if (["STALE", "degraded"].includes(status)) return "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200";
  return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300";
}
function countsLabel(counts: Record<string, number>) {
  const entries = Object.entries(counts);
  return entries.length ? entries.map(([key, value]) => `${key}: ${value}`).join(" · ") : "Sin registros";
}

export default function SystemDiagnosticsPage() {
  const { showError, showSuccess } = useToast();
  const [data, setData] = useState<SuperAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true); setError("");
      setData(await getSuperAdminOverview());
    } catch (e) {
      const message = getApiErrorMessage(e, "No fue posible cargar el diagnóstico del sistema.");
      setError(message); showError(message);
    } finally { setLoading(false); }
  }, [showError]);
  useEffect(() => { void load(); }, [load]);

  const retry = async (input: { outboxIds?: string[]; notificationJobIds?: string[] }) => {
    try {
      setRetrying(true);
      const result = await retryFailedWorkGlobal(input);
      showSuccess(`Reintentos encolados: ${result.outboxRetried} outbox y ${result.notificationJobsRetried} notificaciones en ${result.affectedScopes} sitio(s).`);
      await load();
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible reintentar los trabajos fallidos.")); }
    finally { setRetrying(false); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Diagnóstico del sistema"
        subtitle="Panel exclusivo de superadministradores: salud de API/base de datos/almacenamiento, worker, colas, incidencias de pago, entrega digital y reservas pendientes de resolución. No expone secretos."
        action={<ActionButton variant="secondary" onClick={() => void load()} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Actualizar</ActionButton>}
      />

      {error && <InfoBadge variant="error">{error}</InfoBadge>}
      {loading && !data ? <SkeletonLoader count={6} /> : !data ? <EmptyState title="Sin diagnóstico" description="No fue posible obtener el estado del sistema." /> : (
        <>
          {data.alerts.length > 0 ? (
            <div className="space-y-2">
              {data.alerts.map((alert) => (
                <div key={alert.code} className={`flex items-start gap-3 rounded-xl border p-4 ${alert.severity === "CRITICAL" ? "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200" : alert.severity === "WARNING" ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" : "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200"}`}>
                  {alert.severity === "CRITICAL" ? <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" /> : <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />}
                  <div className="flex-1"><p className="text-sm font-bold">{alert.title} {alert.count > 1 ? `· ${alert.count}` : ""}</p><p className="text-xs opacity-90">{alert.detail}</p></div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="h-5 w-5" />Sin alertas activas</div>
          )}

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Card hover={false} className="p-4">
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Entorno</p><Server className="h-4 w-4 text-slate-400" /></div>
              <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{data.environment.appEnv}</p>
              <p className="mt-1 text-xs text-slate-500">Node {data.environment.nodeEnv} · v{data.environment.version} · {data.environment.timezone}</p>
              <p className="mt-1 text-xs text-slate-500">Sandbox pagos: {data.environment.integrations.paymentsSandboxEnabled ? "activo (pruebas)" : "deshabilitado"} · Storage: {data.environment.integrations.storageProvider}</p>
            </Card>
            <Card hover={false} className="p-4">
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Base de datos</p><Database className="h-4 w-4 text-slate-400" /></div>
              <p className="mt-2"><span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold uppercase ${statusTone(data.database.status)}`}>{data.database.status}</span></p>
              <p className="mt-2 text-xs text-slate-500">Latencia {data.database.latencyMs} ms · {data.totals.tenants} cliente(s) · {data.totals.sites} sitio(s)</p>
            </Card>
            <Card hover={false} className="p-4">
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Worker</p><Activity className="h-4 w-4 text-slate-400" /></div>
              <p className="mt-2"><span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold uppercase ${statusTone(data.worker.status)}`}>{data.worker.status}</span></p>
              <p className="mt-2 text-xs text-slate-500">{data.worker.lastSeenAt ? `Último latido hace ${data.worker.ageSeconds}s (umbral ${data.worker.staleAfterSeconds}s)` : "Sin latido registrado"}</p>
              <p className="mt-1 text-[11px] text-slate-400">{data.worker.instance ?? "Instancia no registrada"}</p>
            </Card>
            <Card hover={false} className="p-4">
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Almacenamiento</p><HardDrive className="h-4 w-4 text-slate-400" /></div>
              <p className="mt-2"><span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold uppercase ${statusTone(data.storage.ok ? "UP" : "down")}`}>{data.storage.ok ? "UP" : "DOWN"}</span></p>
              <p className="mt-2 text-xs text-slate-500">{data.storage.provider} · {data.storage.detail ?? "Sin detalle"}</p>
              <p className="mt-1 text-[11px] text-slate-400">Públicos y privados separados · grants/tokens conservados</p>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card hover={false} className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Outbox</p><p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{countsLabel(data.queues.outbox.counts)}</p><p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Leases vencidos: {data.queues.outbox.staleLeases.length}</p></Card>
            <Card hover={false} className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Notificaciones</p><p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{countsLabel(data.queues.notifications.counts)}</p><p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Leases vencidos: {data.queues.notifications.staleLeases.length}</p></Card>
            <Card hover={false} className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Recordatorios y entrega digital</p><p className="mt-2 text-sm text-slate-700 dark:text-slate-300">Recordatorios: {countsLabel(data.queues.reminders.counts)}</p><p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Vencidos: {data.queues.reminders.overduePending} · Entrega: {countsLabel(data.queues.digitalFulfillment.counts)}</p></Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card hover={false} className="p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-base font-bold">Outbox fallidos</h2>{data.queues.outbox.failed.length > 0 && <ActionButton size="sm" variant="secondary" disabled={retrying} onClick={() => void retry({ outboxIds: data.queues.outbox.failed.map((row) => row.id) })}><RefreshCcw className="h-3.5 w-3.5" />Reintentar fallidos</ActionButton>}</div>
              {data.queues.outbox.failed.length === 0 ? <EmptyState title="Sin outbox fallidos" description="No hay eventos fallidos en la cola." /> : <div className="space-y-2">{data.queues.outbox.failed.map((row) => <div key={row.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"><p className="font-semibold text-slate-800 dark:text-slate-100">{row.tenantName} / {row.siteName} · {row.type}</p><p className="mt-1 text-slate-500">{row.attempts}/{row.maxAttempts} · {row.lastError ?? "Sin detalle"}</p><p className="mt-1 text-[10px] text-slate-400">{new Date(row.createdAt).toLocaleString("es-EC")}</p></div>)}</div>}
            </Card>
            <Card hover={false} className="p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-base font-bold">Notificaciones fallidas / inciertas</h2>{data.queues.notifications.failed.some((row) => row.status === "FAILED") && <ActionButton size="sm" variant="secondary" disabled={retrying} onClick={() => void retry({ notificationJobIds: data.queues.notifications.failed.filter((row) => row.status === "FAILED").map((row) => row.id) })}><RefreshCcw className="h-3.5 w-3.5" />Reintentar fallidas</ActionButton>}</div>
              {data.queues.notifications.failed.length === 0 ? <EmptyState title="Sin notificaciones fallidas" description="No hay envíos fallidos o inciertos." /> : <div className="space-y-2">{data.queues.notifications.failed.map((row) => <div key={row.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"><p className="font-semibold text-slate-800 dark:text-slate-100">{row.tenantName} / {row.siteName} · {row.event} · {row.status}</p><p className="mt-1 text-slate-500">{row.recipientEmailMasked} · {row.attempts}/{row.maxAttempts} · {row.lastError ?? "Sin detalle"}</p><p className="mt-1 text-[10px] text-slate-400">{new Date(row.updatedAt).toLocaleString("es-EC")}</p></div>)}</div>}
              <p className="mt-2 text-[11px] text-slate-400">Los trabajos UNCERTAIN no se reintentan automáticamente para evitar correos duplicados.</p>
            </Card>
            <Card hover={false} className="p-4 sm:p-5">
              <h2 className="mb-3 font-display text-base font-bold">Incidencias de pago</h2>
              {data.queues.paymentIncidents.items.length === 0 ? <EmptyState title="Sin incidencias de pago" description="No hay conciliaciones en estado INCIDENT." /> : <div className="space-y-2">{data.queues.paymentIncidents.items.map((row) => <div key={row.id} className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs dark:border-amber-500/30 dark:bg-amber-500/5"><p className="font-semibold text-amber-900 dark:text-amber-200">{row.tenantName} / {row.siteName} · {row.issueType}</p><p className="mt-1 text-amber-800 dark:text-amber-300">{row.notes ?? "Sin notas"}</p></div>)}</div>}
            </Card>
            <Card hover={false} className="p-4 sm:p-5">
              <h2 className="mb-3 font-display text-base font-bold">Reservas pendientes de resolución</h2>
              {data.queues.bookingsPendingResolution.items.length === 0 ? <EmptyState title="Sin reservas pendientes" description="No hay reservas en PENDING_RESOLUTION." /> : <div className="space-y-2">{data.queues.bookingsPendingResolution.items.map((row) => <div key={row.id} className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs dark:border-amber-500/30 dark:bg-amber-500/5"><p className="font-semibold text-amber-900 dark:text-amber-200">{row.tenantName} / {row.siteName} · {row.bookingNumber}</p><p className="mt-1 text-amber-800 dark:text-amber-300">{row.incidentReason ?? "Requiere revisión administrativa"}</p><p className="mt-1 text-[10px] text-amber-700/80 dark:text-amber-300/70"><Clock className="mr-1 inline h-3 w-3" />{new Date(row.startsAt).toLocaleString("es-EC")}</p></div>)}</div>}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
