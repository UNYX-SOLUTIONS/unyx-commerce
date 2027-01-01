/**
 * Normaliza un valor a slug URL-safe: minúsculas, sin acentos, solo a-z0-9 y guiones.
 * Ejemplos: "Asesoría de Visas" -> "asesoria-de-visas"; "Guía de Nueva York" -> "guia-de-nueva-york".
 */
export function slugify(value: string, maxLength = 80): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ñ/gi, "n")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(value: string): boolean {
  return value.length > 0 && value.length <= 120 && SLUG_PATTERN.test(value);
}
