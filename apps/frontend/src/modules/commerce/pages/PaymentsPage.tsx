import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, Settings, ShieldCheck } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import DataTable from "@/components/common/DataTable";
import StatusBadge from "@/components/common/StatusBadge";
import Modal from "@/components/common/Modal";
import ActionButton from "@/components/common/ActionButton";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import EmptyState from "@/components/common/EmptyState";
import InfoBadge from "@/components/common/InfoBadge";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { formatMoney } from "../utils/format";
import { getReconciliation, listPaymentConfigHistory, listPaymentProviders, listPayments, reconcilePayment, savePaymentConfig, testPaymentConfig, type PaymentListItem, type PaymentListResponse, type ProviderConfig, type ProvidersResponse } from "../services/paymentsService";

const STATUS_LABELS: Record<string, string> = { PENDING: "Pendiente", PROCESSING: "Procesando", AUTHORIZED: "Autorizado", PAID: "Pagado/Capturado", FAILED: "Fallido", CANCELLED: "Cancelado", EXPIRED: "Expirado", UNCERTAIN: "Incierto", PENDING_RECONCILIATION: "Pendiente de conciliación", PARTIALLY_REFUNDED: "Reembolso parcial", REFUNDED: "Reembolsado" };
type Tab = "transactions" | "methods" | "reconciliation";
const emptyConfig = { provider: "sandbox_local", displayName: "Sandbox local", environment: "SANDBOX", enabled: true, currencies: "USD", accountReference: "", priority: 0, credentials: '{"webhookSecret":"cambiar-por-secreto-sandbox-local"}' };

