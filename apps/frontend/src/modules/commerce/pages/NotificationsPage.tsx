import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import DataTable from "@/components/common/DataTable";
import Modal from "@/components/common/Modal";
import StatusBadge from "@/components/common/StatusBadge";
import ActionButton from "@/components/common/ActionButton";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import EmptyState from "@/components/common/EmptyState";
import InfoBadge from "@/components/common/InfoBadge";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { useToast } from "@/hooks/useToast";
import { useAuth } from "@/hooks/useAuth";
import { getApiErrorMessage } from "@/utils/apiError";
import { getMailConfig, getTemplate, listDeliveries, listRules, listTemplates, previewTemplate, publishTemplate, restoreTemplate, saveMailConfig, saveTemplateDraft, sendTemplateTest, testMailConfig, updateRule, type DeliveryRow, type MailConfigDto, type RuleDto, type TemplateDataDto, type TemplateDetail, type TemplateSummary } from "../services/notificationsService";
import { getWorkerDiagnostics, retryFailedWork, type WorkerDiagnostics } from "@/modules/configuracion/services/systemService";

type Tab = "templates" | "deliveries" | "rules" | "mail" | "diagnostics";
const emptyTemplate: TemplateDataDto = { subject: "", preheader: "", heading: "", body: "", secondaryText: "", buttonLabel: "", buttonVariable: "NONE", footerText: "", signature: "Pao Barzallo.", contactEmail: "info@paobarzallo.com", colors: { primary: "#390c0e", accent: "#F5ECC7", background: "#f6f2eb", text: "#282322" }, logoMediaId: null, headerImageMediaId: null };
const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900";
const label = "block text-[11px] font-semibold text-slate-600 dark:text-slate-300";

