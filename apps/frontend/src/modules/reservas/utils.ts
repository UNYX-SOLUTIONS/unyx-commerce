export const BOOKING_STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: "Pendiente de pago",
  CONFIRMED: "Confirmada",
  RESCHEDULED: "Reprogramada",
  COMPLETED: "Completada",
  CANCELLED: "Cancelada",
  EXPIRED: "Expirada",
  NO_SHOW: "No asistió",
  PENDING_RESOLUTION: "Pendiente de resolución",
};

export const BOOKING_STATUS_TONES: Record<string, string> = {
  PENDING_PAYMENT: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
  CONFIRMED: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  RESCHEDULED: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300",
  COMPLETED: "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  CANCELLED: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300",
  EXPIRED: "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400",
  NO_SHOW: "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-300",
  PENDING_RESOLUTION: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-500/30 dark:bg-fuchsia-500/10 dark:text-fuchsia-300",
};

export const BOOKING_MODALITY_LABELS: Record<string, string> = {
  VIRTUAL: "Virtual",
  IN_PERSON: "Presencial",
  HYBRID: "Híbrida",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  PROCESSING: "Procesando",
  AUTHORIZED: "Autorizado",
  PAID: "Pagado",
  FAILED: "Fallido",
  CANCELLED: "Cancelado",
  EXPIRED: "Expirado",
  VOIDED: "Anulado",
  PARTIALLY_REFUNDED: "Reembolso parcial",
  REFUNDED: "Reembolsado",
  UNCERTAIN: "Incierto",
};

export const RESOURCE_TYPE_LABELS: Record<string, string> = {
  PERSON: "Persona / profesional",
  ROOM: "Sala",
  SPACE: "Espacio",
  EQUIPMENT: "Equipo",
  OTHER: "Otro",
};

export const EXCEPTION_TYPE_LABELS: Record<string, string> = {
  UNAVAILABLE: "No disponible",
  VACATION: "Vacaciones",
  BLOCKED: "Fecha bloqueada",
  CUSTOM_HOURS: "Horario personalizado",
};

export const DAY_LABELS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

export function formatMoneyCents(cents: number | null | undefined, currency = "USD"): string {
  if (cents === null || cents === undefined) return "Precio pendiente";
  return new Intl.NumberFormat("es-EC", { style: "currency", currency: currency || "USD" }).format(cents / 100);
}

export function formatBookingDateTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("es-EC", {
      timeZone,
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function formatTimeInZone(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("es-EC", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}

export function formatDateInZone(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("es-EC", { timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleDateString();
  }
}

export function toDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function fromDateInput(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

export function addDaysInput(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function minutesToTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function timeToMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function parseLocalDateTimeToUtc(value: string, timeZone: string): string | null {
  if (!value) return null;
  const [datePart, timePart] = value.split("T");
  if (!datePart || !timePart) return null;
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm] = timePart.slice(0, 5).split(":").map(Number);
  const target = Date.UTC(y!, (m ?? 1) - 1, d ?? 1, hh ?? 0, mm ?? 0, 0);
  // Convertir medianoche local a UTC iterando el offset de la zona.
  const offsetAt = (ms: number) => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second")) - Math.floor(ms / 1000) * 1000;
  };
  let guess = target;
  for (let i = 0; i < 4; i += 1) {
    const next = target - offsetAt(guess);
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess).toISOString();
}

export function serviceColor(serviceId: string): string {
  const palette = [
    "border-l-[#390c0e] bg-[#390c0e]/10 text-[#390c0e] dark:text-rose-200",
    "border-l-amber-500 bg-amber-500/10 text-amber-800 dark:text-amber-200",
    "border-l-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
    "border-l-blue-500 bg-blue-500/10 text-blue-800 dark:text-blue-200",
    "border-l-violet-500 bg-violet-500/10 text-violet-800 dark:text-violet-200",
    "border-l-rose-500 bg-rose-500/10 text-rose-800 dark:text-rose-200",
  ];
  let hash = 0;
  for (let i = 0; i < serviceId.length; i += 1) hash = (hash * 31 + serviceId.charCodeAt(i)) >>> 0;
  return palette[hash % palette.length]!;
}

export function fieldClass(): string {
  return "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
}

export function labelClass(): string {
  return "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400";
}
