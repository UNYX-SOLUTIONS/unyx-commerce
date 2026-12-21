import { describe, expect, it, vi } from "vitest";
import {
  allowedThemeFonts,
  heroBlockSchema,
  menuItemInputSchema,
  pageBlocksSchema,
  pageCreateSchema,
  themeUpdateSchema,
} from "@unyx-commerce/shared-schemas";

const prismaMock = vi.hoisted(() => ({
  mediaAsset: { findMany: vi.fn() },
  page: { findMany: vi.fn() },
}));

vi.mock("../src/config/prisma.js", () => ({ prisma: prismaMock }));

import {
  createHeroBlock,
  extractMediaIds,
  extractPageTargetSlugs,
  normalizeBlocks,
  validateBlockReferences,
} from "../src/modules/cms/blocks.js";
import { AppError } from "../src/middleware/errorHandler.js";

const validHero = {
  id: "hero-1",
  type: "hero",
  schemaVersion: 1,
  position: 0,
  visible: true,
  props: {
    headline: "Pao Barzallo.",
    description: "La experiencia te acompaña en esta nueva aventura.",
    desktopImageId: "media-1",
    mobileImageId: null,
    focalPoint: { x: 0.4, y: 0.45 },
    imageFit: "cover",
    decorativeStar: true,
    cta: {
      label: "Agenda ya",
      target: { type: "section", sectionKey: "asesorias" },
    },
    backgroundColor: "#390c0e",
    gradient: { enabled: true, from: "#390c0e", to: "#282322", angle: 135 },
  },
};

