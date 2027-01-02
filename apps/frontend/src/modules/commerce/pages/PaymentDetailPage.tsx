import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import StatusBadge from "@/components/common/StatusBadge";
import ActionButton from "@/components/common/ActionButton";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import InfoBadge from "@/components/common/InfoBadge";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { formatMoney } from "../utils/format";
import { getPayment, reconcilePayment, type PaymentSummary } from "../services/paymentsService";

const STATUS: Record<string, string> = { PENDING: "Pendiente", PROCESSING: "Procesando", AUTHORIZED: "Autorizado", PAID: "Pagado/Capturado", FAILED: "Fallido", CANCELLED: "Cancelado", EXPIRED: "Expirado", UNCERTAIN: "Incierto", PENDING_RECONCILIATION: "Pendiente de conciliación", PARTIALLY_REFUNDED: "Reembolso parcial", REFUNDED: "Reembolsado" };
export default function PaymentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showSuccess, showError } = useToast();
  const [loading, setLoading] = useState(true);
  const [payment, setPayment] = useState<(PaymentSummary & { buyer: Record<string, unknown>; customer: { id: string; email: string; firstName: string; lastName: string } | null; orderFulfillmentStatus?: string | null }) | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!ready || !id) return;
    try { setLoading(true); setPayment(await getPayment(scope, id)); }
    catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar la transacción.")); }
    finally { setLoading(false); }
  }, [ready, id, scope, showError]);
  useEffect(() => { void load(); }, [load]);
  const reconcile = async () => { if (!id) return; try { setBusy(true); const r = await reconcilePayment(scope, id); showSuccess(r.reconciled ? "Transacción revalidada con el proveedor." : `Consulta registrada (${r.result ?? "sin cambio"}).`); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible conciliar.")); } finally { setBusy(false); } };
  if (loading) return <div className="flex justify-center py-16"><LoadingSpinner size="md" /></div>;
  if (!payment) return <Card className="p-6">Transacción no encontrada.</Card>;
  return (
    <div className="space-y-5">
      <PageHeader title={`Transacción ${payment.id}`} subtitle={`${payment.provider} · ${payment.environment} · ${new Date(payment.createdAt).toLocaleString()}`} action={<div className="flex gap-2"><Link to="/comercio/pagos"><ActionButton size="sm" variant="secondary">Volver</ActionButton></Link>{["UNCERTAIN", "PENDING_RECONCILIATION", "PENDING", "PROCESSING"].includes(payment.status) && <ActionButton size="sm" onClick={() => void reconcile()} disabled={busy}>{busy ? "Consultando…" : "Consultar y conciliar"}</ActionButton>}</div>} />
      <div className="flex flex-wrap gap-2"><StatusBadge status={STATUS[payment.status] ?? payment.status} /><StatusBadge status={payment.environment} /><StatusBadge status={payment.orderNumber ? `Pedido: ${payment.orderNumber}` : "Checkout sin pedido"} /></div>
      <InfoBadge variant="info">Solo información técnica sanitizada. No se muestran credenciales, secretos ni datos de tarjetas. Una autorización no habilita entrega digital.</InfoBadge>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card hover={false} className="space-y-2 p-5 text-sm lg:col-span-2">
          <h2 className="font-display text-base font-bold">Resumen financiero</h2>
          <p><strong>Pedido:</strong> {payment.orderId ? <Link to={`/comercio/pedidos/${payment.orderId}`} className="text-blue-600 hover:underline">{payment.orderNumber}</Link> : <span>Checkout sin pedido asociado</span>} · Estado pedido: {payment.orderStatus ?? "—"} · Pago pedido: {payment.orderPaymentStatus ?? "—"} · Entrega: {payment.orderFulfillmentStatus ?? "—"}</p>
          <p><strong>Cliente:</strong> {payment.customer ? `${payment.customer.firstName} ${payment.customer.lastName} (${payment.customer.email})` : String((payment.buyer as { email?: string }).email ?? "Invitado")}</p>
          <p><strong>Referencia interna:</strong> {payment.id}</p>
          <p><strong>Referencia externa:</strong> {payment.externalReference ?? "—"}</p>
          <p><strong>Importe esperado:</strong> {formatMoney(payment.amountCents, payment.currency)}</p>
          <p><strong>Importe confirmado:</strong> {payment.confirmedAmountCents != null ? formatMoney(payment.confirmedAmountCents, payment.currency) : "—"}</p>
          <p><strong>Proveedor / método:</strong> {payment.provider} ({payment.providerConfigId})</p>
          <p><strong>Idempotencia:</strong> {payment.idempotencyKey}</p>
          {payment.failureCode && <p><strong>Error:</strong> {payment.failureCode} · {payment.failureMessage}</p>}
        </Card>
        <Card hover={false} className="space-y-3 p-5 text-sm">
          <h2 className="font-display text-base font-bold">Reconciliación</h2>
          {!payment.reconciliations?.length ? <p className="text-xs text-slate-500">Sin incidencias ni pendientes de conciliación.</p> : payment.reconciliations.map((r) => <div key={r.id} className="rounded border p-2 text-xs dark:border-slate-800"><strong>{r.issueType}</strong> · {r.status}<p className="text-slate-500">{r.notes}</p></div>)}
        </Card>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card hover={false} className="p-5"><h2 className="mb-3 font-display text-base font-bold">Intentos realizados</h2>{!payment.attempts?.length ? <p className="text-xs text-slate-500">Sin intentos.</p> : <div className="space-y-2 text-xs">{payment.attempts.map((a) => <div key={a.id} className="rounded border p-2 dark:border-slate-800">#{a.attemptNumber} · {a.status} · ref {a.externalReference ?? "—"} {a.errorCode ? `· ${a.errorCode}: ${a.errorMessage ?? ""}` : ""}</div>)}</div>}</Card>
        <Card hover={false} className="p-5"><h2 className="mb-3 font-display text-base font-bold">Eventos recibidos</h2>{!payment.events?.length ? <p className="text-xs text-slate-500">Sin eventos.</p> : <div className="space-y-2 text-xs">{payment.events.map((e) => <div key={e.id} className="rounded border p-2 dark:border-slate-800">{new Date(e.createdAt).toLocaleString()} · {e.type} · {e.normalizedStatus ?? "—"} · {e.result ?? "—"}</div>)}</div>}</Card>
      </div>
      <Card hover={false} className="p-5"><h2 className="mb-3 font-display text-base font-bold">Historial de estados</h2>{!payment.history?.length ? <p className="text-xs text-slate-500">Sin historial.</p> : <div className="space-y-2 text-xs">{payment.history.map((h) => <div key={h.id} className="rounded border p-2 dark:border-slate-800">{new Date(h.createdAt).toLocaleString()} · {h.fromStatus ? `${h.fromStatus} → ` : ""}{h.toStatus} · {h.note ?? ""}</div>)}</div>}</Card>
    </div>
  );
}

