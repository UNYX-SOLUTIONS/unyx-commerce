import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import DataTable from "@/components/common/DataTable";
import StatusBadge from "@/components/common/StatusBadge";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import EmptyState from "@/components/common/EmptyState";
import ActionButton from "@/components/common/ActionButton";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { listOrders, type OrderRow } from "../services/salesService";
import { formatMoney } from "../utils/format";

const STATUS: Record<string, string> = { PENDING_PAYMENT: "Pendiente de pago", CONFIRMED: "Confirmado", PROCESSING: "En proceso", COMPLETED: "Completado", CANCELLED: "Cancelado" };
const PAYMENT: Record<string, string> = { PENDING: "Pendiente", PROCESSING: "Procesando", PAID: "Pagado", FAILED: "Fallido", VOIDED: "Anulado", PARTIALLY_REFUNDED: "Reembolso parcial", REFUNDED: "Reembolsado" };
const FULFILLMENT: Record<string, string> = { PENDING: "Pendiente", PROCESSING: "En proceso", DELIVERED: "Entregado", FAILED: "Fallido", NOT_APPLICABLE: "No aplica" };
export { STATUS as ORDER_STATUS_LABELS, PAYMENT as PAYMENT_STATUS_LABELS, FULFILLMENT as FULFILLMENT_STATUS_LABELS };

export default function OrdersPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showError } = useToast();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [stats, setStats] = useState({ total: 0, PENDING_PAYMENT: 0, CONFIRMED: 0, PROCESSING: 0, COMPLETED: 0, CANCELLED: 0, totalPaidCents: 0 });
  const [search, setSearch] = useState(""); const [status, setStatus] = useState(""); const [paymentStatus, setPaymentStatus] = useState("");
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [sort, setSort] = useState("recent"); const [page, setPage] = useState(1); const [total, setTotal] = useState(0);

  const load = useCallback(async () => {
    if (!ready) return;
    try { setLoading(true); const res = await listOrders(scope, { search, status, paymentStatus, from: from ? new Date(from).toISOString() : "", to: to ? new Date(`${to}T23:59:59`).toISOString() : "", sort, page, pageSize: 10 }); setRows(res.data); setStats(res.stats); setTotal(res.total); }
    catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar los pedidos.")); }
    finally { setLoading(false); }
  }, [ready, scope, search, status, paymentStatus, from, to, sort, page, showError]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader title="Pedidos" subtitle="Pedidos reales del sitio. Los pedidos pendientes de pago no cuentan como ventas cobradas." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {[{ l: "Total", v: stats.total }, { l: "Pendientes de pago", v: stats.PENDING_PAYMENT }, { l: "Confirmados", v: stats.CONFIRMED }, { l: "En proceso", v: stats.PROCESSING }, { l: "Completados", v: stats.COMPLETED }, { l: "Cancelados", v: stats.CANCELLED }].map((s) => <Card key={s.l} hover={false} className="p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">{s.l}</p><p className="mt-1 text-2xl font-bold">{s.v}</p></Card>)}
      </div>
      <Card hover={false} className="p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">Total efectivamente cobrado (solo pagos reales registrados)</p><p className="mt-1 text-2xl font-bold">{formatMoney(stats.totalPaidCents, "USD")}</p></Card>
      <Card hover={false} className="space-y-4 p-4 sm:p-5">
        <div className="grid gap-2 md:grid-cols-7">
          <input aria-label="Buscar pedido" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900 md:col-span-2" placeholder="Buscar por número o correo" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select aria-label="Estado del pedido" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Todos los estados</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select aria-label="Estado de pago" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={paymentStatus} onChange={(e) => { setPaymentStatus(e.target.value); setPage(1); }}><option value="">Estado de pago</option>{Object.entries(PAYMENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input aria-label="Desde" type="date" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input aria-label="Hasta" type="date" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={to} onChange={(e) => setTo(e.target.value)} />
          <select aria-label="Ordenar pedidos" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={sort} onChange={(e) => setSort(e.target.value)}><option value="recent">Recientes</option><option value="total_desc">Total mayor</option><option value="total_asc">Total menor</option><option value="name">Número</option></select>
        </div>
        {loading ? <SkeletonLoader count={4} /> : rows.length === 0 ? <EmptyState title="Sin pedidos" description="Los pedidos generados desde la tienda aparecerán aquí." /> : (
          <DataTable headers={[
            { key: "orderNumber", label: "Pedido", render: (o: OrderRow) => <Link to={`/comercio/pedidos/${o.id}`} className="font-semibold text-blue-600 hover:underline">{o.orderNumber}</Link> },
            { key: "customer", label: "Cliente", render: (o: OrderRow) => o.customer.name || o.customer.email },
            { key: "createdAt", label: "Fecha", render: (o: OrderRow) => new Date(o.createdAt).toLocaleString() },
            { key: "itemCount", label: "Productos" },
            { key: "total", label: "Total", render: (o: OrderRow) => formatMoney(o.totalCents, o.currency) },
            { key: "status", label: "Pedido", render: (o: OrderRow) => <StatusBadge status={STATUS[o.status] ?? o.status} /> },
            { key: "paymentStatus", label: "Pago", render: (o: OrderRow) => PAYMENT[o.paymentStatus] ?? o.paymentStatus },
            { key: "fulfillmentStatus", label: "Entrega", render: (o: OrderRow) => FULFILLMENT[o.fulfillmentStatus] ?? o.fulfillmentStatus },
            { key: "actions", label: "Acciones", render: (o: OrderRow) => <Link to={`/comercio/pedidos/${o.id}`}><ActionButton size="sm" variant="secondary">Ver detalle</ActionButton></Link> },
          ]} rows={rows} getRowKey={(o: OrderRow) => o.id} />
        )}
        <div className="flex items-center justify-between text-xs text-slate-500"><span>{total} pedido(s) · Página {page}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border px-2 py-1 disabled:opacity-40">Anterior</button><button type="button" disabled={page * 10 >= total} onClick={() => setPage((p) => p + 1)} className="rounded border px-2 py-1 disabled:opacity-40">Siguiente</button></div></div>
      </Card>
    </div>
  );
}
