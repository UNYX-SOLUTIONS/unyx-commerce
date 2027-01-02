const SENSITIVE_QUERY_KEY_PATTERN = /([?&](?:token|access_token|refresh_token|id_token|jwt|auth|authorization|api[_-]?key|key|secret|signature|password)=)[^&#\s"'<>]*/gi;

/**
 * Redacta credenciales y tokens en textos destinados a logs o errores.
 * No debe usarse para modificar payloads de negocio, solo diagnóstico/seguridad.
 */
export function redactSensitiveText(input: string): string {
  return String(input ?? "")
    .replace(SENSITIVE_QUERY_KEY_PATTERN, "$1[REDACTED]")
    .replace(/(Authorization:\s*Bearer\s+)[^\s"',;]+/gi, "$1[REDACTED]")
    .replace(/(\bBearer\s+)[A-Za-z0-9._~+/-]{8,}=*/g, "$1[REDACTED]")
    .replace(/\bunyx_[A-Za-z0-9._-]{6,}\b/g, "[REDACTED_UNYX_KEY]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]")
    .replace(/((?:password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|token)\s*[=:]\s*)([^\s,;&"'<>]+)/gi, "$1[REDACTED]");
}

export function sanitizeRequestUrl(url: string): string {
  return redactSensitiveText(url);
}
