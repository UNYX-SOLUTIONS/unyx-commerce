import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import StatusBadge from "@/components/common/StatusBadge";
import Modal from "@/components/common/Modal";
import ActionButton from "@/components/common/ActionButton";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import InfoBadge from "@/components/common/InfoBadge";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { cancelOrder, getOrder, getOrderFulfillment, resendFulfillment, revokeFulfillment, type DigitalFulfillmentRow, type OrderDetail } from "../services/salesService";
import { formatMoney } from "../utils/format";
import { FULFILLMENT_STATUS_LABELS, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "./OrdersPage";

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showSuccess, showError } = useToast();
  const [loading, setLoading] = useState(true);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [note, setNote] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [fulfillment, setFulfillment] = useState<DigitalFulfillmentRow[]>([]);

  const load = useCallback(async () => {
    if (!ready || !id) return;
    try { setLoading(true); const [o, f] = await Promise.all([getOrder(scope, id), getOrderFulfillment(scope, id)]); setOrder(o); setFulfillment(f); }
    catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar el pedido.")); }
    finally { setLoading(false); }
  }, [ready, id, scope, showError]);
  useEffect(() => { void load(); }, [load]);

  const cancel = async () => {
    if (!id || !order) return;
    try { setCancelling(true); await cancelOrder(scope, id, note); setConfirmOpen(false); showSuccess("Pedido cancelado."); await load(); }
    catch (e) { showError(getApiErrorMessage(e, "No fue posible cancelar el pedido.")); }
    finally { setCancelling(false); }
  };

  if (loading) return <div className="flex justify-center py-16"><LoadingSpinner size="md" /></div>;
  if (!order) return <Card className="p-6">Pedido no encontrado.</Card>;

  return (
    <div className="space-y-5">
      <PageHeader title={`Pedido ${order.orderNumber}`} subtitle={`Creado ${new Date(order.createdAt).toLocaleString()}`} action={<div className="flex gap-2"><Link to="/comercio/pedidos"><ActionButton size="sm" variant="secondary">Volver</ActionButton></Link>{order.status === "PENDING_PAYMENT" && <ActionButton size="sm" variant="danger" onClick={() => setConfirmOpen(true)}>Cancelar pedido</ActionButton>}</div>} />
      <div className="flex flex-wrap gap-2"><StatusBadge status={ORDER_STATUS_LABELS[order.status] ?? order.status} /><StatusBadge status={`Pago: ${PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}`} /><StatusBadge status={`Entrega: ${FULFILLMENT_STATUS_LABELS[order.fulfillmentStatus] ?? order.fulfillmentStatus}`} /></div>
      <InfoBadge variant="info">Los estados de pago y entrega solo pueden cambiar mediante operaciones reales; no existe acción para marcar como pagado ni entregar archivos en esta fase.</InfoBadge>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card hover={false} className="space-y-2 p-5 lg:col-span-2">
          <h2 className="font-display text-base font-bold">Productos adquiridos</h2>
          <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b text-slate-500"><th className="py-2">Producto</th><th>SKU</th><th>Tipo</th><th>Cant.</th><th>Precio unit.</th><th>Impuesto</th><th>Total</th><th>Archivo</th></tr></thead><tbody>{order.items.map((item) => <tr key={item.id} className="border-b dark:border-slate-800"><td className="py-2 font-semibold">{item.productName}</td><td>{item.sku ?? "—"}</td><td>{item.productType}</td><td>{item.quantity}</td><td>{formatMoney(item.unitPriceCents, item.currency)}</td><td>{formatMoney(item.taxCents, item.currency)}</td><td>{formatMoney(item.totalCents, item.currency)}</td><td>{item.digitalAssetId ? `v${item.digitalAssetVersion ?? 1} (no entregado)` : "—"}</td></tr>)}</tbody></table></div>
          <dl className="mt-4 space-y-1 border-t pt-3 text-sm dark:border-slate-800">
            <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatMoney(order.subtotalCents, order.currency)}</dd></div>
            <div className="flex justify-between"><dt>Descuentos</dt><dd>{formatMoney(order.discountCents, order.currency)}</dd></div>
            <div className="flex justify-between"><dt>Impuestos</dt><dd>{formatMoney(order.taxCents, order.currency)}</dd></div>
            <div className="flex justify-between border-t pt-2 font-bold dark:border-slate-800"><dt>Total</dt><dd>{formatMoney(order.totalCents, order.currency)}</dd></div>
          </dl>
        </Card>
        <Card hover={false} className="space-y-3 p-5 text-sm">
          <h2 className="font-display text-base font-bold">Comprador</h2>
          <p><strong>Nombre:</strong> {order.buyer.firstName} {order.buyer.lastName}</p>
          <p><strong>Correo:</strong> <span className="break-all">{order.buyer.email}</span></p>
          <p><strong>Teléfono:</strong> {order.buyer.phone || "—"}</p>
          <p><strong>Cliente:</strong> {order.customer ? `${order.customer.firstName} ${order.customer.lastName}` : "Invitado sin cuenta vinculada"}</p>
          <p><strong>Preferencias marketing:</strong> {order.marketingOptIn ? "Aceptadas" : "No aceptadas"}</p>
          <p><strong>Términos:</strong> {order.termsVersion} · {new Date(order.termsAcceptedAt).toLocaleString()}</p>
          <p><strong>Pago:</strong> {order.paymentProvider ? `${order.paymentProvider} · ${order.paymentReference}` : "Sin proveedor de pago configurado"}</p>
          <p><strong>Entrega:</strong> {FULFILLMENT_STATUS_LABELS[order.fulfillmentStatus]}</p>
          {order.adminNotes && <p><strong>Notas:</strong> {order.adminNotes}</p>}
        </Card>
      </div>
      <Card hover={false} className="p-5">
        <h2 className="mb-3 font-display text-base font-bold">Historial de actividades</h2>
        <ul className="space-y-2 text-xs">
          {order.history.map((h) => <li key={h.id} className="rounded border p-2 dark:border-slate-800">{new Date(h.createdAt).toLocaleString()} · {h.fromStatus ? `${h.fromStatus} → ` : ""}{h.toStatus ?? ""} {h.note ? `· ${h.note}` : ""}</li>)}
          {order.events.map((e) => <li key={e.id} className="rounded border p-2 dark:border-slate-800">{new Date(e.createdAt).toLocaleString()} · Evento: {e.type}</li>)}
        </ul>
      </Card>
      {fulfillment.length > 0 && <Card hover={false} className="space-y-3 p-5">
        <h2 className="font-display text-base font-bold">Entrega de productos digitales</h2>
        <p className="text-[11px] text-slate-500">Acceso habilitado solo con pago capturado. Un fallo de correo no revoca el permiso. No se adjuntan PDF por correo.</p>
        {fulfillment.map((f) => <div key={f.orderItemId} className="space-y-2 rounded border p-3 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><strong>{f.productName}</strong> · versión adquirida v{f.assetVersion ?? "—"} · acceso: {f.grantStatus} · correo: {f.emailStatus} · entorno: {f.environment}</div><div className="flex flex-wrap gap-1">{f.grantId && <ActionButton size="sm" variant="secondary" onClick={async () => { if (!id || !f.grantId) return; try { const r = await resendFulfillment(scope, id, f.grantId, true); showSuccess(r.message); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible reenviar.")); } }}>Regenerar enlaces y reenviar</ActionButton>}{f.grantId && <ActionButton size="sm" variant="danger" onClick={async () => { if (!id || !f.grantId) return; try { await revokeFulfillment(scope, id, f.grantId, "Revocación administrativa"); showSuccess("Acceso revocado."); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible revocar.")); } }}>Revocar acceso</ActionButton>}</div></div>
          <div className="grid gap-2 text-slate-500 sm:grid-cols-3"><span>Habilitado: {f.enabledAt ? new Date(f.enabledAt).toLocaleString() : "—"}</span><span>Vigencia: {f.accessExpiresAt ? new Date(f.accessExpiresAt).toLocaleString() : "Sin vencimiento"}</span><span>Descargas: {f.downloadsUsed} / {f.maxDownloads === null ? "ilimitadas" : f.maxDownloads}</span><span>Última descarga: {f.lastDownloadAt ? new Date(f.lastDownloadAt).toLocaleString() : "—"}</span><span>Enlaces activos: {f.activeTokens}</span><span>Error: {f.error ?? "—"}</span></div>
          {f.logs.length > 0 && <div className="rounded bg-slate-50 p-2 dark:bg-slate-900"><p className="mb-1 font-semibold">Historial de descargas</p>{f.logs.map((l) => <p key={l.id}>{new Date(l.createdAt).toLocaleString()} · {l.status} {l.reason ? `· ${l.reason}` : ""} {l.bytes ? `· ${(l.bytes / 1024).toFixed(1)} KB` : ""}</p>)}</div>}
        </div>)}
      </Card>}
      <Modal open={confirmOpen} onClose={() => !cancelling && setConfirmOpen(false)} title="Cancelar pedido" size="sm">
        <div className="space-y-3"><p className="text-sm">Solo los pedidos pendientes de pago pueden cancelarse. El historial se conserva y el pedido no se elimina.</p><textarea className="w-full rounded-lg border border-slate-200 bg-white p-2 text-sm dark:border-slate-800 dark:bg-slate-900" rows={2} placeholder="Nota opcional" value={note} onChange={(e) => setNote(e.target.value)} /><div className="flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setConfirmOpen(false)} disabled={cancelling}>Volver</ActionButton><ActionButton variant="danger" onClick={() => void cancel()} disabled={cancelling}>{cancelling ? "Cancelando…" : "Confirmar cancelación"}</ActionButton></div></div>
      </Modal>
    </div>
  );
}