export default function PaymentsPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showSuccess, showError } = useToast();
  const [tab, setTab] = useState<Tab>("transactions");
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<PaymentListResponse | null>(null);
  const [providers, setProviders] = useState<ProvidersResponse | null>(null);
  const [recon, setRecon] = useState<Awaited<ReturnType<typeof getReconciliation>> | null>(null);
  const [search, setSearch] = useState(""); const [envFilter, setEnvFilter] = useState(""); const [statusFilter, setStatusFilter] = useState(""); const [sort, setSort] = useState("recent"); const [page, setPage] = useState(1);
  const [configModal, setConfigModal] = useState(false);
  const [editingConfig, setEditingConfig] = useState<ProviderConfig | null>(null);
  const [configForm, setConfigForm] = useState(emptyConfig);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<Array<{ id: string; action: string; changes: Record<string, unknown>; createdAt: string }>>([]);
  const [historyTitle, setHistoryTitle] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      const [pay, prov, rec] = await Promise.all([listPayments(scope, { search, environment: envFilter, status: statusFilter, sort, page, pageSize: 10 }), listPaymentProviders(scope), getReconciliation(scope)]);
      setPayments(pay); setProviders(prov); setRecon(rec);
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar el módulo de pagos.")); }
    finally { setLoading(false); }
  }, [ready, scope, search, envFilter, statusFilter, sort, page, showError]);
  useEffect(() => { void load(); }, [load]);

  const openConfig = (c?: ProviderConfig) => {
    setEditingConfig(c ?? null);
    setConfigForm(c ? { provider: c.provider, displayName: c.displayName, environment: c.environment, enabled: c.enabled, currencies: c.currencies.join(","), accountReference: c.accountReference ?? "", priority: c.priority, credentials: "" } : emptyConfig);
    setConfigModal(true);
  };
  const saveConfig = async () => {
    try {
      setSaving(true);
      let credentials: Record<string, unknown> | undefined;
      if (configForm.credentials.trim()) credentials = JSON.parse(configForm.credentials) as Record<string, unknown>;
      await savePaymentConfig(scope, { provider: configForm.provider, displayName: configForm.displayName, environment: configForm.environment, enabled: configForm.enabled, currencies: configForm.currencies.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean), accountReference: configForm.accountReference || null, priority: Number(configForm.priority), ...(credentials ? { credentials } : {}) }, editingConfig?.id);
      showSuccess("Configuración de pago guardada. Las credenciales se almacenan cifradas y no se devuelven completas.");
      setConfigModal(false); await load();
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible guardar la configuración de pago.")); }
    finally { setSaving(false); }
  };
  const testConfig = async (c: ProviderConfig) => { try { setBusyId(c.id); const r = await testPaymentConfig(scope, c.id); showSuccess(r.message); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible probar la conexión.")); } finally { setBusyId(null); } };
  const showHistory = async (c: ProviderConfig) => { try { setHistory(await listPaymentConfigHistory(scope, c.id)); setHistoryTitle(c.displayName); } catch (e) { showError(getApiErrorMessage(e, "No fue posible consultar el historial.")); } };
  const reconcile = async (p: PaymentListItem) => { try { setBusyId(p.id); const r = await reconcilePayment(scope, p.id); showSuccess(r.reconciled ? "Transacción revalidada y actualizada." : `Consulta registrada: ${r.result ?? "sin cambio"}`); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible conciliar la transacción.")); } finally { setBusyId(null); } };

  return (
    <div className="space-y-6">
      <PageHeader title="Pagos" subtitle="Motor centralizado de pagos (Sandbox local y Datafast). Los intentos de checkout sin pedido son auditables; producción bloqueada hasta autorización explícita." action={<ActionButton size="sm" variant="secondary" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" />Actualizar</ActionButton>} />
      <InfoBadge variant="warning">Entorno de pruebas: solo se muestran operaciones Sandbox. Los importes Sandbox no se suman a ventas reales de producción.</InfoBadge>
      <div className="flex gap-1 border-b border-slate-200 pb-2 dark:border-slate-800">
        {([{ id: "transactions", l: "Transacciones" }, { id: "methods", l: "Métodos de pago" }, { id: "reconciliation", l: "Conciliación" }] as Array<{ id: Tab; l: string }>).map((t) => <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-label={t.l} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === t.id ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>{t.l}</button>)}
      </div>

      {tab === "transactions" && <>
        {payments && <div className="grid gap-3 md:grid-cols-2">
          <Card hover={false} className="p-4"><h3 className="text-xs font-semibold uppercase text-slate-500">Indicadores Sandbox</h3><div className="mt-2 space-y-1 text-xs">{Object.entries(payments.indicators.sandbox).length === 0 ? <p className="text-slate-500">Sin operaciones Sandbox.</p> : Object.entries(payments.indicators.sandbox).map(([currency, v]) => <p key={currency}><strong>{currency}</strong> · Pendiente {formatMoney(v.pendingCents, currency)} · Autorizado {formatMoney(v.authorizedCents, currency)} · Capturado {formatMoney(v.capturedCents, currency)} · Conciliación {formatMoney(v.reconciliationCents, currency)}</p>)}</div></Card>
          <Card hover={false} className="p-4"><h3 className="text-xs font-semibold uppercase text-slate-500">Indicadores Producción (bloqueada)</h3><div className="mt-2 space-y-1 text-xs">{Object.entries(payments.indicators.production).length === 0 ? <p className="text-slate-500">Sin pagos reales registrados.</p> : Object.entries(payments.indicators.production).map(([currency, v]) => <p key={currency}><strong>{currency}</strong> · Cobrado {formatMoney(v.capturedCents, currency)}</p>)}</div></Card>
        </div>}
        <Card hover={false} className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap gap-2">
            <input aria-label="Buscar transacción" className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" placeholder="Buscar por ID, pedido, referencia o correo" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
            <select aria-label="Filtrar entorno" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={envFilter} onChange={(e) => { setEnvFilter(e.target.value); setPage(1); }}><option value="">Todos los entornos</option><option value="SANDBOX">Sandbox</option><option value="PRODUCTION">Producción</option></select>
            <select aria-label="Filtrar estado de pago" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}><option value="">Todos los estados</option>{Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select aria-label="Ordenar transacciones" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={sort} onChange={(e) => setSort(e.target.value)}><option value="recent">Recientes</option><option value="amount_desc">Importe mayor</option><option value="amount_asc">Importe menor</option></select>
          </div>
          {loading ? <SkeletonLoader count={4} /> : !payments || payments.data.length === 0 ? <EmptyState title="Sin transacciones" description="Los intentos de pago iniciados desde pedidos aparecerán aquí." /> : (
            <DataTable headers={[
              { key: "id", label: "ID", render: (p: PaymentListItem) => <Link to={`/comercio/pagos/${p.id}`} className="font-mono text-[11px] text-blue-600 hover:underline">{p.id.slice(0, 10)}…</Link> },
              { key: "order", label: "Pedido", render: (p: PaymentListItem) => p.orderId ? <Link to={`/comercio/pedidos/${p.orderId}`} className="text-blue-600 hover:underline">{p.orderNumber}</Link> : <span className="text-xs text-slate-500">Checkout sin pedido</span> },
              { key: "buyer", label: "Cliente", render: (p: PaymentListItem) => p.buyer?.email ?? "—" },
              { key: "provider", label: "Proveedor", render: (p: PaymentListItem) => p.provider },
              { key: "amount", label: "Importe", render: (p: PaymentListItem) => formatMoney(p.amountCents, p.currency) },
              { key: "status", label: "Estado", render: (p: PaymentListItem) => <StatusBadge status={STATUS_LABELS[p.status] ?? p.status} /> },
              { key: "environment", label: "Entorno", render: (p: PaymentListItem) => <StatusBadge status={p.environment} /> },
              { key: "createdAt", label: "Fecha", render: (p: PaymentListItem) => new Date(p.createdAt).toLocaleString() },
              { key: "externalReference", label: "Ref. externa", render: (p: PaymentListItem) => p.externalReference ?? "—" },
              { key: "actions", label: "Acciones", render: (p: PaymentListItem) => <Link to={`/comercio/pagos/${p.id}`}><ActionButton size="sm" variant="secondary">Ver detalle</ActionButton></Link> },
            ]} rows={payments.data} getRowKey={(p: PaymentListItem) => p.id} />
          )}
          {payments && <div className="flex items-center justify-between text-xs text-slate-500"><span>{payments.total} transacción(es) · Página {page}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border px-2 py-1 disabled:opacity-40">Anterior</button><button type="button" disabled={page * 10 >= payments.total} onClick={() => setPage((p) => p + 1)} className="rounded border px-2 py-1 disabled:opacity-40">Siguiente</button></div></div>}
        </Card>
      </>}

      {tab === "methods" && <div className="space-y-4">
        <div className="flex items-center justify-between"><p className="text-xs text-slate-500">Solo se muestran adaptadores implementados (Sandbox local y Datafast). La configuración técnica de conexiones externas se centraliza en Integraciones/Métodos de pago; producción permanece bloqueada hasta autorización explícita.</p><ActionButton size="sm" onClick={() => openConfig()}><Settings className="h-3.5 w-3.5" />Configurar método de pago</ActionButton></div>
        {providers && providers.providers.length === 0 && <InfoBadge variant="warning">El adaptador Sandbox local está deshabilitado (PAYMENTS_SANDBOX_ENABLED=false).</InfoBadge>}
        {loading ? <SkeletonLoader count={2} /> : !providers || providers.configs.length === 0 ? <EmptyState title="Sin métodos configurados" description="Configura el adaptador Sandbox local para pruebas internas." /> : providers.configs.map((c) => (
          <Card key={c.id} hover={false} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h3 className="font-display text-base font-bold">{c.displayName}</h3><p className="text-xs text-slate-500">{c.provider} · {c.environment} · Monedas: {c.currencies.join(", ")} · Prioridad {c.priority}</p><p className="mt-1 text-[11px] text-slate-500">Credenciales: {c.credentials.configured ? `configuradas (${c.credentials.fields.join(", ")})` : "no configuradas"} · Validación: {c.validatedAt ? new Date(c.validatedAt).toLocaleString() : "pendiente"}</p>{c.accountReference && <p className="text-[11px] text-slate-500">Cuenta comercial: {c.accountReference}</p>}</div>
              <div className="flex flex-wrap gap-2"><StatusBadge status={c.enabled ? "Habilitado" : "Deshabilitado"} /><ActionButton size="sm" variant="secondary" onClick={() => openConfig(c)}>Editar</ActionButton><ActionButton size="sm" variant="secondary" onClick={() => void testConfig(c)} disabled={busyId === c.id}><ShieldCheck className="h-3.5 w-3.5" />{busyId === c.id ? "Probando…" : "Probar conexión"}</ActionButton><ActionButton size="sm" variant="secondary" onClick={() => void showHistory(c)}>Historial</ActionButton></div>
            </div>
          </Card>
        ))}
        {historyTitle && <Card hover={false} className="p-5"><h3 className="mb-2 font-semibold">Historial de configuración · {historyTitle}</h3>{history.length === 0 ? <p className="text-xs text-slate-500">Sin cambios registrados.</p> : <ul className="space-y-1 text-xs">{history.map((h) => <li key={h.id}>{new Date(h.createdAt).toLocaleString()} · {h.action} · {JSON.stringify(h.changes)}</li>)}</ul>}</Card>}
      </div>}

      {tab === "reconciliation" && <div className="space-y-4">
        {loading ? <SkeletonLoader count={3} /> : !recon ? <EmptyState title="Sin datos" description="No se pudo cargar la conciliación." /> : <>
          <Card hover={false} className="p-5"><h3 className="mb-3 font-semibold">Transacciones pendientes / inciertas</h3>{recon.payments.length === 0 ? <p className="text-xs text-slate-500">Sin transacciones pendientes de conciliación.</p> : <DataTable headers={[
            { key: "order", label: "Pedido", render: (p: PaymentSummaryLike) => p.orderNumber },
            { key: "status", label: "Estado", render: (p: PaymentSummaryLike) => STATUS_LABELS[p.status] ?? p.status },
            { key: "amount", label: "Importe", render: (p: PaymentSummaryLike) => formatMoney(p.amountCents, p.currency) },
            { key: "environment", label: "Entorno", render: (p: PaymentSummaryLike) => p.environment },
            { key: "actions", label: "Acciones", render: (p: PaymentSummaryLike) => <ActionButton size="sm" variant="secondary" onClick={() => void reconcile(p as PaymentListItem)} disabled={busyId === p.id}>{busyId === p.id ? "Consultando…" : "Consultar proveedor"}</ActionButton> },
          ]} rows={recon.payments} getRowKey={(p: PaymentSummaryLike) => p.id} />}</Card>
          <Card hover={false} className="p-5"><h3 className="mb-3 font-semibold">Incidencias de conciliación</h3>{recon.reconciliations.length === 0 ? <p className="text-xs text-slate-500">Sin incidencias.</p> : <div className="space-y-2 text-xs">{recon.reconciliations.map((r) => <div key={r.id} className="rounded border p-2 dark:border-slate-800"><strong>{r.orderNumber}</strong> · {r.issueType} · {r.status} · {r.notes ?? ""} · Esperado {r.expectedAmountCents ?? "—"} {r.expectedCurrency ?? ""} / Confirmado {r.confirmedAmountCents ?? "—"} {r.confirmedCurrency ?? ""}</div>)}</div>}</Card>
          <Card hover={false} className="p-5"><h3 className="mb-3 font-semibold">Webhooks fallidos / rechazados</h3>{recon.failedWebhooks.length === 0 ? <p className="text-xs text-slate-500">Sin eventos fallidos.</p> : <div className="space-y-2 text-xs">{recon.failedWebhooks.map((w) => <div key={w.id} className="rounded border p-2 dark:border-slate-800">{new Date(w.receivedAt).toLocaleString()} · {w.provider}/{w.environment} · {w.status} · {w.error ?? ""}</div>)}</div>}</Card>
        </>}
      </div>}

      <Modal open={configModal} onClose={() => !saving && setConfigModal(false)} title={editingConfig ? "Editar método de pago" : "Configurar método de pago"} size="md">
        <div className="space-y-3 text-sm">
          <div><label className="text-xs font-semibold">Proveedor</label><select className="mt-1 w-full rounded-lg border p-2 dark:border-slate-800 dark:bg-slate-900" value={configForm.provider} onChange={(e) => setConfigForm({ ...configForm, provider: e.target.value })} disabled={Boolean(editingConfig)}>{providers?.providers.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>) ?? <option value="sandbox_local">Sandbox local</option>}</select></div>
          <div><label className="text-xs font-semibold">Nombre identificativo</label><input className="mt-1 w-full rounded-lg border p-2 dark:border-slate-800 dark:bg-slate-900" value={configForm.displayName} onChange={(e) => setConfigForm({ ...configForm, displayName: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-2"><div><label className="text-xs font-semibold">Entorno</label><select className="mt-1 w-full rounded-lg border p-2 dark:border-slate-800 dark:bg-slate-900" value={configForm.environment} onChange={(e) => setConfigForm({ ...configForm, environment: e.target.value })}><option value="SANDBOX">Sandbox</option><option value="PRODUCTION" disabled>Producción (bloqueada)</option></select></div><div><label className="text-xs font-semibold">Prioridad</label><input type="number" className="mt-1 w-full rounded-lg border p-2 dark:border-slate-800 dark:bg-slate-900" value={configForm.priority} onChange={(e) => setConfigForm({ ...configForm, priority: Number(e.target.value) })} /></div></div>
          <div><label className="text-xs font-semibold">Monedas admitidas (separadas por coma)</label><input className="mt-1 w-full rounded-lg border p-2 dark:border-slate-800 dark:bg-slate-900" value={configForm.currencies} onChange={(e) => setConfigForm({ ...configForm, currencies: e.target.value })} /></div>
          <div><label className="text-xs font-semibold">Referencia de cuenta comercial</label><input className="mt-1 w-full rounded-lg border p-2 dark:border-slate-800 dark:bg-slate-900" value={configForm.accountReference} onChange={(e) => setConfigForm({ ...configForm, accountReference: e.target.value })} /></div>
          <div><label className="text-xs font-semibold">Credenciales JSON {editingConfig ? "(vacío = conservar actuales; nunca se muestran)" : ""}</label><p className="mt-1 text-[11px] text-slate-500">Datafast requiere: entityId, bearerToken, merchantId, terminalId, shopperResultUrl (https) y opcionalmente baseUrl (https). Nunca ingreses PAN, CVV ni datos de tarjeta. La prueba de conexión Datafast valida campos localmente (el contrato no expone ping).</p><textarea rows={4} className="mt-1 w-full rounded-lg border p-2 font-mono text-xs dark:border-slate-800 dark:bg-slate-900" value={configForm.credentials} onChange={(e) => setConfigForm({ ...configForm, credentials: e.target.value })} /></div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={configForm.enabled} onChange={(e) => setConfigForm({ ...configForm, enabled: e.target.checked })} />Habilitado para operaciones Sandbox</label>
          <div className="flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setConfigModal(false)} disabled={saving}>Cancelar</ActionButton><ActionButton onClick={() => void saveConfig()} disabled={saving}>{saving ? "Guardando…" : "Guardar configuración"}</ActionButton></div>
        </div>
      </Modal>
    </div>
  );
}
type PaymentSummaryLike = import("../services/paymentsService").PaymentSummary;
