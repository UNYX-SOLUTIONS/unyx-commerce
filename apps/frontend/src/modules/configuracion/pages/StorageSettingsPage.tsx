import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Cloud, Database, HardDrive, Image as ImageIcon, RefreshCw, ShieldCheck, UploadCloud } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import ActionButton from "@/components/common/ActionButton";
import EmptyState from "@/components/common/EmptyState";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import InfoBadge from "@/components/common/InfoBadge";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import CmsNoSite from "@/modules/cms/components/CmsNoSite";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import {
  getMigrationPlan,
  getStorageOverview,
  getStorageReconciliation,
  rollbackMigration,
  runMigration,
  runReconciliationAction,
  saveStorageConfig,
  testStorageConnection,
  type MigrationPlanDto,
  type MigrationRunDto,
  type ReconciliationReportDto,
  type StorageConfigInput,
  type StorageOverviewDto,
  type StorageTestConnectionDto,
} from "../services/storageService";

const PROVIDERS = [
  { id: "local", label: "Local persistente" },
  { id: "s3", label: "S3-compatible" },
  { id: "unyx", label: "UNYX Storage (Cloudflare R2)" },
] as const;

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
function providerLabel(id: string) {
  return PROVIDERS.find((p) => p.id === id)?.label ?? id;
}
function statusBadge(ok: boolean | null | undefined) {
  if (ok) return <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="h-3 w-3" />Conectado</span>;
  if (ok === false) return <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"><AlertTriangle className="h-3 w-3" />Con error</span>;
  return <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">Sin comprobar</span>;
}

