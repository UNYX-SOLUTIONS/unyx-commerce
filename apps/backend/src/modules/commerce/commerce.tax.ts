export interface LineTaxBreakdown {
  taxCents: number;
  totalCents: number;
  base0Cents: number;
  baseImpCents: number;
  ivaCents: number;
  pricesIncludeTax: boolean;
  issue: string | null;
}

function roundHalfUp(numerator: number, denominator: number): number {
  return Math.floor((numerator * 2 + denominator) / (denominator * 2));
}

/**
 * Única fuente de verdad tributaria de Commerce (10D.1).
 * Todos los importes son enteros en centavos. No contiene tasas hardcodeadas:
 * la tasa y si el precio incluye impuesto provienen de taxConfig del producto/site.
 * - taxable=false o sin configuración: base0, sin impuesto.
 * - pricesIncludeTax=true: el importe recibido es el precio bruto; el IVA se
 *   desprende (gross - tax) y el total no suma el impuesto otra vez.
 * - pricesIncludeTax=false: el importe es la base imponible; el total = base + IVA.
 */
export function computeLineTax(amountCents: number, taxConfig: unknown): LineTaxBreakdown {
  const gross = Math.max(0, Math.trunc(amountCents));
  if (!taxConfig || typeof taxConfig !== "object") {
    return { taxCents: 0, totalCents: gross, base0Cents: gross, baseImpCents: 0, ivaCents: 0, pricesIncludeTax: false, issue: null };
  }
  const cfg = taxConfig as Record<string, unknown>;
  if (cfg.taxable === false) {
    return { taxCents: 0, totalCents: gross, base0Cents: gross, baseImpCents: 0, ivaCents: 0, pricesIncludeTax: false, issue: null };
  }
  const rateBps = typeof cfg.taxRateBps === "number" ? cfg.taxRateBps : null;
  if (rateBps === null || !Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10000) {
    return { taxCents: 0, totalCents: gross, base0Cents: gross, baseImpCents: 0, ivaCents: 0, pricesIncludeTax: cfg.pricesIncludeTax === true, issue: "TAX_CONFIG_INCOMPLETE" };
  }
  const pricesIncludeTax = cfg.pricesIncludeTax === true;
  if (rateBps === 0) {
    return { taxCents: 0, totalCents: gross, base0Cents: 0, baseImpCents: gross, ivaCents: 0, pricesIncludeTax, issue: null };
  }
  if (pricesIncludeTax) {
    const taxCents = roundHalfUp(gross * rateBps, 10000 + rateBps);
    if (taxCents > gross) {
      return { taxCents: 0, totalCents: gross, base0Cents: gross, baseImpCents: 0, ivaCents: 0, pricesIncludeTax, issue: "TAX_CONFIG_INVALID" };
    }
    return {
      taxCents,
      totalCents: gross,
      base0Cents: 0,
      baseImpCents: gross - taxCents,
      ivaCents: taxCents,
      pricesIncludeTax,
      issue: null,
    };
  }
  const taxCents = roundHalfUp(gross * rateBps, 10000);
  return {
    taxCents,
    totalCents: gross + taxCents,
    base0Cents: 0,
    baseImpCents: gross,
    ivaCents: taxCents,
    pricesIncludeTax,
    issue: null,
  };
}
