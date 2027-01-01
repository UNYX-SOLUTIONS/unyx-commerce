import { describe, expect, it } from "vitest";
import { isValidSlug, slugify } from "./slug";

describe("FIX-03 — utilidad reutilizable de slugs", () => {
  it("genera slugs desde nombres con espacios, guiones, acentos y símbolos", () => {
    expect(slugify("Travel Guide - Prueba")).toBe("travel-guide-prueba");
    expect(slugify("Pao Barzallo")).toBe("pao-barzallo");
    expect(slugify("Asesoría de Visas")).toBe("asesoria-de-visas");
    expect(slugify("Guía de Nueva York")).toBe("guia-de-nueva-york");
    expect(slugify("  ¡Oferta & Promo 2027!! ")).toBe("oferta-promo-2027");
    expect(slugify("Peña / Niño")).toBe("pena-nino");
  });

  it("recorta a la longitud máxima sin dejar guiones finales", () => {
    expect(slugify("uno dos tres cuatro", 12)).toBe("uno-dos-tres");
  });

  it("valida slugs solo con minúsculas, números y guiones simples", () => {
    expect(isValidSlug("pao-barzallo-2027")).toBe(true);
    expect(isValidSlug("")).toBe(false);
    expect(isValidSlug("Con-Mayuscula")).toBe(false);
    expect(isValidSlug("doble--guion")).toBe(false);
    expect(isValidSlug("-inicio")).toBe(false);
    expect(isValidSlug("con espacio")).toBe(false);
  });
});
