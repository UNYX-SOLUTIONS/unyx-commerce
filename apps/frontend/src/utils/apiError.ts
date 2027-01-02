interface ApiValidationIssue {
  path?: Array<string | number>;
  message?: string;
}

interface ApiErrorData {
  error?: string;
  message?: string;
  code?: string;
  requestId?: string;
  correlationId?: string;
  details?: ApiValidationIssue[];
}

function formatDetails(details: ApiValidationIssue[] | undefined): string {
  if (!Array.isArray(details) || details.length === 0) return "";
  const items = details
    .map((issue) => {
      const path = Array.isArray(issue.path) && issue.path.length > 0 ? issue.path.join(".") : "";
      const message = issue.message || "Valor inválido";
      return path ? `${path}: ${message}` : message;
    })
    .slice(0, 5);
  return items.length > 0 ? ` (${items.join("; ")})` : "";
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  const apiError = error as {
    response?: { data?: ApiErrorData };
    message?: string;
  };
  const data = apiError?.response?.data;

  const message =
    (data?.error || data?.message || apiError?.message || fallback) +
    formatDetails(data?.details);
  const ref = data?.requestId || data?.correlationId;
  if (ref && !message.includes(ref)) return `${message} [Ref: ${ref}]`;
  const knownMessages: Record<string, string> = {
    UPLOAD_ERROR: "El archivo supera el tamaño máximo permitido por el servidor. Revisa el límite vigente.",
    UNYX_STORAGE_AUTH_ERROR: "Credencial inválida o permisos insuficientes en el almacenamiento.",
    UNYX_STORAGE_FORBIDDEN: "Permisos insuficientes en el almacenamiento (revisa scopes como files:delete).",
    UNYX_STORAGE_RATE_LIMITED: "El proveedor limitó temporalmente las solicitudes; reintenta en unos segundos.",
    UNYX_STORAGE_UNAVAILABLE: "Proveedor de almacenamiento no disponible; reintenta o revisa la conexión.",
    UNYX_STORAGE_INTEGRITY_ERROR: "Error de integridad del archivo en el almacenamiento.",
    TOKEN_IN_QUERY_NOT_ALLOWED: "No se aceptan tokens en la URL; vuelve a iniciar sesión para descargar.",
    SESSION_INVALIDATED: "La sesión fue invalidada; inicia sesión nuevamente.",
    ASSET_NOT_FOUND: "El archivo solicitado no existe o no pertenece a este sitio.",
    ASSET_CORRUPTED: "El archivo no supera la verificación de integridad.",
    FILE_NOT_FOUND: "El archivo no se encuentra en el almacenamiento.",
  };
  if (!data?.error && !data?.message && data?.code && knownMessages[data.code]) return knownMessages[data.code]!;
  return message;
}
