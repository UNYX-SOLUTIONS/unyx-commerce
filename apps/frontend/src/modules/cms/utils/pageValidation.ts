import { pageDraftSchema } from "@unyx-commerce/shared-schemas";
import type { CmsBlock } from "@unyx-commerce/shared-types";

const BLOCK_FIELD_LABELS: Record<string, string> = {
  headline: "título de la sección",
  description: "descripción",
  desktopImageId: "imagen principal",
  mobileImageId: "imagen para móvil",
  focalPoint: "posición y encuadre",
  imageFit: "encuadre de imagen",
  decorativeStar: "estrella decorativa",
  cta: "botón (CTA)",
  backgroundColor: "color de fondo",
  gradient: "degradado",
  visible: "visibilidad",
  position: "posición de la sección",
  id: "identificador de sección",
  schemaVersion: "versión del esquema",
};

function formatIssuePath(path: PropertyKey[]): string {
  const [root, index, section, field] = path;
  if (root === "title") return "Título de la página";
  if (root === "blocks") {
    if (typeof index === "number") {
      let fieldKey = "";
      if (section === "props" && typeof field === "string") fieldKey = field;
      else if (typeof section === "string") fieldKey = section;
      const label = fieldKey ? BLOCK_FIELD_LABELS[fieldKey] ?? fieldKey : "propiedades";
      return `Sección ${index + 1} (${label})`;
    }
    return "Secciones de la página";
  }
  return path.length > 0 ? path.map(String).join(".") : "Formulario";
}

export function validateEditorPage(title: string, blocks: CmsBlock[]): string[] {
  const result = pageDraftSchema.safeParse({ title: title.trim(), blocks });
  if (result.success) return [];

  return result.error.issues.map((issue) => {
    const path = formatIssuePath(issue.path);
    return `${path}: ${issue.message}`;
  });
}

export function formatEditorValidationErrors(errors: string[]): string {
  if (errors.length === 0) return "";
  return errors.length === 1
    ? `Revisa el campo: ${errors[0]}`
    : `Revisa los campos: ${errors.join("; ")}`;
}