describe("validación de bloques CMS (Hero)", () => {
  it("acepta un bloque Hero válido y rechaza tipos no registrados", () => {
    expect(pageBlocksSchema.parse([validHero])[0]?.type).toBe("hero");

    expect(() =>
      pageBlocksSchema.parse([{ ...validHero, type: "html" }])
    ).toThrow();
  });

  it("rechaza propiedades arbitrarias (HTML/CSS/JS) gracias al esquema estricto", () => {
    expect(() =>
      heroBlockSchema.parse({
        ...validHero,
        props: { ...validHero.props, rawHtml: "<script>alert(1)</script>" },
      })
    ).toThrow();
  });

  it("rechaza colores inválidos, URLs no HTTPS y puntos focales fuera de rango", () => {
    expect(() =>
      heroBlockSchema.parse({
        ...validHero,
        props: { ...validHero.props, backgroundColor: "red" },
      })
    ).toThrow();

    expect(() =>
      heroBlockSchema.parse({
        ...validHero,
        props: {
          ...validHero.props,
          cta: {
            label: "Ir",
            target: { type: "external", url: "http://inseguro.example" },
          },
        },
      })
    ).toThrow();

    expect(() =>
      heroBlockSchema.parse({
        ...validHero,
        props: {
          ...validHero.props,
          cta: {
            label: "Ir",
            target: { type: "external", url: "javascript:alert(1)" },
          },
        },
      })
    ).toThrow();

    expect(() =>
      heroBlockSchema.parse({
        ...validHero,
        props: { ...validHero.props, focalPoint: { x: 1.5, y: 0.5 } },
      })
    ).toThrow();
  });

  it("acepta decorativeStar booleano, por defecto true, y rechaza valores no booleanos", () => {
    const propsWithoutStar: Record<string, unknown> = { ...validHero.props };
    delete propsWithoutStar.decorativeStar;
    expect(heroBlockSchema.parse({ ...validHero, props: propsWithoutStar }).props.decorativeStar).toBe(true);
    expect(
      heroBlockSchema.parse({ ...validHero, props: { ...validHero.props, decorativeStar: false } })
        .props.decorativeStar
    ).toBe(false);
    expect(() =>
      heroBlockSchema.parse({ ...validHero, props: { ...validHero.props, decorativeStar: "yes" } })
    ).toThrow();
  });

  it("rechaza identificadores de sección duplicados", () => {
    expect(() => pageBlocksSchema.parse([validHero, { ...validHero, position: 1 }])).toThrow();
  });

  it("normaliza posiciones y extrae referencias de medios y páginas", () => {
    const second = createHeroBlock(5, {
      cta: { label: "Ver", target: { type: "page", slug: "contacto" } },
    });
    const blocks = normalizeBlocks([
      { ...validHero, position: 3 },
      { ...second, position: 1 },
    ]);
    expect(blocks.map((block) => block.position)).toEqual([0, 1]);
    expect(extractMediaIds(blocks)).toEqual(["media-1"]);
    expect(extractPageTargetSlugs(blocks)).toEqual(["contacto"]);
  });

  it("valida que las imágenes y páginas referenciadas pertenezcan al mismo sitio", async () => {
    prismaMock.mediaAsset.findMany.mockResolvedValue([{ id: "media-1" }]);
    prismaMock.page.findMany.mockResolvedValue([{ slug: "contacto" }]);

    const blocks = normalizeBlocks([
      validHero,
      {
        ...createHeroBlock(1, {
          cta: { label: "Ver", target: { type: "page", slug: "contacto" } },
        }),
      },
    ]);

    await expect(
      validateBlockReferences(blocks, {
        tenantId: "tenant-pao",
        siteId: "site-pao",
        pageId: "page-1",
      })
    ).resolves.toBeUndefined();

    expect(prismaMock.mediaAsset.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: "tenant-pao", siteId: "site-pao" }),
      })
    );
  });

  it("rechaza imágenes de otro cliente o inexistentes", async () => {
    prismaMock.mediaAsset.findMany.mockResolvedValue([]);
    prismaMock.page.findMany.mockResolvedValue([]);

    try {
      await validateBlockReferences([validHero], {
        tenantId: "tenant-pao",
        siteId: "site-pao",
      });
      throw new Error("debía fallar");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("INVALID_MEDIA_REFERENCE");
    }
  });

  it("rechaza páginas destino inexistentes en el sitio", async () => {
    prismaMock.mediaAsset.findMany.mockResolvedValue([]);
    prismaMock.page.findMany.mockResolvedValue([]);
    const block = createHeroBlock(0, {
      cta: { label: "Ver", target: { type: "page", slug: "no-existe" } },
    });

    await expect(
      validateBlockReferences([block], { tenantId: "tenant-pao", siteId: "site-pao" })
    ).rejects.toMatchObject({ code: "INVALID_PAGE_REFERENCE" });
  });

  it("valida el esquema de creación de página, tema y menús", () => {
    expect(pageCreateSchema.parse({ title: "Inicio", slug: "inicio" }).template).toBe("hero");
    expect(() => pageCreateSchema.parse({ title: "Inicio", slug: "Inicio Inválido" })).toThrow();

    const theme = {
      primaryColor: "#390c0e",
      secondaryColor: "#F5ECC7",
      accentColor: "#fed8a8",
      backgroundColor: "#f6f2eb",
      textColor: "#282322",
      mutedTextColor: "#524342",
      headingFont: allowedThemeFonts[0],
      bodyFont: "Manrope",
      buttonStyle: "pill",
      borderRadiusPx: 16,
      sectionSpacingPx: 80,
      logoMediaId: null,
      faviconMediaId: null,
    };
    expect(themeUpdateSchema.parse(theme).buttonStyle).toBe("pill");
    expect(() =>
      themeUpdateSchema.parse({ ...theme, headingFont: "Comic Sans" })
    ).toThrow();
    expect(() => themeUpdateSchema.parse({ ...theme, sectionSpacingPx: 500 })).toThrow();

    expect(
      menuItemInputSchema.parse({
        label: "Inicio",
        linkType: "INTERNAL",
        target: "/",
        visible: true,
      }).target
    ).toBe("/");
    expect(() =>
      menuItemInputSchema.parse({
        label: "Malicioso",
        linkType: "INTERNAL",
        target: "//evil.example",
        visible: true,
      })
    ).toThrow();
    expect(() =>
      menuItemInputSchema.parse({
        label: "Externo",
        linkType: "EXTERNAL",
        target: "http://inseguro.example",
        visible: true,
      })
    ).toThrow();
  });
});
