import { formatReadableDate, formatReadableTime } from "./bookings.time.js";

export interface IcsBookingInput {
  id: string;
  bookingNumber: string;
  status: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  productName: string;
  modality: string;
  meetingUrl?: string | null;
  rescheduleCount: number;
  cancelled: boolean;
  siteName?: string | null;
  organizerEmail?: string | null;
  instructions?: string | null;
}

function icsEscape(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r/g, "")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function icsFold(line: string): string {
  if (line.length <= 75) return line;
  const chunks: string[] = [];
  let current = line;
  while (current.length > 75) {
    chunks.push(current.slice(0, 75));
    current = current.slice(75);
  }
  chunks.push(current);
  return chunks.map((chunk, index) => (index === 0 ? chunk : ` ${chunk}`)).join("\r\n");
}

function compactUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildBookingIcs(input: IcsBookingInput): string {
  const localDate = formatReadableDate(input.startsAt, input.timezone);
  const localStart = formatReadableTime(input.startsAt, input.timezone);
  const localEnd = formatReadableTime(input.endsAt, input.timezone);
  const modalityLabel = input.modality === "IN_PERSON" ? "Presencial" : input.modality === "HYBRID" ? "Híbrida" : "Virtual";
  const descriptionParts = [
    `Reserva ${input.bookingNumber}`,
    `Servicio: ${input.productName}`,
    `Fecha y hora local (${input.timezone}): ${localDate}, ${localStart} - ${localEnd}`,
    `Modalidad: ${modalityLabel}`,
  ];
  if (input.meetingUrl) descriptionParts.push(`Enlace de reunión: ${input.meetingUrl}`);
  if (input.instructions) descriptionParts.push(input.instructions);
  descriptionParts.push("Este archivo es una exportación de solo lectura; no sincroniza automáticamente con calendarios externos.");

  const method = input.cancelled ? "CANCEL" : "PUBLISH";
  const status = input.cancelled ? "CANCELLED" : "CONFIRMED";
  const sequence = Math.max(0, input.rescheduleCount) + (input.cancelled ? 1 : 0);
  const uid = `booking-${input.id}@unyx-commerce`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//UNYX SOLUTIONS//UNYX Commerce Bookings//ES",
    `CALSCALE:GREGORIAN`,
    `METHOD:${method}`,
    `X-WR-TIMEZONE:${input.timezone}`,
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${compactUtc(new Date())}`,
    `DTSTART:${compactUtc(input.startsAt)}`,
    `DTEND:${compactUtc(input.endsAt)}`,
    `SEQUENCE:${sequence}`,
    `STATUS:${status}`,
    `SUMMARY:${icsEscape(`${input.productName} · ${input.bookingNumber}`)}`,
    `DESCRIPTION:${icsEscape(descriptionParts.join("\n"))}`,
    `LOCATION:${icsEscape(modalityLabel)}`,
    input.siteName ? `ORGANIZER;CN=${icsEscape(input.siteName)}${input.organizerEmail ? `:mailto:${input.organizerEmail}` : ""}` : "ORGANIZER;CN=UNYX Commerce:mailto:no-reply@unyxsolutions.invalid",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

export function icsFileName(bookingNumber: string): string {
  return `reserva-${bookingNumber.replace(/[^A-Za-z0-9_-]/g, "")}.ics`;
}
