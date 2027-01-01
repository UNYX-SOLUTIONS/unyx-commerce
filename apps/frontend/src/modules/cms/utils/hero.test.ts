import { describe, expect, it } from "vitest";
import type { HeroBlock, MediaAssetDto, ThemeDto } from "@unyx-commerce/shared-types";
import {
  createLocalHeroBlock,
  describeCtaTarget,
  heroBackgroundStyle,
  heroImagePosition,
  isHexColor,
  isLightHexColor,
  pickHeroImage,
  resolveCtaHref,
} from "./hero";

function makeHero(overrides: Partial<HeroBlock["props"]> = {}): HeroBlock {
  return {
    id: "hero-1",
    type: "hero",
    schemaVersion: 1,
    position: 0,
    visible: true,
    props: {
      headline: "Pao Barzallo.",
      description: "Descripción",
      desktopImageId: "desktop-img",
      mobileImageId: "mobile-img",
      focalPoint: { x: 0.4, y: 0.45 },
      imageFit: "cover",
      decorativeStar: true,
      cta: { label: "Agenda ya", target: { type: "section", sectionKey: "asesorias" } },
      backgroundColor: "#390c0e",
      gradient: { enabled: true, from: "#390c0e", to: "#282322", angle: 135 },
      ...overrides,
    },
  };
}

function asset(id: string): MediaAssetDto {
  return {
    id,
    fileName: `${id}.jpg`,
    originalName: `${id}.jpg`,
    url: `/api/uploads/t/s/${id}.jpg`,
    mimeType: "image/jpeg",
    kind: "IMAGE",
    sizeBytes: 100,
    width: 1200,
    height: 800,
    altText: id,
    checksum: "hash",
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    optimization: {
      status: "NOT_AVAILABLE",
      provider: "local",
      originalSizeBytes: 100,
      optimizedSizeBytes: 100,
      originalWidth: 1200,
      originalHeight: 800,
      optimizedWidth: 1200,
      optimizedHeight: 800,
      originalMimeType: "image/jpeg",
      deliveredMimeType: "image/jpeg",
      reductionPercent: 0,
      physicalSizeBytes: 100,
      physicalSavingsBytes: 0,
      originalRetained: true,
      fallbackReason: null,
      primaryRepresentation: null,
      fallbackUsed: false,
    },
  };
}

const theme: ThemeDto = {
  id: "theme-1",
  siteId: "site-1",
  primaryColor: "#390c0e",
  secondaryColor: "#F5ECC7",
  accentColor: "#fed8a8",
  backgroundColor: "#f6f2eb",
  textColor: "#282322",
  mutedTextColor: "#524342",
  headingFont: "Fraunces",
  bodyFont: "Manrope",
  buttonStyle: "pill",
  borderRadiusPx: 16,
  sectionSpacingPx: 80,
  logoMediaId: null,
  faviconMediaId: null,
  logo: null,
  favicon: null,
  revision: 1,
  updatedAt: "2026-12-20T00:00:00.000Z",
};

describe("utilidades del Hero", () => {
  it("resuelve destinos internos y externos del botón", () => {
    expect(
      resolveCtaHref({ type: "section", sectionKey: "asesorias" })
    ).toBe("#asesorias");
    expect(resolveCtaHref({ type: "page", slug: "contacto" })).toBe("/contacto");
    expect(resolveCtaHref({ type: "external", url: "https://unyxsolutions.com" })).toBe(
      "https://unyxsolutions.com"
    );
    expect(resolveCtaHref({ type: "none" })).toBeNull();
    expect(describeCtaTarget({ type: "page", slug: "inicio" })).toContain("/inicio");
  });

  it("construye fondos con color o degradado y posición focal", () => {
    const hero = makeHero();
    const style = heroBackgroundStyle(hero.props);
    expect(style.backgroundColor).toBe("#390c0e");
    expect(String(style.backgroundImage)).toContain("linear-gradient(135deg");

    const flat = heroBackgroundStyle({
      ...hero.props,
      gradient: { ...hero.props.gradient, enabled: false },
    });
    expect(flat.backgroundImage).toBeUndefined();
    expect(heroImagePosition(hero.props)).toBe("40% 45%");
  });

  it("selecciona imagen móvil con respaldo en la imagen principal", () => {
    const assets = { "desktop-img": asset("desktop-img"), "mobile-img": asset("mobile-img") };
    expect(pickHeroImage(makeHero().props, assets, true)?.id).toBe("mobile-img");
    expect(pickHeroImage(makeHero().props, assets, false)?.id).toBe("desktop-img");

    const propsWithoutMobile = makeHero({ mobileImageId: null }).props;
    expect(pickHeroImage(propsWithoutMobile, assets, true)?.id).toBe("desktop-img");
  });

  it("valida colores hexadecimales y detecta fondos claros", () => {
    expect(isHexColor("#F5E8B8")).toBe(true);
    expect(isHexColor("yellow")).toBe(false);
    expect(isLightHexColor("#F5E8B8")).toBe(true);
    expect(isLightHexColor("#390c0e")).toBe(false);
  });

  it("crea bloques Hero locales válidos para el editor", () => {
    const block = createLocalHeroBlock(2);
    expect(block.type).toBe("hero");
    expect(block.schemaVersion).toBe(1);
    expect(block.position).toBe(2);
    expect(block.visible).toBe(true);
    expect(block.id).toMatch(/^hero-/);
    expect(theme.buttonStyle).toBe("pill");
  });
});
