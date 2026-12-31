import { describe, expect, it } from "vitest";
import {
  BOOKING_STATUS_LABELS,
  formatMoneyCents,
  formatTimeInZone,
  minutesToTime,
  parseLocalDateTimeToUtc,
  timeToMinutes,
} from "./utils";

describe("utilidades de reservas", () => {
  it("formatea importes y estados operativos", () => {
    expect(formatMoneyCents(8500, "USD")).toContain("85,00");
    expect(formatMoneyCents(null)).toBe("Precio pendiente");
    expect(BOOKING_STATUS_LABELS.CONFIRMED).toBe("Confirmada");
    expect(BOOKING_STATUS_LABELS.PENDING_RESOLUTION).toBe("Pendiente de resolución");
  });
  it("convierte horas locales y minutos", () => {
    expect(timeToMinutes("09:30")).toBe(570);
    expect(minutesToTime(570)).toBe("09:30");
    expect(minutesToTime(0)).toBe("00:00");
  });
  it("convierte una hora local de America/Guayaquil a UTC sin depender del navegador", () => {
    expect(parseLocalDateTimeToUtc("2027-01-06T09:00", "America/Guayaquil")).toBe("2027-01-06T14:00:00.000Z");
    expect(parseLocalDateTimeToUtc("2027-01-06T09:00", "Europe/Madrid")).toBe("2027-01-06T08:00:00.000Z");
  });
  it("muestra horarios en la zona horaria indicada", () => {
    expect(formatTimeInZone("2027-01-06T14:00:00.000Z", "America/Guayaquil")).toBe("09:00");
    expect(formatTimeInZone("2027-01-06T14:00:00.000Z", "Europe/Madrid")).toBe("15:00");
  });
});
