/** Convierte dólares con hasta 2 decimales a centavos enteros sin aritmética de punto flotante. */
export function parseDollarsToCents(raw: string): { ok: true; cents: number | null } | { ok: false; error: string } {
  const value = String(raw ?? "").trim();
  if (value === "") return { ok: true, cents: null };
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) {
    return { ok: false, error: "Ingresa un monto en dólares con hasta 2 decimales (ej. 9.99)." };
  }
  const [wholePart, fractionPart = ""] = value.split(".");
  const fraction = fractionPart.padEnd(2, "0");
  const whole = Number(wholePart);
  const cents = whole * 100 + Number(fraction || "0");
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(cents) || cents < 0) {
    return { ok: false, error: "El monto está fuera del rango permitido." };
  }
  return { ok: true, cents };
}

export function centsToDollarInput(cents: number | null | undefined): string {
  if (cents == null) return "";
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}
