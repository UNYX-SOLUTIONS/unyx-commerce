import { AppError } from "../../middleware/errorHandler.js";

export const MEETING_PROVIDERS = [
  { id: "MANUAL", label: "Enlace manual autorizado", implemented: true },
  { id: "GOOGLE_MEET", label: "Google Meet", implemented: false, requiresOfficialCredentials: true },
  { id: "MICROSOFT_TEAMS", label: "Microsoft Teams", implemented: false, requiresOfficialCredentials: true },
  { id: "ZOOM", label: "Zoom", implemented: false, requiresOfficialCredentials: true },
] as const;

export type MeetingProviderId = (typeof MEETING_PROVIDERS)[number]["id"];

export function listMeetingProviders() {
  return MEETING_PROVIDERS.map((provider) => ({ ...provider }));
}

export function assertMeetingProviderSupported(provider: string) {
  const found = MEETING_PROVIDERS.find((item) => item.id === provider);
  if (!found) throw new AppError(400, "MEETING_PROVIDER_UNKNOWN", "Proveedor de reunión no reconocido");
  if (!found.implemented) {
    throw new AppError(
      409,
      "MEETING_PROVIDER_NOT_IMPLEMENTED",
      `${found.label} no está integrado: se requiere documentación oficial y credenciales autorizadas.`
    );
  }
  return found;
}

export function validateAuthorizedMeetingUrl(url: string): string {
  const trimmed = url.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(400, "INVALID_MEETING_URL", "El enlace de reunión no es una URL válida");
  }
  if (parsed.protocol !== "https:") {
    throw new AppError(400, "INVALID_MEETING_URL", "El enlace de reunión debe usar HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new AppError(400, "INVALID_MEETING_URL", "El enlace de reunión no debe incluir credenciales embebidas");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) {
    throw new AppError(400, "INVALID_MEETING_URL", "El enlace de reunión debe ser un enlace público autorizado");
  }
  return trimmed;
}

/**
 * Arquitectura de proveedores de reuniones: en esta fase solo existe el
 * aprovisionamiento manual autorizado. Los adaptadores externos quedan
 * declarados pero no se generan enlaces ficticios ni llamadas no autorizadas.
 */
export const meetingProviderRegistry = {
  MANUAL: {
    validateAndNormalize: validateAuthorizedMeetingUrl,
  },
  GOOGLE_MEET: null,
  MICROSOFT_TEAMS: null,
  ZOOM: null,
} as const;