export default function NotificationsPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showSuccess, showError } = useToast();
  const { user } = useAuth();
  const canSeeDiagnostics = user?.role === "SUPER_ADMIN";
  const [tab, setTab] = useState<Tab>("templates");
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [rules, setRules] = useState<RuleDto[]>([]);
  const [mail, setMail] = useState<MailConfigDto | null>(null);
  const [mailForm, setMailForm] = useState({ host: "mailpit", port: 1025, secure: false, fromName: "Pao Barzallo (Sandbox local)", fromEmail: "sandbox@pao-barzallo.invalid", replyToEmail: "info@paobarzallo.com", siteUrl: "http://localhost:5174", enabled: true, username: "", password: "" });
  const [testRecipient, setTestRecipient] = useState("prueba@demo.invalid");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<TemplateDetail | null>(null);
  const [data, setData] = useState<TemplateDataDto>(emptyTemplate);
  const [preview, setPreview] = useState<{ subject: string; html: string; text: string } | null>(null);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [saving, setSaving] = useState(false);
  const [deliverySearch, setDeliverySearch] = useState(""); const [deliveryStatus, setDeliveryStatus] = useState("");
  const [diagnostics, setDiagnostics] = useState<WorkerDiagnostics | null>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      const [tpl, del, rls, mc] = await Promise.all([listTemplates(scope), listDeliveries(scope, { search: deliverySearch, status: deliveryStatus, page: 1, pageSize: 30 }), listRules(scope), getMailConfig(scope)]);
      setTemplates(tpl.data); setDeliveries(del.data); setRules(rls); setMail(mc);
      if (mc) setMailForm({ host: mc.host, port: mc.port, secure: mc.secure, fromName: mc.fromName, fromEmail: mc.fromEmail, replyToEmail: mc.replyToEmail ?? "", siteUrl: mc.siteUrl, enabled: mc.enabled, username: "", password: "" });
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar notificaciones.")); }
    finally { setLoading(false); }
  }, [ready, scope, deliverySearch, deliveryStatus, showError]);
  useEffect(() => { void load(); }, [load]);
  const loadDiagnostics = useCallback(async () => {
    if (!ready) return;
    try { setDiagnosticsLoading(true); setDiagnostics(await getWorkerDiagnostics(scope)); }
    catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar el diagnóstico del worker.")); }
    finally { setDiagnosticsLoading(false); }
  }, [ready, scope, showError]);
  useEffect(() => { if (tab === "diagnostics") void loadDiagnostics(); }, [tab, loadDiagnostics]);
  const retryDiagnostics = async (input: { outboxIds?: string[]; notificationJobIds?: string[] }) => {
    try {
      setRetrying(true);
      const result = await retryFailedWork(scope, input);
      showSuccess(`Reintentos encolados: ${result.outboxRetried} outbox, ${result.notificationJobsRetried} notificaciones.`);
      await loadDiagnostics();
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible reintentar los trabajos fallidos.")); }
    finally { setRetrying(false); }
  };

  const openTemplate = async (t: TemplateSummary) => {
    try { const detail = await getTemplate(scope, t.id); setEditing(detail); setData(detail.draft); setPreview(null); setEditorOpen(true); } catch (e) { showError(getApiErrorMessage(e, "No fue posible abrir la plantilla.")); }
  };
  const renderPreview = async () => { try { setPreview(await previewTemplate(scope, data)); } catch (e) { showError(getApiErrorMessage(e, "No fue posible generar la vista previa.")); } };
  const saveDraft = async () => { if (!editing) return; try { setSaving(true); await saveTemplateDraft(scope, editing.id, data); showSuccess("Borrador de plantilla guardado."); const detail = await getTemplate(scope, editing.id); setEditing(detail); setData(detail.draft); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible guardar el borrador.")); } finally { setSaving(false); } };
  const publish = async () => { if (!editing) return; try { setSaving(true); await publishTemplate(scope, editing.id, data); showSuccess("Plantilla publicada."); const detail = await getTemplate(scope, editing.id); setEditing(detail); setData(detail.draft); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible publicar la plantilla.")); } finally { setSaving(false); } };
  const testSend = async () => { if (!editing) return; try { setSaving(true); const r = await sendTemplateTest(scope, editing.id, testRecipient); showSuccess(r.message); } catch (e) { showError(getApiErrorMessage(e, "No fue posible enviar la prueba.")); } finally { setSaving(false); } };
  const restore = async (revisionId: string) => { if (!editing) return; try { await restoreTemplate(scope, editing.id, revisionId); const detail = await getTemplate(scope, editing.id); setEditing(detail); setData(detail.draft); showSuccess("Versión restaurada como borrador."); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible restaurar.")); } };
  const saveMail = async () => { try { setSaving(true); const saved = await saveMailConfig(scope, { host: mailForm.host, port: Number(mailForm.port), secure: mailForm.secure, fromName: mailForm.fromName, fromEmail: mailForm.fromEmail, replyToEmail: mailForm.replyToEmail || null, siteUrl: mailForm.siteUrl, enabled: mailForm.enabled, username: mailForm.username || undefined, password: mailForm.password || undefined }); setMail(saved); showSuccess("Configuración SMTP Sandbox guardada (credenciales cifradas)."); } catch (e) { showError(getApiErrorMessage(e, "No fue posible guardar SMTP.")); } finally { setSaving(false); } };
  const testMail = async () => { try { setSaving(true); const r = await testMailConfig(scope, testRecipient); showSuccess(r.message); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible enviar correo de prueba.")); } finally { setSaving(false); } };
  const toggleRule = async (r: RuleDto, enabled: boolean) => { try { await updateRule(scope, r.event, { enabled, config: r.config }); showSuccess("Automatización actualizada."); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible actualizar la regla.")); } };
  const toggleCombine = async (r: RuleDto, combine: boolean) => { try { await updateRule(scope, r.event, { enabled: r.enabled, config: { ...r.config, combineWithDigitalDelivery: combine } }); showSuccess("Configuración de automatización actualizada."); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible actualizar la regla.")); } };

  return (
    <div className="space-y-6">
      <PageHeader title="Notificaciones" subtitle="Plantillas, historial de envíos, automatizaciones y correo SMTP Sandbox local (Mailpit)." />
      <InfoBadge variant="warning">Solo Sandbox/pruebas local. No se envían correos reales; el transporte SMTP de producción está bloqueado.</InfoBadge>
      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-2 dark:border-slate-800">
        {([{ id: "templates", l: "Plantillas" }, { id: "deliveries", l: "Historial de envíos" }, { id: "rules", l: "Automatizaciones" }, { id: "mail", l: "Configuración de correo" }, ...(canSeeDiagnostics ? [{ id: "diagnostics" as Tab, l: "Diagnóstico del worker" }] : [])] as Array<{ id: Tab; l: string }>).map((t) => <button key={t.id} type="button" aria-label={t.l} onClick={() => setTab(t.id)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === t.id ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>{t.l}</button>)}
      </div>

      {tab === "templates" && <Card hover={false} className="p-4 sm:p-5">{loading ? <SkeletonLoader count={4} /> : <DataTable headers={[
        { key: "name", label: "Plantilla" }, { key: "event", label: "Evento" },
        { key: "status", label: "Estado", render: (t: TemplateSummary) => <StatusBadge status={t.status === "PUBLISHED" ? "Publicada" : "Borrador"} /> },
        { key: "publishedVersion", label: "Versión publicada" },
        { key: "updatedAt", label: "Actualizada", render: (t: TemplateSummary) => new Date(t.updatedAt).toLocaleString() },
        { key: "actions", label: "Acciones", render: (t: TemplateSummary) => <ActionButton size="sm" variant="secondary" onClick={() => void openTemplate(t)}>Editar / previsualizar</ActionButton> },
      ]} rows={templates} getRowKey={(t: TemplateSummary) => t.id} />}</Card>}

      {tab === "deliveries" && <Card hover={false} className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap gap-2"><input aria-label="Buscar envíos" className={input + " max-w-xs"} placeholder="Buscar destinatario o evento" value={deliverySearch} onChange={(e) => setDeliverySearch(e.target.value)} /><select aria-label="Filtrar estado envío" className={input + " max-w-[180px]"} value={deliveryStatus} onChange={(e) => setDeliveryStatus(e.target.value)}><option value="">Todos los estados</option><option value="ACCEPTED">Aceptado</option><option value="FAILED">Fallido</option><option value="UNCERTAIN">Incierto</option><option value="PENDING">Pendiente</option></select></div>
        {loading ? <SkeletonLoader count={3} /> : deliveries.length === 0 ? <EmptyState title="Sin envíos" description="Los correos procesados aparecerán en este historial." /> : <DataTable headers={[
          { key: "recipientEmail", label: "Destinatario" }, { key: "event", label: "Evento" }, { key: "templateVersion", label: "Versión" },
          { key: "status", label: "Estado", render: (d: DeliveryRow) => <StatusBadge status={d.status} /> },
          { key: "attempts", label: "Intentos" }, { key: "environment", label: "Entorno" },
          { key: "sentAt", label: "Enviado", render: (d: DeliveryRow) => d.sentAt ? new Date(d.sentAt).toLocaleString() : "—" },
          { key: "transportMessageId", label: "ID transporte", render: (d: DeliveryRow) => d.transportMessageId ? d.transportMessageId.slice(0, 18) : "—" },
          { key: "error", label: "Error", render: (d: DeliveryRow) => d.error ?? "—" },
        ]} rows={deliveries} getRowKey={(d: DeliveryRow) => d.id} />}
      </Card>}

      {tab === "rules" && <div className="space-y-3">{loading ? <SkeletonLoader count={3} /> : rules.map((r) => (
        <Card key={r.event} hover={false} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div><p className="text-sm font-semibold">{r.templateName}</p><p className="text-xs text-slate-500">{r.event} {r.mandatory ? "· Notificación esencial (no desactivable)" : ""}</p></div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {r.event === "PAYMENT_CONFIRMED" && <label className="flex items-center gap-2"><input type="checkbox" checked={r.config.combineWithDigitalDelivery !== false} onChange={(e) => void toggleCombine(r, e.target.checked)} />Combinar confirmación + entrega digital en pedidos solo digitales</label>}
            <label className="flex items-center gap-2"><input type="checkbox" checked={r.enabled} disabled={r.mandatory} onChange={(e) => void toggleRule(r, e.target.checked)} />{r.enabled ? "Habilitada" : "Deshabilitada"}</label>
          </div>
        </Card>
      ))}</div>}

      {tab === "mail" && <Card hover={false} className="space-y-4 p-5">
        <div className="flex items-center justify-between"><div><h2 className="font-display text-base font-bold">Configuración SMTP Sandbox</h2><p className="text-xs text-slate-500">{mail ? `Última validación: ${mail.validatedAt ? new Date(mail.validatedAt).toLocaleString() : "pendiente"} · Usuario: ${mail.usernameMasked ?? "sin autenticación"} · Contraseña: ${mail.passwordConfigured ? "configurada" : "no configurada"}` : "Sin configuración guardada"}</p></div><StatusBadge status={mail?.enabled ? "Habilitado" : "Deshabilitado"} /></div>
        <InfoBadge variant="info">Entorno de captura local Mailpit (host mailpit, puerto 1025). Los hosts SMTP están restringidos por lista permitida y el envío de producción está bloqueado. SPF/DKIM/DMARC no están configurados ni verificados.</InfoBadge>
        <div className="grid gap-3 md:grid-cols-2">
          <div><label className={label}>Servidor SMTP</label><input className={input} value={mailForm.host} onChange={(e) => setMailForm({ ...mailForm, host: e.target.value })} /></div>
          <div><label className={label}>Puerto</label><input type="number" className={input} value={mailForm.port} onChange={(e) => setMailForm({ ...mailForm, port: Number(e.target.value) })} /></div>
          <div><label className={label}>Nombre remitente</label><input className={input} value={mailForm.fromName} onChange={(e) => setMailForm({ ...mailForm, fromName: e.target.value })} /></div>
          <div><label className={label}>Correo remitente</label><input className={input} value={mailForm.fromEmail} onChange={(e) => setMailForm({ ...mailForm, fromEmail: e.target.value })} /></div>
          <div><label className={label}>Reply-To</label><input className={input} value={mailForm.replyToEmail} onChange={(e) => setMailForm({ ...mailForm, replyToEmail: e.target.value })} /></div>
          <div><label className={label}>URL del sitio</label><input className={input} value={mailForm.siteUrl} onChange={(e) => setMailForm({ ...mailForm, siteUrl: e.target.value })} /></div>
          <div><label className={label}>Usuario SMTP (dejar vacío para conservar)</label><input className={input} value={mailForm.username} onChange={(e) => setMailForm({ ...mailForm, username: e.target.value })} /></div>
          <div><label className={label}>Contraseña SMTP (dejar vacío para conservar)</label><input type="password" className={input} value={mailForm.password} onChange={(e) => setMailForm({ ...mailForm, password: e.target.value })} /></div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={mailForm.secure} onChange={(e) => setMailForm({ ...mailForm, secure: e.target.checked })} />TLS implícito</label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={mailForm.enabled} onChange={(e) => setMailForm({ ...mailForm, enabled: e.target.checked })} />Habilitado Sandbox</label>
        </div>
        <div className="flex flex-wrap items-end gap-2"><div><label className={label}>Destinatario autorizado de prueba</label><input aria-label="Destinatario de prueba" className={input} value={testRecipient} onChange={(e) => setTestRecipient(e.target.value)} /></div><ActionButton size="sm" onClick={() => void saveMail()} disabled={saving}>Guardar configuración</ActionButton><ActionButton size="sm" variant="success" onClick={() => void testMail()} disabled={saving}>Enviar correo de prueba</ActionButton></div>
      </Card>}

      {tab === "diagnostics" && canSeeDiagnostics && <Card hover={false} className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="font-display text-base font-bold">Diagnóstico del worker y tareas en segundo plano</h2><p className="text-xs text-slate-500 dark:text-slate-400">Datos del sitio actual. Los errores se muestran redactados sin secretos ni destinatarios completos.</p></div>
          <ActionButton size="sm" variant="secondary" onClick={() => void loadDiagnostics()} disabled={diagnosticsLoading}>{diagnosticsLoading ? "Actualizando…" : "Actualizar diagnóstico"}</ActionButton>
        </div>
        {diagnosticsLoading && !diagnostics ? <SkeletonLoader count={4} /> : diagnostics && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[11px] font-semibold uppercase text-slate-500">Outbox</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{Object.entries(diagnostics.outbox.counts).map(([k, v]) => `${k}: ${v}`).join(" · ") || "Sin eventos"}</p><p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Leases vencidos: {diagnostics.outbox.staleLeases.length}</p></div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[11px] font-semibold uppercase text-slate-500">Notificaciones</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{Object.entries(diagnostics.notifications.counts).map(([k, v]) => `${k}: ${v}`).join(" · ") || "Sin trabajos"}</p><p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Leases vencidos: {diagnostics.notifications.staleLeases.length}</p></div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[11px] font-semibold uppercase text-slate-500">Recordatorios</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{Object.entries(diagnostics.reminders.counts).map(([k, v]) => `${k}: ${v}`).join(" · ") || "Sin recordatorios"}</p><p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Pendientes vencidos: {diagnostics.reminders.overduePending}</p></div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[11px] font-semibold uppercase text-slate-500">Incidencias financieras</p><p className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-slate-100">{diagnostics.financialIncidents.count}</p><p className="mt-1 text-[11px] text-slate-500">Cumplimiento digital: {Object.entries(diagnostics.digitalFulfillment.counts).map(([k, v]) => `${k}: ${v}`).join(" · ") || "—"}</p></div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Outbox fallidos</h3>{diagnostics.outbox.failed.length > 0 && <ActionButton size="sm" variant="secondary" disabled={retrying} onClick={() => void retryDiagnostics({ outboxIds: diagnostics.outbox.failed.map((row) => row.id) })}>Reintentar fallidos</ActionButton>}</div>
                {diagnostics.outbox.failed.length === 0 ? <EmptyState title="Sin outbox fallidos" description="Los eventos pendientes o procesados correctamente no requieren acción." /> : <div className="space-y-2">{diagnostics.outbox.failed.map((row) => <div key={row.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"><p className="font-semibold text-slate-800 dark:text-slate-100">{row.type} · {row.attempts}/{row.maxAttempts}</p><p className="mt-1 text-slate-500">{row.lastError ?? "Sin detalle"}</p><p className="mt-1 text-[10px] text-slate-400">{new Date(row.updatedAt).toLocaleString()}</p></div>)}</div>}
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Notificaciones fallidas / inciertas</h3>{diagnostics.notifications.failed.some((row) => row.status === "FAILED") && <ActionButton size="sm" variant="secondary" disabled={retrying} onClick={() => void retryDiagnostics({ notificationJobIds: diagnostics.notifications.failed.filter((row) => row.status === "FAILED").map((row) => row.id) })}>Reintentar fallidas</ActionButton>}</div>
                {diagnostics.notifications.failed.length === 0 ? <EmptyState title="Sin notificaciones fallidas" description="Los envíos aceptados o pendientes aparecerán en el historial." /> : <div className="space-y-2">{diagnostics.notifications.failed.map((row) => <div key={row.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"><p className="font-semibold text-slate-800 dark:text-slate-100">{row.event} · {row.status} · {row.attempts}/{row.maxAttempts}</p><p className="mt-1 text-slate-500">{row.recipientEmailMasked} · {row.lastError ?? "Sin detalle"}</p><p className="mt-1 text-[10px] text-slate-400">{new Date(row.updatedAt).toLocaleString()}</p></div>)}</div>}
                <p className="mt-2 text-[11px] text-slate-400">Los envíos en estado incierto no se reintentan automáticamente para evitar correos duplicados.</p>
              </div>
            </div>
          </>
        )}
      </Card>}

      <Modal open={editorOpen} onClose={() => !saving && setEditorOpen(false)} title={editing ? `Editor de plantilla · ${editing.name}` : "Editor de plantilla"} size="4xl">
        {editing && <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>Evento: <strong>{editing.event}</strong> · Borrador v{editing.draftVersion} · Publicada v{editing.publishedVersion}</span><div className="flex gap-1"><button type="button" onClick={() => setPreviewDevice("desktop")} className={`rounded border px-2 py-1 ${previewDevice === "desktop" ? "bg-blue-600 text-white" : ""}`}>Escritorio</button><button type="button" onClick={() => setPreviewDevice("mobile")} className={`rounded border px-2 py-1 ${previewDevice === "mobile" ? "bg-blue-600 text-white" : ""}`}>Móvil</button></div></div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              <div><label className={label}>Asunto</label><input className={input} value={data.subject} onChange={(e) => setData({ ...data, subject: e.target.value })} /></div>
              <div><label className={label}>Preheader</label><input className={input} value={data.preheader} onChange={(e) => setData({ ...data, preheader: e.target.value })} /></div>
              <div><label className={label}>Título</label><input className={input} value={data.heading} onChange={(e) => setData({ ...data, heading: e.target.value })} /></div>
              <div><label className={label}>Texto principal (variables autorizadas: {'{{CUSTOMER_NAME}}, {{ORDER_NUMBER}}, {{TOTAL}}, {{CURRENCY}}, {{PRODUCTS_LIST}}, {{DOWNLOAD_LINKS}}'})</label><textarea rows={6} className={input} value={data.body} onChange={(e) => setData({ ...data, body: e.target.value })} /></div>
              <div><label className={label}>Texto secundario</label><textarea rows={2} className={input} value={data.secondaryText} onChange={(e) => setData({ ...data, secondaryText: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2"><div><label className={label}>Texto botón</label><input className={input} value={data.buttonLabel} onChange={(e) => setData({ ...data, buttonLabel: e.target.value })} /></div><div><label className={label}>Variable destino botón</label><select className={input} value={data.buttonVariable} onChange={(e) => setData({ ...data, buttonVariable: e.target.value })}><option value="NONE">Ninguno</option><option value="ORDER_URL">ORDER_URL</option><option value="DOWNLOAD_URL">DOWNLOAD_URL</option><option value="VERIFY_URL">VERIFY_URL</option><option value="RESET_URL">RESET_URL</option></select></div></div>
              <div><label className={label}>Firma</label><input className={input} value={data.signature} onChange={(e) => setData({ ...data, signature: e.target.value })} /></div>
              <div><label className={label}>Pie de correo</label><textarea rows={2} className={input} value={data.footerText} onChange={(e) => setData({ ...data, footerText: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2"><div><label className={label}>Correo de contacto</label><input className={input} value={data.contactEmail} onChange={(e) => setData({ ...data, contactEmail: e.target.value })} /></div><div><label className={label}>ID logotipo (biblioteca)</label><input className={input} value={data.logoMediaId ?? ""} onChange={(e) => setData({ ...data, logoMediaId: e.target.value || null })} /></div><div><label className={label}>ID imagen encabezado</label><input className={input} value={data.headerImageMediaId ?? ""} onChange={(e) => setData({ ...data, headerImageMediaId: e.target.value || null })} /></div></div>
              <div className="grid grid-cols-4 gap-2">{(["primary", "accent", "background", "text"] as const).map((k) => <div key={k}><label className={label}>{k}</label><input type="color" className="h-8 w-full" value={data.colors[k]} onChange={(e) => setData({ ...data, colors: { ...data.colors, [k]: e.target.value } })} /></div>)}</div>
            </div>
            <div className="space-y-2 rounded-xl bg-slate-100 p-3 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold">Vista previa {previewDevice === "mobile" ? "móvil (390px)" : "escritorio (600px)"}</p><ActionButton size="sm" variant="secondary" onClick={() => void renderPreview()}>Actualizar vista previa</ActionButton></div>
              {preview ? <div className="mx-auto overflow-hidden rounded bg-white" style={{ width: previewDevice === "mobile" ? 300 : "100%" }}><p className="border-b p-2 text-[11px] text-slate-500">Asunto: {preview.subject}</p><iframe title="Vista previa del correo" sandbox="" srcDoc={preview.html} style={{ width: previewDevice === "mobile" ? 390 : 600, height: 520, transform: previewDevice === "mobile" ? "scale(0.76)" : "scale(0.85)", transformOrigin: "top left" }} className="border-0 bg-white" /></div> : <p className="p-6 text-center text-xs text-slate-500">Genera la vista previa con datos ilustrativos (sin tokens reales).</p>}
              <p className="text-[10px] text-slate-500">Versión texto plano generada automáticamente. El HTML se compone con campos controlados; no se permite HTML/JS arbitrario.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="flex items-center gap-2"><input aria-label="Correo de prueba" className={input + " max-w-[220px]"} value={testRecipient} onChange={(e) => setTestRecipient(e.target.value)} /><ActionButton size="sm" variant="secondary" onClick={() => void testSend()} disabled={saving}>Enviar prueba local</ActionButton></div>
            <div className="flex gap-2"><ActionButton size="sm" variant="secondary" onClick={() => void saveDraft()} disabled={saving}>Guardar borrador</ActionButton><ActionButton size="sm" variant="success" onClick={() => void publish()} disabled={saving}>Publicar</ActionButton></div>
          </div>
          <div className="border-t border-slate-200 pt-3 dark:border-slate-800"><p className="mb-2 text-xs font-semibold">Historial de versiones</p><div className="flex flex-wrap gap-2">{editing.revisions.map((r) => <button key={r.id} type="button" onClick={() => void restore(r.id)} className="rounded border px-2 py-1 text-[11px] hover:border-blue-400">v{r.version} · {r.action} · restaurar</button>)}</div></div>
        </div>}
      </Modal>
    </div>
  );
}
