import { api } from "@/config/api";
import { attachCorrelation, createCorrelationId, isUploadCancelledError } from "@/utils/upload";

export interface DownloadProgressUpdate {
  loaded: number;
  total: number;
  percent: number;
}

export interface DownloadedFile {
  blob: Blob;
  filename: string;
  contentType: string;
}

export function getDownloadTimeoutMs(fileSizeBytes: number): number {
  const configuredRaw = import.meta.env.VITE_DOWNLOAD_TIMEOUT_MS;
  const configured = Number(configuredRaw);
  if (Number.isFinite(configured) && configured >= 30000) return configured;
  const sizeAllowance = Math.ceil(fileSizeBytes / (20 * 1024)) * 1000;
  return Math.min(1_800_000, Math.max(120_000, 120_000 + sizeAllowance));
}

export function parseContentDispositionFilename(header: string | null | undefined): string | null {
  if (!header) return null;
  const extended = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(header);
  if (extended?.[1]) {
    const raw = extended[1].trim().replace(/^"|"$/g, "");
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  const quoted = /filename\s*=\s*"((?:\\.|[^"\\])*)"/i.exec(header);
  if (quoted?.[1]) return quoted[1].replace(/\\(.)/g, "$1");
  const plain = /filename\s*=\s*([^;]+)/i.exec(header);
  if (plain?.[1]) return plain[1].trim().replace(/^"|"$/g, "");
  return null;
}

function parseErrorPayloadFromText(text: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
  } catch {
    // texto plano
  }
  return { error: "Respuesta inválida del servidor al descargar el archivo." };
}

export async function downloadAuthenticatedFile(input: {
  url: string;
  params?: Record<string, unknown>;
  fallbackFileName: string;
  expectedSizeBytes?: number;
  signal?: AbortSignal;
  onProgress?: (update: DownloadProgressUpdate) => void;
}): Promise<DownloadedFile> {
  const controller = new AbortController();
  const signal = input.signal ?? controller.signal;
  const correlationId = createCorrelationId();
  const total = input.expectedSizeBytes ?? 0;
  input.onProgress?.({ loaded: 0, total, percent: 0 });
  try {
    const response = await api.get<Blob>(input.url, {
      params: input.params,
      responseType: "blob",
      signal,
      timeout: getDownloadTimeoutMs(input.expectedSizeBytes ?? 0),
      headers: { "X-Request-Id": correlationId, "X-Correlation-Id": correlationId },
      onDownloadProgress: (event) => {
        const eventTotal = typeof event.total === "number" && event.total > 0 ? event.total : total;
        const loaded = typeof event.loaded === "number" ? event.loaded : 0;
        const percent = eventTotal > 0 ? Math.min(100, Math.round((loaded / eventTotal) * 100)) : 0;
        input.onProgress?.({ loaded, total: eventTotal, percent });
      },
    });
    const contentType = String(response.headers["content-type"] ?? response.data.type ?? "");
    if (/application\/json/i.test(contentType) || /text\/html/i.test(contentType)) {
      const text = await response.data.text();
      const payload = parseErrorPayloadFromText(text);
      throw {
        correlationId,
        response: { status: response.status, data: { ...payload, requestId: payload.requestId ?? correlationId } },
        message: String(payload.error ?? "Respuesta inválida del servidor al descargar el archivo."),
      };
    }
    if (response.data.size === 0) {
      throw { correlationId, message: "El archivo descargado está vacío.", response: { status: 502, data: { code: "EMPTY_DOWNLOAD", error: "El archivo descargado está vacío.", requestId: correlationId } } };
    }
    const filename = parseContentDispositionFilename(String(response.headers["content-disposition"] ?? "")) ?? input.fallbackFileName ?? "archivo";
    input.onProgress?.({ loaded: response.data.size, total: response.data.size, percent: 100 });
    return { blob: response.data, filename, contentType };
  } catch (error) {
    if (isUploadCancelledError(error)) throw error;
    const candidate = error as { response?: { data?: unknown; status?: number }; message?: string };
    if (candidate?.response?.data instanceof Blob) {
      const text = await candidate.response.data.text().catch(() => "");
      const payload = parseErrorPayloadFromText(text);
      candidate.response.data = { ...payload, requestId: payload.requestId ?? (payload.correlationId ?? correlationId) };
      if (!candidate.message && typeof payload.error === "string") candidate.message = payload.error;
    }
    throw attachCorrelation(candidate, correlationId);
  }
}

export function saveBlobAsFile(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename || "archivo";
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Libera la Object URL después de iniciar la descarga del navegador.
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
