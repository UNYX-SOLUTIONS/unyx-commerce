import { describe, expect, it } from "vitest";
import { generateDaySlots, type SlotException, type SlotRule } from "../src/modules/bookings/bookings.availability.js";
import { addMinutes, formatLocalDateTime, formatLocalTime, localDateString, utcToLocalParts, zonedToUtc } from "../src/modules/bookings/bookings.time.js";

const rules: SlotRule[] = [1, 2, 3, 4, 5].flatMap((dayOfWeek) => [
  { dayOfWeek, startMinute: 9 * 60, endMinute: 12 * 60 },
  { dayOfWeek, startMinute: 14 * 60, endMinute: 17 * 60 },
]);

function baseInput(overrides: Partial<Parameters<typeof generateDaySlots>[0]> = {}) {
  return {
    date: "2027-01-04",
    timeZone: "America/Guayaquil",
    durationMinutes: 60,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    slotIntervalMinutes: 30,
    rules,
    exceptions: [] as SlotException[],
    occupied: [],
    now: new Date("2026-12-30T12:00:00.000Z"),
    minNoticeMinutes: 0,
    maxHorizonDays: 90,
    ...overrides,
  };
}

describe("motor de disponibilidad de reservas", () => {
  it("genera horarios para múltiples intervalos diarios y respeta pausas", () => {
    const slots = generateDaySlots(baseInput());
    expect(slots.length).toBe(10);
    expect(slots[0]?.localTime).toBe("09:00");
    expect(slots[4]?.localTime).toBe("11:00");
    expect(slots[5]?.localTime).toBe("14:00");
    expect(slots.some((slot) => slot.localTime === "12:30")).toBe(false);
    expect(slots.at(-1)?.localTime).toBe("16:00");
    expect(slots[0]?.startsAt).toBe("2027-01-04T14:00:00.000Z");
  });

  it("soporta duraciones diferentes y no genera horarios fuera del intervalo", () => {
    const slots90 = generateDaySlots(baseInput({ durationMinutes: 90, slotIntervalMinutes: 30, rules: [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 12 * 60 }] }));
    expect(slots90.map((slot) => slot.localTime)).toEqual(["09:00", "09:30", "10:00", "10:30"]);
    const withBuffer = generateDaySlots(baseInput({ durationMinutes: 90, bufferAfterMinutes: 30, slotIntervalMinutes: 30, rules: [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 12 * 60 }] }));
    expect(withBuffer.map((slot) => slot.localTime)).toEqual(["09:00", "09:30", "10:00"]);
  });

  it("incluye preparación y descanso en la ocupación efectiva", () => {
    const slots = generateDaySlots(baseInput({ bufferBeforeMinutes: 15, bufferAfterMinutes: 15, rules: [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 12 * 60 }] }));
    expect(slots.map((slot) => slot.localTime)).toEqual(["09:30", "10:00", "10:30"]);
    expect(slots[0]?.occupancyStartAt).toBe("2027-01-04T14:15:00.000Z");
    expect(slots[0]?.occupancyEndAt).toBe("2027-01-04T15:45:00.000Z");
  });

  it("bloquea solapamientos parciales con reservas existentes", () => {
    const occupied = [{ start: new Date("2027-01-04T15:30:00.000Z"), end: new Date("2027-01-04T16:15:00.000Z") }];
    const slots = generateDaySlots(baseInput({ occupied, rules: [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 12 * 60 }] }));
    // 09:30-10:30 y 10:00-11:00 se solapan parcialmente con 10:30-11:15; 11:00-12:00 también se solapa hasta 11:15.
    expect(slots.map((slot) => slot.localTime)).toEqual(["09:00", "09:30"]);
    const occupiedEndingEarly = generateDaySlots(baseInput({ occupied: [{ start: new Date("2027-01-04T15:30:00.000Z"), end: new Date("2027-01-04T16:00:00.000Z") }], rules: [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 12 * 60 }] }));
    expect(occupiedEndingEarly.map((slot) => slot.localTime)).toEqual(["09:00", "09:30", "11:00"]);
  });

  it("aplica excepciones de día no disponible, vacaciones, bloqueo parcial y horario personalizado", () => {
    const unavailable: SlotException[] = [{ type: "UNAVAILABLE", startDate: "2027-01-04", endDate: "2027-01-04" }];
    expect(generateDaySlots(baseInput({ exceptions: unavailable }))).toEqual([]);
    const vacation: SlotException[] = [{ type: "VACATION", startDate: "2027-01-01", endDate: "2027-01-10" }];
    expect(generateDaySlots(baseInput({ exceptions: vacation }))).toEqual([]);
    const partialBlock: SlotException[] = [{ type: "BLOCKED", startDate: "2027-01-04", endDate: "2027-01-04", startMinute: 10 * 60, endMinute: 11 * 60 }];
    const blockedSlots = generateDaySlots(baseInput({ exceptions: partialBlock, rules: [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 12 * 60 }] }));
    expect(blockedSlots.map((slot) => slot.localTime)).toEqual(["09:00", "11:00"]);
    const custom: SlotException[] = [{ type: "CUSTOM_HOURS", startDate: "2027-01-04", endDate: "2027-01-04", startMinute: 10 * 60, endMinute: 12 * 60 }];
    const customSlots = generateDaySlots(baseInput({ exceptions: custom }));
    expect(customSlots.map((slot) => slot.localTime)).toEqual(["10:00", "10:30", "11:00"]);
  });

  it("respeta anticipación mínima, horizonte máximo y fechas pasadas", () => {
    const now = new Date("2027-01-04T14:30:00.000Z"); // 09:30 local
    const slots = generateDaySlots(baseInput({ now, minNoticeMinutes: 120, rules: [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 13 * 60 }] }));
    expect(slots.map((slot) => slot.localTime)).toEqual(["11:30", "12:00"]);
    expect(generateDaySlots(baseInput({ date: "2027-01-03", now }))).toEqual([]);
    expect(generateDaySlots(baseInput({ date: "2027-05-01" }))).toEqual([]);
  });

  it("convierte zonas horarias IANA, límites de día y horario de verano", () => {
    expect(zonedToUtc(2026, 12, 31, 9, 0, "America/Guayaquil")?.toISOString()).toBe("2026-12-31T14:00:00.000Z");
    expect(zonedToUtc(2026, 3, 8, 2, 30, "America/New_York")).toBeNull();
    expect(zonedToUtc(2026, 3, 8, 3, 0, "America/New_York")?.toISOString()).toBe("2026-03-08T07:00:00.000Z");
    const fallBack = zonedToUtc(2026, 11, 1, 1, 30, "America/New_York");
    expect(fallBack).not.toBeNull();
    expect(utcToLocalParts(fallBack!, "America/New_York")).toMatchObject({ hour: 1, minute: 30 });
    expect(utcToLocalParts(fallBack!, "America/New_York").hour).toBe(1);
    const tokyo = zonedToUtc(2027, 1, 1, 8, 0, "Asia/Tokyo");
    expect(tokyo?.toISOString()).toBe("2026-12-31T23:00:00.000Z");
    expect(localDateString(tokyo!, "Asia/Tokyo")).toBe("2027-01-01");
    expect(formatLocalDateTime(tokyo!, "America/Guayaquil")).toBe("2026-12-31 18:00");
    expect(formatLocalTime(tokyo!, "Asia/Tokyo")).toBe("08:00");
    expect(addMinutes(tokyo!, 30).toISOString()).toBe("2026-12-31T23:30:00.000Z");
  });

  it("aplica cambio de horario de verano en la generación de slots sin superponer", () => {
    const dstRules: SlotRule[] = [{ dayOfWeek: 0, startMinute: 0, endMinute: 5 * 60 }];
    const slots = generateDaySlots(baseInput({
      date: "2026-03-08",
      timeZone: "America/New_York",
      durationMinutes: 60,
      slotIntervalMinutes: 60,
      rules: dstRules,
      now: new Date("2026-03-01T00:00:00.000Z"),
      maxHorizonDays: 30,
    }));
    expect(slots.map((slot) => slot.localTime)).toEqual(["00:00", "01:00", "03:00", "04:00"]);
    expect(slots.some((slot) => slot.localTime === "02:00")).toBe(false);
    for (let i = 1; i < slots.length; i += 1) {
      expect(new Date(slots[i]!.startsAt).getTime()).toBeGreaterThanOrEqual(new Date(slots[i - 1]!.endsAt).getTime());
    }
  });
});
