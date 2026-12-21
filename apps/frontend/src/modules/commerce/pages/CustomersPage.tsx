import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import DataTable from "@/components/common/DataTable";
import Modal from "@/components/common/Modal";
import StatusBadge from "@/components/common/StatusBadge";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import EmptyState from "@/components/common/EmptyState";
import ActionButton from "@/components/common/ActionButton";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { getCustomer, listCustomers, type CustomerDetail, type CustomerRow } from "../services/salesService";
import { formatMoney } from "../utils/format";

const orderStatusLabel: Record<string, string> = { PENDING_PAYMENT: "Pendiente de pago", CONFIRMED: "Confirmado", PROCESSING: "En proceso", COMPLETED: "Completado", CANCELLED: "Cancelado" };
export default function CustomersPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showError } = useToast();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [stats, setStats] = useState({ total: 0, newCustomers: 0, withOrders: 0, recurring: 0 });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);

  const load = useCallback(async () => {
    if (!ready) return;
    try { setLoading(true); const res = await listCustomers(scope, { search, status, sort, page, pageSize: 10 }); setRows(res.data); setStats(res.stats); setTotal(res.total); }
    catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar los clientes.")); }
    finally { setLoading(false); }
  }, [ready, scope, search, status, sort, page, showError]);
  useEffect(() => { void load(); }, [load]);
  const openDetail = async (c: CustomerRow) => { try { setDetail(await getCustomer(scope, c.id)); setDetailOpen(true); } catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar el cliente.")); } };

  return (
    <div className="space-y-6">
      <PageHeader title="Clientes" subtitle="Compradores del sitio: invitados y cuentas de cliente, separados de usuarios administrativos." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[{ l: "Total", v: stats.total }, { l: "Nuevos (30 días)", v: stats.newCustomers }, { l: "Con pedidos", v: stats.withOrders }, { l: "Recurrentes (compras confirmadas)", v: stats.recurring }].map((s) => <Card key={s.l} hover={false} className="p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">{s.l}</p><p className="mt-1 text-2xl font-bold">{s.v}</p></Card>)}
      </div>
      <Card hover={false} className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap gap-2">
          <input aria-label="Buscar cliente" className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" placeholder="Buscar por nombre, correo o teléfono" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select aria-label="Filtrar estado" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Todos los estados</option><option value="GUEST">Invitado</option><option value="ACTIVE">Cuenta activa</option><option value="DISABLED">Deshabilitado</option></select>
          <select aria-label="Ordenar clientes" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={sort} onChange={(e) => setSort(e.target.value)}><option value="recent">Recientes</option><option value="name">Nombre</option></select>
        </div>
        {loading ? <SkeletonLoader count={4} /> : rows.length === 0 ? <EmptyState title="Sin clientes" description="Los clientes aparecerán aquí cuando generen pedidos o creen una cuenta." /> : (
          <DataTable headers={[
            { key: "name", label: "Nombre", render: (c: CustomerRow) => `${c.firstName} ${c.lastName}` },
            { key: "email", label: "Correo" }, { key: "phone", label: "Teléfono", render: (c: CustomerRow) => c.phone ?? "—" },
            { key: "createdAt", label: "Registro", render: (c: CustomerRow) => new Date(c.createdAt).toLocaleDateString() },
            { key: "ordersCount", label: "Pedidos" },
            { key: "totalPaidCents", label: "Total pagado", render: (c: CustomerRow) => formatMoney(c.totalPaidCents, "USD") },
            { key: "accountStatus", label: "Estado", render: (c: CustomerRow) => <StatusBadge status={c.accountStatus === "ACTIVE" ? "Activo" : c.accountStatus === "DISABLED" ? "Deshabilitado" : "Invitado"} /> },
            { key: "actions", label: "Acciones", render: (c: CustomerRow) => <ActionButton size="sm" variant="secondary" onClick={() => void openDetail(c)}>Ver detalle</ActionButton> },
          ]} rows={rows} getRowKey={(c: CustomerRow) => c.id} />
        )}
        <div className="flex items-center justify-between text-xs text-slate-500"><span>{total} cliente(s) · Página {page}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border px-2 py-1 disabled:opacity-40">Anterior</button><button type="button" disabled={page * 10 >= total} onClick={() => setPage((p) => p + 1)} className="rounded border px-2 py-1 disabled:opacity-40">Siguiente</button></div></div>
      </Card>
      <Modal open={detailOpen} onClose={() => setDetailOpen(false)} title={detail ? `${detail.firstName} ${detail.lastName}` : "Cliente"} size="4xl">
        {detail && (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 md:grid-cols-3">
              <div><p className="text-[11px] uppercase text-slate-500">Correo</p><p className="break-all">{detail.email}</p></div>
              <div><p className="text-[11px] uppercase text-slate-500">Teléfono</p><p>{detail.phone ?? "—"}</p></div>
              <div><p className="text-[11px] uppercase text-slate-500">Estado</p><p>{detail.accountStatus}</p></div>
              <div><p className="text-[11px] uppercase text-slate-500">Registro</p><p>{new Date(detail.createdAt).toLocaleString()}</p></div>
              <div><p className="text-[11px] uppercase text-slate-500">Última actividad</p><p>{detail.lastActivityAt ? new Date(detail.lastActivityAt).toLocaleString() : "—"}</p></div>
              <div><p className="text-[11px] uppercase text-slate-500">Preferencias</p><p>{detail.marketingOptIn ? "Acepta comunicaciones" : "Sin comunicaciones"}</p></div>
              <div><p className="text-[11px] uppercase text-slate-500">Total efectivamente pagado</p><p>{formatMoney(detail.totalPaidCents, "USD")}</p></div>
            </div>
            <div><h3 className="mb-2 font-semibold">Historial de pedidos</h3>{detail.orders.length === 0 ? <p className="text-xs text-slate-500">Sin pedidos.</p> : <div className="space-y-2">{detail.orders.map((o) => <div key={o.id} className="flex flex-wrap justify-between gap-2 rounded border p-2 text-xs dark:border-slate-800"><span><strong>{o.orderNumber}</strong> · {orderStatusLabel[o.status] ?? o.status} · {o.paymentStatus}</span><span>{formatMoney(o.totalCents, o.currency)}</span></div>)}</div>}</div>
            <div><h3 className="mb-2 font-semibold">Actividad</h3>{detail.activity.length === 0 ? <p className="text-xs text-slate-500">Sin actividad registrada.</p> : <ul className="space-y-1 text-xs">{detail.activity.map((a, i) => <li key={i}>{new Date(a.createdAt).toLocaleString()} · {a.orderNumber} · {a.toStatus ?? "—"} {a.note ? `· ${a.note}` : ""}</li>)}</ul>}</div>
          </div>
        )}
      </Modal>
    </div>
  );
}