export default function StorageSettingsPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const { user } = useAuth();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const { showError, showSuccess } = useToast();
  const [overview, setOverview] = useState<StorageOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<StorageTestConnectionDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<StorageConfigInput>({ provider: "local", privateProvider: null, projectId: "", projectName: "", mediaMaxUploadMb: null, digitalMaxUploadMb: null, credentials: {} });
  const [mediaLimitInput, setMediaLimitInput] = useState("");
  const [digitalLimitInput, setDigitalLimitInput] = useState("");
  const [reconVisibility, setReconVisibility] = useState<"public" | "private" | "all">("all");
  const [reconType, setReconType] = useState<"all" | "media" | "digital" | "object" | "deletion" | "version">("all");
  const [reconReport, setReconReport] = useState<ReconciliationReportDto | null>(null);
  const [reconBusy, setReconBusy] = useState(false);
  const [retryJobId, setRetryJobId] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<"public" | "private" | "all">("all");
  const [plan, setPlan] = useState<MigrationPlanDto | null>(null);
  const [runResult, setRunResult] = useState<MigrationRunDto | null>(null);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [confirmRunOpen, setConfirmRunOpen] = useState(false);
  const [rollbackBatchId, setRollbackBatchId] = useState("");
  const [confirmRollbackOpen, setConfirmRollbackOpen] = useState(false);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true); setError("");
      const data = await getStorageOverview(scope);
      setOverview(data);
      setForm({
        provider: data.provider,
        privateProvider: data.privateProvider,
        projectId: data.projectId ?? "",
        projectName: data.projectName ?? "",
        mediaMaxUploadMb: data.uploadLimits?.siteMediaMaxUploadMb ?? null,
        digitalMaxUploadMb: data.uploadLimits?.siteDigitalMaxUploadMb ?? null,
        credentials: {},
      });
      setMediaLimitInput(data.uploadLimits?.siteMediaMaxUploadMb != null ? String(data.uploadLimits.siteMediaMaxUploadMb) : "");
      setDigitalLimitInput(data.uploadLimits?.siteDigitalMaxUploadMb != null ? String(data.uploadLimits.siteDigitalMaxUploadMb) : "");
    } catch (e) {
      const message = getApiErrorMessage(e, "No fue posible cargar la configuración de almacenamiento.");
      setError(message); showError(message);
    } finally { setLoading(false); }
  }, [ready, scope, showError]);
  useEffect(() => { void load(); }, [load]);

  const testConnection = async () => {
    try {
      setTesting(true); setTestResult(null);
      const result = await testStorageConnection(scope);
      setTestResult(result);
      if (result.ok) showSuccess("Conexión verificada con el almacenamiento configurado.");
      else showError(result.error ?? "La verificación de conexión reportó errores.");
      await load();
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible probar la conexión de almacenamiento.")); }
    finally { setTesting(false); }
  };

  const save = async () => {
    try {
      setSaving(true);
      const credentials = form.credentials ?? {};
      const cleaned: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(credentials)) {
        if (typeof value === "string" && value.trim()) cleaned[key] = value.trim();
        else if (typeof value === "boolean") cleaned[key] = value;
      }
      const parseLimit = (raw: string): number | null | undefined => {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        const parsed = Number(trimmed);
        if (!Number.isInteger(parsed) || parsed < 1) throw new Error("Los límites de carga deben ser enteros positivos en MB (o vacío para el máximo global).");
        return parsed;
      };
      const mediaLimit = parseLimit(mediaLimitInput);
      const digitalLimit = parseLimit(digitalLimitInput);
      const payload: StorageConfigInput = {
        provider: form.provider,
        privateProvider: form.privateProvider ?? null,
        projectId: form.projectId?.trim() || null,
        projectName: form.projectName?.trim() || null,
        mediaMaxUploadMb: mediaLimit,
        digitalMaxUploadMb: digitalLimit,
        credentials: Object.keys(cleaned).length > 0 ? cleaned : undefined,
      };
      const updated = await saveStorageConfig(scope, payload);
      setOverview(updated);
      setForm({
        provider: updated.provider,
        privateProvider: updated.privateProvider,
        projectId: updated.projectId ?? "",
        projectName: updated.projectName ?? "",
        mediaMaxUploadMb: updated.uploadLimits?.siteMediaMaxUploadMb ?? null,
        digitalMaxUploadMb: updated.uploadLimits?.siteDigitalMaxUploadMb ?? null,
        credentials: {},
      });
      setMediaLimitInput(updated.uploadLimits?.siteMediaMaxUploadMb != null ? String(updated.uploadLimits.siteMediaMaxUploadMb) : "");
      setDigitalLimitInput(updated.uploadLimits?.siteDigitalMaxUploadMb != null ? String(updated.uploadLimits.siteDigitalMaxUploadMb) : "");
      showSuccess("Configuración de almacenamiento guardada de forma cifrada.");
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible guardar la configuración de almacenamiento.")); }
    finally { setSaving(false); }
  };

  const dryRun = async () => {
    try {
      setMigrationBusy(true); setRunResult(null);
      const result = await getMigrationPlan(scope, visibility);
      setPlan(result);
      if (result.summary.pending === 0 && result.summary.alreadyMigrated === 0 && result.summary.notApplicable > 0) {
        showError("El proveedor destino no es UNYX Storage para la visibilidad seleccionada; configura UNYX Storage como proveedor público/privado primero.");
      } else {
        showSuccess(`Inventario listo: ${result.summary.pending} archivo(s) pendientes, ${result.summary.alreadyMigrated} ya migrados, ${result.summary.errors} error(es).`);
      }
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible calcular el inventario de migración.")); }
    finally { setMigrationBusy(false); }
  };

  const executeMigration = async () => {
    try {
      setMigrationBusy(true);
      const result = await runMigration(scope, { visibility });
      setRunResult(result);
      setConfirmRunOpen(false);
      if (result.summary.errors > 0) showError(`Migración completada con ${result.summary.errors} error(es). Los originales locales permanecen intactos.`);
      else showSuccess(`Migración completada: ${result.summary.migrated} archivo(s). Lote ${result.batchId}.`);
      setRollbackBatchId(result.batchId);
      await load();
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible ejecutar la migración de archivos.")); }
    finally { setMigrationBusy(false); }
  };

  const executeRollback = async () => {
    try {
      setMigrationBusy(true);
      const result = await rollbackMigration(scope, rollbackBatchId.trim());
      setConfirmRollbackOpen(false);
      showSuccess(`Rollback completado: ${result.rolledBack} referencia(s) vuelven a leer el archivo local. Originales intactos.`);
      await load();
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible revertir la migración.")); }
    finally { setMigrationBusy(false); }
  };

  const runReconciliation = async () => {
    try {
      setReconBusy(true);
      const report = await getStorageReconciliation(scope, { visibility: reconVisibility, entityType: reconType, checkRemote: true });
      setReconReport(report);
      showSuccess(`Diagnóstico dry-run completado: ${report.summary.errors} error(es), ${report.summary.warnings} aviso(s), ${report.summary.info} informativo(s).`);
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible ejecutar la reconciliación.")); }
    finally { setReconBusy(false); }
  };

  const retryReconciliationJob = async () => {
    if (!retryJobId) return;
    try {
      setReconBusy(true);
      const result = await runReconciliationAction(scope, { action: "retry_deletion", jobId: retryJobId });
      showSuccess(`Reintento ejecutado: estado ${result.job.state} (intentos: ${result.job.attempts}).`);
      setRetryJobId(null);
      await runReconciliation();
    } catch (e) { showError(getApiErrorMessage(e, "El reintento de eliminación falló; la referencia local se conservó si Storage rechazó la operación.")); }
    finally { setReconBusy(false); }
  };

  if (!ready) return <CmsNoSite title="Almacenamiento" />;
  const needsUnyx = form.provider === "unyx" || form.privateProvider === "unyx";
  const needsS3 = form.provider === "s3" || form.privateProvider === "s3";
  const creds = form.credentials ?? {};
  const setCred = (key: string, value: string | boolean) => setForm((prev) => ({ ...prev, credentials: { ...(prev.credentials ?? {}), [key]: value } }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Almacenamiento"
        subtitle="Proveedor público y privado por sitio, estado de conexión, estadísticas y migración controlada. Las credenciales se guardan cifradas y nunca se muestran."
        action={<div className="flex gap-2"><ActionButton variant="secondary" onClick={() => void load()} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Actualizar</ActionButton><ActionButton variant="secondary" onClick={() => void testConnection()} disabled={testing}>{testing ? "Probando…" : "Probar conexión"}</ActionButton></div>}
      />

      {error && <InfoBadge variant="error">{error}</InfoBadge>}
      {testResult && (
        <InfoBadge variant={testResult.ok ? "success" : "warning"}>
          {testResult.ok ? "Conexión verificada" : `Error de conexión: ${testResult.error ?? "revisa el detalle"}`} · Público: {testResult.public.detail ?? testResult.public.provider} · Privado: {testResult.private.detail ?? testResult.private.provider}
        </InfoBadge>
      )}

      {loading && !overview ? <SkeletonLoader count={5} /> : !overview ? <EmptyState title="Sin información de almacenamiento" description="No fue posible obtener el estado del almacenamiento." /> : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Card hover={false} className="p-4">
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Proveedor público</p><Cloud className="h-4 w-4 text-slate-400" /></div>
              <p className="mt-2 font-display text-lg font-bold text-slate-900 dark:text-slate-100">{providerLabel(overview.provider)}</p>
              <div className="mt-2">{statusBadge(overview.health.public.ok)}</div>
              <p className="mt-2 text-xs text-slate-500">{overview.source === "site" ? "Configuración del sitio" : "Valor global del entorno"}</p>
            </Card>
            <Card hover={false} className="p-4">
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Proveedor privado</p><ShieldCheck className="h-4 w-4 text-slate-400" /></div>
              <p className="mt-2 font-display text-lg font-bold text-slate-900 dark:text-slate-100">{providerLabel(overview.privateProvider)}</p>
              <div className="mt-2">{statusBadge(overview.health.private.ok)}</div>
              <p className="mt-2 text-xs text-slate-500">{overview.privateProvider === "unyx" ? "PDF con original retenido; grants/tokens/límites en UNYX Commerce" : overview.privateProvider === "local" && overview.provider === "unyx" ? "Privados en local (tipos no compatibles con UNYX Storage)" : "Proveedor configurado"}</p>
            </Card>
            <Card hover={false} className="p-4">
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Proyecto asociado</p><Database className="h-4 w-4 text-slate-400" /></div>
              <p className="mt-2 font-display text-lg font-bold text-slate-900 dark:text-slate-100">{overview.projectName || overview.projectId || "No aplica"}</p>
              <p className="mt-1 break-all text-xs text-slate-500">{overview.projectId ?? "Proveedor local/S3 sin proyecto UNYX"}</p>
              <p className="mt-2 text-[11px] text-slate-400">Credenciales: {overview.credentialsConfigured ? (overview.credentialsSource === "site-encrypted" ? "cifradas en sitio" : "desde entorno backend") : "no configuradas"}</p>
            </Card>
            <Card hover={false} className="p-4">
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Última comprobación</p><HardDrive className="h-4 w-4 text-slate-400" /></div>
              <p className="mt-2 font-display text-lg font-bold text-slate-900 dark:text-slate-100">{overview.lastCheckStatus ?? "Sin comprobar"}</p>
              <p className="mt-1 text-xs text-slate-500">{overview.lastCheckedAt ? new Date(overview.lastCheckedAt).toLocaleString("es-EC") : "—"}</p>
              <p className="mt-2 text-xs text-slate-500">{overview.lastCheckMessage ?? "Pulsa Probar conexión para verificar."}</p>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card hover={false} className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Inventario local / referencias</p>
              <dl className="mt-3 space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                <div className="flex justify-between"><dt>Multimedia</dt><dd>{overview.inventory.mediaAssets.count} · {formatBytes(overview.inventory.mediaAssets.bytes)}</dd></div>
                <div className="flex justify-between"><dt>Versiones digitales</dt><dd>{overview.inventory.digitalAssets.count} · {formatBytes(overview.inventory.digitalAssets.bytes)}</dd></div>
                <div className="flex justify-between"><dt>Objetos registrados</dt><dd>{overview.inventory.storageObjects.count} · {formatBytes(overview.inventory.storageObjects.bytes)}</dd></div>
                <div className="flex justify-between"><dt>Errores de objeto</dt><dd className={overview.inventory.storageObjects.errors > 0 ? "font-semibold text-amber-700 dark:text-amber-300" : ""}>{overview.inventory.storageObjects.errors}</dd></div>
              </dl>
            </Card>
            <Card hover={false} className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Estadísticas UNYX Storage</p>
              {overview.stats ? (
                <dl className="mt-3 space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                  <div className="flex justify-between"><dt>Archivos del proyecto</dt><dd>{overview.stats.fileCount} (optimizados: {overview.stats.optimizedFileCount})</dd></div>
                  <div className="flex justify-between"><dt>Espacio usado</dt><dd>{formatBytes(overview.stats.storedBytes)}</dd></div>
                  <div className="flex justify-between"><dt>Ahorro neto</dt><dd>{formatBytes(overview.stats.netSavingsBytes)}</dd></div>
                  <div className="flex justify-between"><dt>Cuota / disponible</dt><dd>{overview.stats.quotaBytes != null ? `${formatBytes(overview.stats.quotaBytes)} / ${formatBytes(overview.stats.remainingBytes)}` : "No informada por la API"}</dd></div>
                </dl>
              ) : <p className="mt-3 text-xs text-slate-500">{overview.provider === "unyx" || overview.privateProvider === "unyx" ? "Sin estadísticas disponibles; verifica conexión y credenciales." : "Disponible cuando el proveedor activo es UNYX Storage."}</p>}
            </Card>
            <Card hover={false} className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Archivos y referencias</p>
              <div className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                <p>{overview.capabilities.unyxPublicEnabled ? "Imágenes públicas optimizadas y original conservado (categoría catalog)." : "Medios públicos en el proveedor configurado."}</p>
                <p>{overview.capabilities.unyxPrivateEnabled ? "Privados en UNYX Storage solo PDF; UNYX Commerce controla grants, tokens y límites." : "Privados en el proveedor privado configurado; sin URL pública permanente."}</p>
                <p>Límites de carga efectivos: multimedia <strong>{overview.uploadLimits?.mediaMaxUploadMb ?? "—"} MB</strong> · PDF digital <strong>{overview.uploadLimits?.digitalPdfMaxUploadMb ?? "—"} MB</strong> · otros digitales <strong>{overview.uploadLimits?.digitalOtherMaxUploadMb ?? "—"} MB</strong>.</p>
                {overview.inventory.migrationBatches.length > 0 && <p>Lotes migrados: {overview.inventory.migrationBatches.length} · último {overview.inventory.migrationBatches[0]!.batchId}</p>}
                <Link to="/sitio-web/multimedia" className="inline-flex items-center gap-1.5 font-semibold text-blue-600 hover:underline dark:text-blue-400"><ImageIcon className="h-3.5 w-3.5" />Administrar archivos en Multimedia</Link>
              </div>
            </Card>
          </div>

          {!isSuperAdmin && (
            <InfoBadge variant="info">
              La configuración del proveedor, credenciales y migración es administrada por UNYX Solutions. Como administrador del cliente puedes gestionar tus archivos desde Multimedia y probar la conexión.
            </InfoBadge>
          )}

          {isSuperAdmin && (
            <>
              <Card hover={false} className="p-5">
                <div className="mb-4 flex items-center gap-2"><HardDrive className="h-5 w-5 text-slate-500" /><h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Configuración del almacenamiento del sitio</h2></div>
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Proveedor de archivos públicos</span><select value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value as StorageConfigInput["provider"] })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"><option value="local">Local persistente</option><option value="s3">S3-compatible</option><option value="unyx">UNYX Storage (Cloudflare R2)</option></select></label>
                  <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Proveedor de archivos privados</span><select value={form.privateProvider ?? ""} onChange={(e) => setForm({ ...form, privateProvider: (e.target.value || null) as StorageConfigInput["privateProvider"] })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"><option value="">Automático ({form.provider === "unyx" ? "local" : form.provider === "s3" ? "s3" : "local"})</option><option value="local">Local persistente</option><option value="s3">S3-compatible</option><option value="unyx">UNYX Storage (solo PDF)</option></select></label>
                  {needsUnyx && (
                    <>
                      <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">ID de proyecto UNYX Storage</span><input value={form.projectId ?? ""} onChange={(e) => setForm({ ...form, projectId: e.target.value })} placeholder="UUID del proyecto" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                      <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Nombre del proyecto</span><input value={form.projectName ?? ""} onChange={(e) => setForm({ ...form, projectName: e.target.value })} placeholder="Ej. Pao Barzallo" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                      <label className="space-y-1 md:col-span-2"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">API Key de UNYX Storage (se guarda cifrada; nunca se muestra)</span><input type="password" autoComplete="new-password" value={String(creds.apiKey ?? "")} onChange={(e) => setCred("apiKey", e.target.value)} placeholder={overview.credentialsConfigured && overview.credentialsSource === "site-encrypted" ? "Dejar vacío para conservar la API Key actual" : "unyx_dev_…"} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                    </>
                  )}
                  <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Límite multimedia por sitio (MB, vacío = global {overview.uploadLimits?.globalMediaMaxUploadMb ?? 15})</span><input type="number" min={1} max={overview.uploadLimits?.globalMediaMaxUploadMb ?? 15} value={mediaLimitInput} onChange={(e) => setMediaLimitInput(e.target.value)} placeholder={`Global: ${overview.uploadLimits?.globalMediaMaxUploadMb ?? 15}`} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                  <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Límite PDF digital por sitio (MB, vacío = global {overview.uploadLimits?.globalDigitalMaxUploadMb ?? 100})</span><input type="number" min={1} max={overview.uploadLimits?.globalDigitalMaxUploadMb ?? 100} value={digitalLimitInput} onChange={(e) => setDigitalLimitInput(e.target.value)} placeholder={`Global: ${overview.uploadLimits?.globalDigitalMaxUploadMb ?? 100}`} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                  {needsS3 && (
                    <>
                      <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Endpoint S3</span><input value={String(creds.endpoint ?? "")} onChange={(e) => setCred("endpoint", e.target.value)} placeholder="https://s3.example.invalid" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                      <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Región</span><input value={String(creds.region ?? "")} onChange={(e) => setCred("region", e.target.value)} placeholder="us-east-1" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                      <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Bucket</span><input value={String(creds.bucket ?? "")} onChange={(e) => setCred("bucket", e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                      <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Prefijo</span><input value={String(creds.prefix ?? "")} onChange={(e) => setCred("prefix", e.target.value)} placeholder="unyx-commerce" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                      <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Access Key</span><input value={String(creds.accessKey ?? "")} onChange={(e) => setCred("accessKey", e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                      <label className="space-y-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Secret Key (se guarda cifrada)</span><input type="password" autoComplete="new-password" value={String(creds.secretKey ?? "")} onChange={(e) => setCred("secretKey", e.target.value)} placeholder={overview.credentialsConfigured ? "Dejar vacío para conservar la actual" : ""} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
                    </>
                  )}
                </div>
                {needsUnyx && <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Contrato real de UNYX Storage: carga multipart con <code>X-API-Key</code>, proyecto derivado de la API Key, archivos PRIVATE en R2. Las imágenes públicas usan categoría <code>catalog</code> (conserva original); los PDF privados usan <code>general_document</code>. ZIP/Office/EPUB/TXT privados no son compatibles con el contrato actual y deben permanecer en local. No se migran archivos reales automáticamente.</p>}
                <div className="mt-4 flex justify-end"><ActionButton onClick={() => void save()} disabled={saving}>{saving ? "Guardando…" : "Guardar configuración"}</ActionButton></div>
              </Card>

              <Card hover={false} className="p-5">
                <div className="mb-4 flex items-center gap-2"><UploadCloud className="h-5 w-5 text-slate-500" /><h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Migración local → UNYX Storage</h2></div>
                <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">Inventario previo, dry-run, verificación de integridad y checksums, detección de duplicados, reintentos, conservación de referencias/versiones y rollback por lote. Los archivos locales originales no se eliminan.</p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <select value={visibility} onChange={(e) => setVisibility(e.target.value as typeof visibility)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"><option value="all">Públicos y privados</option><option value="public">Solo públicos</option><option value="private">Solo privados</option></select>
                  <ActionButton variant="secondary" onClick={() => void dryRun()} disabled={migrationBusy}>{migrationBusy ? "Procesando…" : "Inventario / Dry-run"}</ActionButton>
                  <ActionButton onClick={() => setConfirmRunOpen(true)} disabled={migrationBusy || !plan || plan.summary.pending === 0}>{migrationBusy ? "Procesando…" : "Ejecutar migración"}</ActionButton>
                </div>
                {plan && (
                  <div className="mt-4 rounded-lg border border-slate-200 p-4 text-xs dark:border-slate-800">
                    <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                      <div><p className="text-slate-500">Total</p><p className="font-bold">{plan.summary.total}</p></div>
                      <div><p className="text-slate-500">Pendientes</p><p className="font-bold text-blue-700 dark:text-blue-300">{plan.summary.pending}</p></div>
                      <div><p className="text-slate-500">Bytes pendientes</p><p className="font-bold">{formatBytes(plan.summary.pendingBytes)}</p></div>
                      <div><p className="text-slate-500">Ya migrados</p><p className="font-bold text-emerald-700 dark:text-emerald-300">{plan.summary.alreadyMigrated}</p></div>
                      <div><p className="text-slate-500">Duplicados</p><p className="font-bold">{plan.summary.duplicates}</p></div>
                      <div><p className="text-slate-500">Errores</p><p className="font-bold text-amber-700 dark:text-amber-300">{plan.summary.errors}</p></div>
                    </div>
                    <p className="mt-3 text-slate-500">Destino: público <strong>{providerLabel(plan.targets.public)}</strong> · privado <strong>{providerLabel(plan.targets.private)}</strong></p>
                    {plan.errors.length > 0 && <div className="mt-3 space-y-1 rounded border border-amber-200 bg-amber-50 p-2 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{plan.errors.slice(0, 10).map((err, index) => <p key={index}>{err.key}: {err.error}</p>)}</div>}
                    <ul className="mt-3 list-disc space-y-1 pl-4 text-slate-500">{plan.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
                  </div>
                )}
                {runResult && (
                  <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                    <p className="font-semibold">Lote {runResult.batchId} · migrados {runResult.summary.migrated}/{runResult.summary.attempted} · errores {runResult.summary.errors}</p>
                    <p className="mt-1">Originales locales intactos: {runResult.localOriginalsIntact ? "sí" : "no"} · Bytes migrados: {formatBytes(runResult.summary.migratedBytes)}</p>
                    {runResult.errors.length > 0 && <div className="mt-2 space-y-1">{runResult.errors.slice(0, 10).map((err, index) => <p key={index}>{err.key}: {err.error}</p>)}</div>}
                  </div>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <select value={rollbackBatchId} onChange={(e) => setRollbackBatchId(e.target.value)} className="min-w-[16rem] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"><option value="">Selecciona lote migrado…</option>{overview.inventory.migrationBatches.map((batch) => <option key={batch.batchId} value={batch.batchId}>{batch.batchId} ({batch.count})</option>)}</select>
                  <ActionButton variant="danger" onClick={() => setConfirmRollbackOpen(true)} disabled={migrationBusy || !rollbackBatchId}>Rollback de lote</ActionButton>
                </div>
              </Card>
            </>
          )}

          {isSuperAdmin && (
            <Card hover={false} className="p-5">
              <div className="mb-4 flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-slate-500" /><h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Reconciliación Commerce ↔ UNYX Storage</h2></div>
              <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                Diagnóstico dry-run de inconsistencias: referencias locales sin objeto remoto, objetos sin referencia local, eliminaciones pendientes/fallidas, cargas incompletas, checksums y versiones inconsistentes. No elimina archivos huérfanos automáticamente ni interviene otros clientes/sitios. Las acciones de reintento son explícitas y auditadas.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <select value={reconVisibility} onChange={(e) => setReconVisibility(e.target.value as typeof reconVisibility)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"><option value="all">Públicos y privados</option><option value="public">Públicos</option><option value="private">Privados</option></select>
                <select value={reconType} onChange={(e) => setReconType(e.target.value as typeof reconType)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"><option value="all">Todos los tipos</option><option value="media">Multimedia</option><option value="digital">Digital</option><option value="object">Objetos</option><option value="deletion">Eliminaciones</option><option value="version">Versiones</option></select>
                <ActionButton variant="secondary" onClick={() => void runReconciliation()} disabled={reconBusy}>{reconBusy ? "Procesando…" : "Ejecutar diagnóstico (dry-run)"}</ActionButton>
              </div>
              {reconReport && (
                <div className="mt-4 space-y-3">
                  <div className="grid gap-2 rounded-lg border border-slate-200 p-3 text-xs sm:grid-cols-4 dark:border-slate-800">
                    <div><p className="text-slate-500">Hallazgos</p><p className="font-bold">{reconReport.summary.total}</p></div>
                    <div><p className="text-slate-500">Errores</p><p className="font-bold text-rose-700 dark:text-rose-300">{reconReport.summary.errors}</p></div>
                    <div><p className="text-slate-500">Avisos</p><p className="font-bold text-amber-700 dark:text-amber-300">{reconReport.summary.warnings}</p></div>
                    <div><p className="text-slate-500">Informativos</p><p className="font-bold text-slate-700 dark:text-slate-300">{reconReport.summary.info}</p></div>
                  </div>
                  <div className="space-y-1 text-[11px] text-slate-500">
                    {reconReport.limitations.map((note, index) => <p key={index}>• {note}</p>)}
                  </div>
                  {reconReport.findings.length === 0 ? <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-800">Sin inconsistencias para los filtros seleccionados.</p> : (
                    <div className="max-h-80 space-y-2 overflow-auto">
                      {reconReport.findings.map((finding) => (
                        <div key={finding.id} className={`rounded-lg border p-3 text-xs ${finding.severity === "error" ? "border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/5" : finding.severity === "warning" ? "border-amber-200 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/5" : "border-slate-200 dark:border-slate-800"}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold">{finding.category} · {finding.entityType}{finding.entityId ? ` · ${finding.entityId}` : ""}</p>
                            <span className="text-[10px] uppercase text-slate-500">{finding.severity} · {finding.visibility}</span>
                          </div>
                          <p className="mt-1 text-slate-700 dark:text-slate-300">{finding.detail}</p>
                          <p className="mt-1 text-slate-500">{finding.recommendation}</p>
                          {finding.retryable && finding.jobId && (
                            <div className="mt-2 flex justify-end"><ActionButton size="sm" variant="secondary" onClick={() => setRetryJobId(finding.jobId!)} disabled={reconBusy}>Reintentar eliminación</ActionButton></div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {reconReport.deletionJobs.length > 0 && (
                    <div>
                      <p className="mb-1 text-xs font-semibold">Historial de eliminaciones ({reconReport.deletionJobs.length})</p>
                      <div className="max-h-40 overflow-auto rounded border border-slate-200 text-[11px] dark:border-slate-800">
                        {reconReport.deletionJobs.map((job) => (
                          <div key={job.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 px-2 py-1.5 last:border-b-0 dark:border-slate-800">
                            <span>{job.entityType} · {job.objectKey} · intentos {job.attempts}</span>
                            <span className={job.state === "COMPLETED" ? "text-emerald-600" : job.state === "FAILED" ? "text-rose-600" : "text-amber-600"}>{job.state}{job.lastErrorCode ? ` (${job.lastErrorCode})` : ""}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {reconReport.history.length > 0 && (
                    <div>
                      <p className="mb-1 text-xs font-semibold">Auditoría reciente ({reconReport.history.length})</p>
                      <div className="max-h-32 overflow-auto rounded border border-slate-200 text-[11px] dark:border-slate-800">
                        {reconReport.history.slice(0, 25).map((entry) => (
                          <div key={entry.id} className="flex justify-between gap-2 border-b border-slate-100 px-2 py-1.5 last:border-b-0 dark:border-slate-800">
                            <span>{entry.action}</span><span className="text-slate-500">{new Date(entry.createdAt).toLocaleString("es-EC")}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
              <ConfirmDialog open={Boolean(retryJobId)} title="Reintentar eliminación" message={<>Se reintentará la eliminación del objeto asociado al job <strong>{retryJobId}</strong>. Si Storage vuelve a rechazarla, la referencia local se conserva. Si el objeto remoto ya fue eliminado, se completará la limpieza local. La acción queda auditada.</>} confirmLabel="Reintentar eliminación" tone="primary" busy={reconBusy} onClose={() => setRetryJobId(null)} onConfirm={retryReconciliationJob} />
            </Card>
          )}

          <ConfirmDialog open={confirmRunOpen} title="Ejecutar migración a UNYX Storage" message={<>Se migrarán {plan?.summary.pending ?? 0} archivo(s) pendientes según el último inventario. Los archivos locales originales no se eliminarán. El lote quedará identificado para rollback.</>} confirmLabel="Ejecutar migración" tone="primary" busy={migrationBusy} onClose={() => setConfirmRunOpen(false)} onConfirm={executeMigration} />
          <ConfirmDialog open={confirmRollbackOpen} title="Rollback de migración" message={<>Se retirarán las referencias migradas del lote <strong>{rollbackBatchId}</strong> para volver a leer los archivos locales. Los originales locales permanecen; los objetos remotos no se eliminan automáticamente.</>} confirmLabel="Revertir lote" busy={migrationBusy} onClose={() => setConfirmRollbackOpen(false)} onConfirm={executeRollback} />
        </>
      )}
    </div>
  );
}
