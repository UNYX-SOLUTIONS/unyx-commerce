import { describe, expect, it } from "vitest";
import { centsToDollarInput, parseDollarsToCents } from "./money";

describe("INC-09 — ingreso administrativo de precios en dólares", () => {
  it("convierte valores válidos exactamente a centavos enteros", () => {
    expect(parseDollarsToCents("9.99")).toEqual({ ok: true, cents: 999 });
    expect(parseDollarsToCents("0.01")).toEqual({ ok: true, cents: 1 });
    expect(parseDollarsToCents("100.50")).toEqual({ ok: true, cents: 10050 });
    expect(parseDollarsToCents("0")).toEqual({ ok: true, cents: 0 });
    expect(parseDollarsToCents("12")).toEqual({ ok: true, cents: 1200 });
    expect(parseDollarsToCents("0.1")).toEqual({ ok: true, cents: 10 });
    expect(parseDollarsToCents("")).toEqual({ ok: true, cents: null });
    expect(parseDollarsToCents("  19.9  ")).toEqual({ ok: true, cents: 1990 });
  });

  it("rechaza valores inválidos sin redondeos silenciosos", () => {
    for (const invalid of ["-1", "9.999", "1,99", "abc", "1e3", ".5", "9."]) {
      expect(parseDollarsToCents(invalid).ok).toBe(false);
    }
  });

  it("formatea centavos para edición sin perder precisión", () => {
    expect(centsToDollarInput(999)).toBe("9.99");
    expect(centsToDollarInput(1)).toBe("0.01");
    expect(centsToDollarInput(10050)).toBe("100.50");
    expect(centsToDollarInput(0)).toBe("0.00");
    expect(centsToDollarInput(null)).toBe("");
  });
});
