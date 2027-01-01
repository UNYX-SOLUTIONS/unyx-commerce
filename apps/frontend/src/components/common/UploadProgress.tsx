import { AlertTriangle, CheckCircle2, RotateCcw, X, XCircle } from "lucide-react";
import { formatBytes } from "@/modules/comun/utils/labels";
import { UPLOAD_PHASE_LABELS, type UploadPhase } from "@/utils/upload";

export interface UploadTaskView {
  fileName: string;
  fileSize: number;
  phase: UploadPhase;
  loaded: number;
  percent: number;
  error?: string;
}

export default function UploadProgress({
  task,
  onCancel,
  onRetry,
  onDismiss,
}: {
  task: UploadTaskView | null;
  onCancel?: () => void;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  if (!task) return null;
  const active = task.phase === "preparing" || task.phase === "uploading" || task.phase === "processing" || task.phase === "verifying";
  const canCancel = active && Boolean(onCancel);
  const canRetry = (task.phase === "error" || task.phase === "cancelled") && Boolean(onRetry);
  const tone = task.phase === "completed"
    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
    : task.phase === "error"
      ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
      : task.phase === "cancelled"
        ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        : "border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-100";
  const safePercent = Math.max(0, Math.min(100, Math.round(task.percent)));
  return (
    <div className={`space-y-2 rounded-xl border p-3 text-xs ${tone}`} role="status" aria-live="polite">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold" title={task.fileName}>{task.fileName}</p>
          <p className="opacity-80">
            {formatBytes(task.fileSize)} · {UPLOAD_PHASE_LABELS[task.phase]} · {task.phase === "uploading" || task.phase === "processing" ? `${safePercent}% (${formatBytes(task.loaded)} de ${formatBytes(task.fileSize)})` : `${task.loaded ? formatBytes(task.loaded) : "0 B"}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {task.phase === "completed" && <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          {task.phase === "error" && <XCircle className="h-4 w-4" aria-hidden="true" />}
          {task.phase === "cancelled" && <AlertTriangle className="h-4 w-4" aria-hidden="true" />}
          {canCancel && (
            <button type="button" onClick={onCancel} className="inline-flex items-center gap-1 rounded border border-current/30 px-2 py-1 font-semibold hover:bg-white/40" title="Cancelar carga">
              <X className="h-3 w-3" aria-hidden="true" /> Cancelar
            </button>
          )}
          {canRetry && (
            <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 rounded border border-current/30 px-2 py-1 font-semibold hover:bg-white/40" title="Reintentar carga">
              <RotateCcw className="h-3 w-3" aria-hidden="true" /> Reintentar
            </button>
          )}
          {!active && onDismiss && (
            <button type="button" onClick={onDismiss} className="inline-flex items-center rounded border border-current/30 px-2 py-1 font-semibold hover:bg-white/40" title="Cerrar detalle de carga" aria-label="Cerrar detalle de carga">
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
        <div
          className={`h-full rounded-full transition-all ${task.phase === "error" ? "bg-rose-500" : task.phase === "cancelled" ? "bg-amber-500" : task.phase === "completed" ? "bg-emerald-500" : "bg-blue-600"}`}
          style={{ width: `${safePercent}%` }}
        />
      </div>
      {task.error && <p className="font-medium">{task.error}</p>}
    </div>
  );
}
