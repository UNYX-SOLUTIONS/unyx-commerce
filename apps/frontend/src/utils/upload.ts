import { api } from "@/config/api";

export type UploadPhase = "preparing" | "uploading" | "processing" | "verifying" | "completed" | "cancelled" | "error";

export interface UploadProgressUpdate {
  phase: UploadPhase;
  loaded: number;
  total: number;
  percent: number;
}

export interface UploadRequestContext {
  signal: AbortSignal;
  correlationId: string;
  timeoutMs: number;
  onProgress: (update: UploadProgressUpdate) => void;
}

export function createCorrelationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `upl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getUploadTimeoutMs(fileSizeBytes: number): number {
  const configuredRaw = import.meta.env.VITE_UPLOAD_TIMEOUT_MS;
  const configured = Number(configuredRaw);
  if (Number.isFinite(configured) && configured >= 30000) return configured;
  // Separado del timeout normal de 15 s: base 2 min + margen por tamaño (evita abortar subidas reales).
  const sizeAllowance = Math.ceil(fileSizeBytes / (20 * 1024)) * 1000;
  return Math.min(1_800_000, Math.max(120_000, 120_000 + sizeAllowance));
}

export function isUploadCancelledError(error: unknown): boolean {
  const candidate = error as { code?: string; name?: string; message?: string };
  return candidate?.code === "ERR_CANCELED" || candidate?.name === "CanceledError" || candidate?.name === "AbortError" || /canceled|cancelled|aborted/i.test(candidate?.message ?? "");
}

export function attachCorrelation(error: unknown, correlationId: string): unknown {
  if (error && typeof error === "object") {
    (error as { correlationId?: string }).correlationId = correlationId;
  }
  return error;
}

export async function uploadFileWithProgress<T>(input: {
  url: string;
  params?: Record<string, unknown>;
  form: FormData;
  file: File;
  signal: AbortSignal;
  correlationId?: string;
  onProgress: (update: UploadProgressUpdate) => void;
}): Promise<T> {
  const correlationId = input.correlationId ?? createCorrelationId();
  const timeoutMs = getUploadTimeoutMs(input.file.size);
  const total = input.file.size;
  input.onProgress({ phase: "uploading", loaded: 0, total, percent: 0 });
  try {
    const { data } = await api.post<T>(input.url, input.form, {
      params: input.params,
      signal: input.signal,
      timeout: timeoutMs,
      headers: { "X-Request-Id": correlationId, "X-Correlation-Id": correlationId },
      onUploadProgress: (event) => {
        const eventTotal = typeof event.total === "number" && event.total > 0 ? event.total : total;
        const loaded = Math.min(typeof event.loaded === "number" ? event.loaded : 0, eventTotal);
        const percent = eventTotal > 0 ? Math.min(100, Math.round((loaded / eventTotal) * 100)) : 0;
        input.onProgress({
          phase: loaded >= eventTotal ? "processing" : "uploading",
          loaded,
          total: eventTotal,
          percent,
        });
      },
    });
    input.onProgress({ phase: "verifying", loaded: total, total, percent: 100 });
    return data;
  } catch (error) {
    throw attachCorrelation(error, correlationId);
  }
}

export function describeUploadError(error: unknown, fallback: string): string {
  const candidate = error as {
    code?: string;
    message?: string;
    correlationId?: string;
    response?: { status?: number; data?: { error?: string; code?: string; requestId?: string; correlationId?: string } };
  };
  if (isUploadCancelledError(error)) return "Carga cancelada por el usuario.";
  const data = candidate?.response?.data;
  const code = data?.code ?? candidate?.code;
  const status = candidate?.response?.status;
  let message = data?.error || candidate?.message || fallback;
  if (code === "UPLOAD_ERROR") message = "El archivo supera el tamaño máximo permitido por el servidor. Revisa el límite vigente.";
  else if (code === "FILE_TOO_LARGE" || code === "DIGITAL_FILE_TOO_LARGE") message = data?.error || "El archivo supera el tamaño máximo permitido.";
  else if (code === "UNSUPPORTED_FILE_TYPE" || code === "UNSUPPORTED_DIGITAL_FILE") message = data?.error || "Formato no permitido.";
  else if (code === "UNYX_STORAGE_AUTH_ERROR" || code === "UNYX_STORAGE_FORBIDDEN") message = data?.error || "Credencial inválida o permisos insuficientes en el almacenamiento.";
  else if (code === "UNYX_STORAGE_RATE_LIMITED" || status === 429) message = data?.error || "El proveedor limitó temporalmente las solicitudes; reintenta en unos segundos.";
  else if (code === "UNYX_STORAGE_UNAVAILABLE" || code === "ECONNABORTED" || code === "ETIMEDOUT" || status === 504) message = "Tiempo de espera agotado o proveedor no disponible. Puedes reintentar o verificar el estado antes de repetir la carga.";
  else if (code === "UNYX_STORAGE_INTEGRITY_ERROR" || code === "ASSET_CORRUPTED") message = data?.error || "Error de integridad del archivo.";
  else if (code === "UPLOAD_PERSISTENCE_FAILED") message = data?.error || "La carga llegó al almacenamiento pero no pudo registrarse.";
  const ref = data?.requestId || data?.correlationId || candidate?.correlationId;
  return ref ? `${message} [Ref: ${ref}]` : message;
}

export const UPLOAD_PHASE_LABELS: Record<UploadPhase, string> = {
  preparing: "Preparando",
  uploading: "Subiendo",
  processing: "Procesando",
  verifying: "Verificando",
  completed: "Completado",
  cancelled: "Cancelado",
  error: "Error",
};
