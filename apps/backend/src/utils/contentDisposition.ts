/**
 * Construye un encabezado Content-Disposition seguro para descargas:
 * - nombre visible ASCII saneado (sin controles, comillas, barras ni path traversal)
 * - filename* RFC 5987 en UTF-8 para conservar espacios, tildes y caracteres especiales
 */
export function contentDispositionAttachment(originalName: string, fallback = "archivo"): string {
  const raw = String(originalName ?? "");
  const withoutControls = Array.from(raw.replace(/\\/g, "/").split("/").pop() ?? "")
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("");
  const base = withoutControls
    .replace(/["<>|?*:]/g, "_")
    .trim();
  const safeUnicode = base.length > 0 ? base.slice(0, 180) : fallback;
  const ascii = safeUnicode
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    || fallback;
  const encoded = encodeURIComponent(safeUnicode)
    .replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
