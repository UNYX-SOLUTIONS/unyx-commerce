const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function isDateString(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m! - 1 && date.getUTCDate() === d;
}

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function utcToLocalParts(date: Date, timeZone: string): LocalParts {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

function offsetMs(date: Date, timeZone: string): number {
  const p = utcToLocalParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Convierte una fecha/hora local de una zona IANA a instante UTC.
 * Devuelve null si el horario local no existe (salto de horario de verano).
 */
export function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): Date | null {
  if (!isValidTimeZone(timeZone)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const target = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = target;
  for (let i = 0; i < 4; i += 1) {
    const offset = offsetMs(new Date(guess), timeZone);
    const next = target - offset;
    if (next === guess) break;
    guess = next;
  }
  const verify = utcToLocalParts(new Date(guess), timeZone);
  if (
    verify.year !== year ||
    verify.month !== month ||
    verify.day !== day ||
    verify.hour !== hour ||
    verify.minute !== minute
  ) {
    return null;
  }
  return new Date(guess);
}

export function dateStringToUtcDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function utcDateToDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = dateStringToUtcDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return utcDateToDateString(d);
}

export function dayOfWeekFromDate(date: string): number {
  return dateStringToUtcDate(date).getUTCDay();
}

export function enumerateDates(from: string, to: string): string[] {
  const dates: string[] = [];
  let current = from;
  let guard = 0;
  while (current <= to && guard < 400) {
    dates.push(current);
    current = addDays(current, 1);
    guard += 1;
  }
  return dates;
}

export function localDateString(date: Date, timeZone: string): string {
  const p = utcToLocalParts(date, timeZone);
  return formatDateParts(p.year, p.month, p.day);
}

export function formatDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function localMinutesToUtc(date: string, minutes: number, timeZone: string): Date | null {
  if (minutes < 0 || minutes > 1440) return null;
  const nextDate = minutes === 1440 ? addDays(date, 1) : date;
  const effective = minutes === 1440 ? 0 : minutes;
  const [year, month, day] = nextDate.split("-").map(Number);
  return zonedToUtc(year!, month!, day!, Math.floor(effective / 60), effective % 60, timeZone);
}

export function formatLocalTime(date: Date, timeZone: string): string {
  const p = utcToLocalParts(date, timeZone);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function formatLocalDateTime(date: Date, timeZone: string): string {
  const p = utcToLocalParts(date, timeZone);
  return `${formatDateParts(p.year, p.month, p.day)} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function formatReadableDate(date: Date, timeZone: string, locale = "es-EC"): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function formatReadableTime(date: Date, timeZone: string, locale = "es-EC"): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function parseMinutes(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return Number.NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59) return Number.NaN;
  if (hours === 24 && minutes !== 0) return Number.NaN;
  return hours * 60 + minutes;
}

export function formatMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function isValidMinuteRange(startMinute: number, endMinute: number): boolean {
  return Number.isInteger(startMinute) && Number.isInteger(endMinute) && startMinute >= 0 && endMinute <= 1440 && startMinute < endMinute;
}
