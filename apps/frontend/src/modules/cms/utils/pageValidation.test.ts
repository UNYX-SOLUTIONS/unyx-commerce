import { describe, expect, it } from "vitest";
import type { CmsBlock } from "@unyx-commerce/shared-types";

import {
  formatEditorValidationErrors,
  validateEditorPage,
} from "./pageValidation";

const baseBlock: CmsBlock = {
  id: "hero-1",
  type: "hero",
  schemaVersion: 1,
  position: 0,
  visible: true,
  props: {
    headline: "Pao Barzallo.",
    description: "Descripción",
    desktopImageId: null,
    mobileImageId: null,
    focalPoint: { x: 0, y: 1 },
    imageFit: "cover",
    decorativeStar: true,
    cta: { label: "Agenda ya", target: { type: "section", sectionKey: "asesorias" } },
    backgroundColor: "#390c0e",
    gradient: { enabled: false, from: "#390c0e", to: "#282322", angle: 135 },
  },
};

describe("validación del editor de páginas", () => {
  it("acepta título y secciones válidas", () => {
    expect(validateEditorPage("Inicio", [baseBlock])).toEqual([]);
  });

  it("informa el título de página vacío", () => {
    const errors = validateEditorPage("   ", [baseBlock]);
    expect(errors.join(" ")).toContain("Título de la página");
    expect(errors.join(" ")).toContain("obligatorio");
  });

  it("informa qué sección y campo requieren corrección", () => {
    const invalid = {
      ...baseBlock,
      props: { ...baseBlock.props, headline: "", backgroundColor: "rojo" },
    } as CmsBlock;
    const errors = validateEditorPage("Inicio", [invalid]);
    const text = formatEditorValidationErrors(errors);
    expect(text).toContain("Sección 1");
    expect(text).toContain("título de la sección");
    expect(text).toContain("color de fondo");
  });

  it("detecta identificadores de sección duplicados", () => {
    const errors = validateEditorPage("Inicio", [baseBlock, { ...baseBlock, position: 1 }]);
    expect(errors.join(" ")).toContain("únicos");
  });
});
