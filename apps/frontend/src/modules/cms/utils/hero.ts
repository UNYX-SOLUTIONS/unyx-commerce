import type { CSSProperties } from "react";
import type {
  HeroBlock,
  HeroCtaTarget,
  HeroProps,
  MediaAssetDto,
  ThemeDto,
} from "@unyx-commerce/shared-types";

export const DEFAULT_HERO_PROPS: HeroProps = {
  headline: "Título de la sección",
  description: "Describe aquí el mensaje principal de esta sección.",
  desktopImageId: null,
  mobileImageId: null,
  focalPoint: { x: 0.5, y: 0.5 },
  imageFit: "cover",
  decorativeStar: true,
  cta: { label: "", target: { type: "none" } },
  backgroundColor: "#0f172a",
  gradient: {
    enabled: false,
    from: "#0f172a",
    to: "#1e293b",
    angle: 135,
  },
};

export function createLocalHeroBlock(position: number): HeroBlock {
  return {
    id: `hero-${crypto.randomUUID().slice(0, 8)}`,
    type: "hero",
    schemaVersion: 1,
    position,
    visible: true,
    props: structuredClone(DEFAULT_HERO_PROPS),
  };
}

export function cloneBlocks(blocks: HeroBlock[]): HeroBlock[] {
  return blocks.map((block) => structuredClone(block));
}

export function resolveCtaHref(target: HeroCtaTarget): string | null {
  switch (target.type) {
    case "none":
      return null;
    case "section":
      return `#${target.sectionKey}`;
    case "page":
      return `/${target.slug}`;
    case "external":
      return target.url;
  }
}

export function describeCtaTarget(target: HeroCtaTarget): string {
  switch (target.type) {
    case "none":
      return "Sin destino";
    case "section":
      return `Sección #${target.sectionKey}`;
    case "page":
      return `Página /${target.slug}`;
    case "external":
      return target.url;
  }
}

export function heroBackgroundStyle(props: HeroProps): CSSProperties {
  if (!props.gradient.enabled) {
    return { backgroundColor: props.backgroundColor };
  }
  return {
    backgroundColor: props.backgroundColor,
    backgroundImage: `linear-gradient(${props.gradient.angle}deg, ${props.gradient.from}, ${props.gradient.to})`,
  };
}

export function heroImagePosition(props: HeroProps): string {
  return `${Math.round(props.focalPoint.x * 100)}% ${Math.round(props.focalPoint.y * 100)}%`;
}

export function pickHeroImage(
  props: HeroProps,
  assets: Record<string, MediaAssetDto>,
  isMobile: boolean
): MediaAssetDto | null {
  const preferredId = isMobile ? props.mobileImageId : props.desktopImageId;
  const imageId = preferredId ?? props.desktopImageId ?? props.mobileImageId;
  if (!imageId) return null;
  return assets[imageId] ?? null;
}

export function heroButtonStyle(theme: Pick<ThemeDto, "primaryColor" | "buttonStyle" | "borderRadiusPx">): CSSProperties {
  const radius =
    theme.buttonStyle === "pill" ? "9999px" : `${theme.borderRadiusPx}px`;

  if (theme.buttonStyle === "outline") {
    return {
      border: `1px solid ${theme.primaryColor}`,
      color: theme.primaryColor,
      backgroundColor: "transparent",
      borderRadius: radius,
    };
  }

  return {
    backgroundColor: theme.primaryColor,
    color: "#ffffff",
    border: "1px solid transparent",
    borderRadius: radius,
  };
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

export function isLightHexColor(value: string): boolean {
  if (!isHexColor(value)) return false;
  const r = parseInt(value.slice(1, 3), 16);
  const g = parseInt(value.slice(3, 5), 16);
  const b = parseInt(value.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}
