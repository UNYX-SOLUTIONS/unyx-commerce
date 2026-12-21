import { randomUUID } from "node:crypto";
import type {
  CmsBlockInput,
  HeroBlockInput,
  HeroPropsInput,
} from "@unyx-commerce/shared-schemas";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";

export interface CmsBlockContext {
  tenantId: string;
  siteId: string;
  pageId?: string;
}

export const DEFAULT_HERO_PROPS: HeroPropsInput = {
  headline: "Título de la sección",
  description: "Describe aquí el mensaje principal de esta sección.",
  desktopImageId: null,
  mobileImageId: null,
  focalPoint: { x: 0.5, y: 0.5 },
  imageFit: "cover",
  decorativeStar: true,
  cta: { label: "", target: { type: "none" } },
  backgroundColor: "#0f172a",
  gradient: { enabled: false, from: "#0f172a", to: "#1e293b", angle: 135 },
};

type AnyBlock = CmsBlockInput;

function ctaSlugs(target: { type: string; slug?: string }): string[] {
  return target.type === "page" && target.slug ? [target.slug] : [];
}

/**
 * Registro de componentes editables. Cada tipo y versión tiene su esquema Zod
 * en @unyx-commerce/shared-schemas; el backend rechaza tipos desconocidos.
 */
export const BLOCK_REGISTRY = {
  hero: {
    type: "hero",
    schemaVersion: 1,
    label: "Hero",
    mediaIds: (b: Extract<AnyBlock, { type: "hero" }>) =>
      [b.props.desktopImageId, b.props.mobileImageId].filter(Boolean) as string[],
    pageSlugs: (b: Extract<AnyBlock, { type: "hero" }>) => ctaSlugs(b.props.cta.target),
  },
  wordsBar: {
    type: "wordsBar",
    schemaVersion: 1,
    label: "Barra de palabras",
    mediaIds: (_b: Extract<AnyBlock, { type: "wordsBar" }>) => [] as string[],
    pageSlugs: (_b: Extract<AnyBlock, { type: "wordsBar" }>) => [] as string[],
  },
  about: {
    type: "about",
    schemaVersion: 1,
    label: "Sobre mí",
    mediaIds: (b: Extract<AnyBlock, { type: "about" }>) =>
      [b.props.primaryImageId, b.props.secondaryImageId].filter(Boolean) as string[],
    pageSlugs: (b: Extract<AnyBlock, { type: "about" }>) => ctaSlugs(b.props.cta.target),
  },
  advisory: {
    type: "advisory",
    schemaVersion: 1,
    label: "Asesorías",
    mediaIds: (b: Extract<AnyBlock, { type: "advisory" }>) =>
      b.props.services
        .map((s) => s.imageMediaId)
        .filter(Boolean) as string[],
    pageSlugs: (_b: Extract<AnyBlock, { type: "advisory" }>) => [] as string[],
    productIds: (b: Extract<AnyBlock, { type: "advisory" }>) =>
      b.props.services.map((s) => s.productId).filter(Boolean) as string[],
  },
  shop: {
    type: "shop",
    schemaVersion: 1,
    label: "Shop",
    mediaIds: (b: Extract<AnyBlock, { type: "shop" }>) =>
      b.props.guides.map((g) => g.imageMediaId).filter(Boolean) as string[],
    pageSlugs: (b: Extract<AnyBlock, { type: "shop" }>) => ctaSlugs(b.props.cta.target),
    productIds: (b: Extract<AnyBlock, { type: "shop" }>) =>
      b.props.guides.map((g) => g.productId).filter(Boolean) as string[],
  },
  newsletter: {
    type: "newsletter",
    schemaVersion: 1,
    label: "Contacto / Newsletter",
    mediaIds: (_b: Extract<AnyBlock, { type: "newsletter" }>) => [] as string[],
    pageSlugs: (_b: Extract<AnyBlock, { type: "newsletter" }>) => [] as string[],
  },
  legalDocument: {
    type: "legalDocument",
    schemaVersion: 1,
    label: "Documento legal",
    mediaIds: (_b: Extract<AnyBlock, { type: "legalDocument" }>) => [] as string[],
    pageSlugs: (_b: Extract<AnyBlock, { type: "legalDocument" }>) => [] as string[],
  },
  pageIntro: {
    type: "pageIntro",
    schemaVersion: 1,
    label: "Introducción editorial",
    mediaIds: (b: Extract<AnyBlock, { type: "pageIntro" }>) =>
      [b.props.imageMediaId].filter(Boolean) as string[],
    pageSlugs: (b: Extract<AnyBlock, { type: "pageIntro" }>) => [
      ...ctaSlugs(b.props.primaryCta.target),
      ...ctaSlugs(b.props.secondaryCta.target),
    ],
  },
} as const;

export function blockLabel(type: AnyBlock["type"]): string {
  return BLOCK_REGISTRY[type as keyof typeof BLOCK_REGISTRY]?.label ?? type;
}

export function createHeroBlock(
  position = 0,
  overrides: Partial<HeroPropsInput> = {}
): HeroBlockInput {
  return {
    id: `hero-${randomUUID().slice(0, 8)}`,
    type: "hero",
    schemaVersion: 1,
    position,
    visible: true,
    props: {
      ...DEFAULT_HERO_PROPS,
      ...overrides,
      focalPoint: overrides.focalPoint ?? DEFAULT_HERO_PROPS.focalPoint,
      cta: overrides.cta ?? DEFAULT_HERO_PROPS.cta,
      gradient: overrides.gradient ?? DEFAULT_HERO_PROPS.gradient,
    },
  };
}

export function normalizeBlocks(blocks: CmsBlockInput[]): CmsBlockInput[] {
  return [...blocks]
    .sort((a, b) => a.position - b.position)
    .map((block, index) => ({ ...block, position: index }));
}

export function extractMediaIds(blocks: CmsBlockInput[]): string[] {
  const ids = new Set<string>();
  for (const block of blocks) {
    const handler = BLOCK_REGISTRY[block.type];
    if (!handler) continue;
    for (const id of handler.mediaIds(block as never)) ids.add(id);
  }
  return [...ids];
}

export function extractProductIds(blocks: CmsBlockInput[]): string[] {
  const ids = new Set<string>();
  for (const block of blocks) {
    const handler = BLOCK_REGISTRY[block.type] as { productIds?: (b: never) => string[] };
    if (!handler?.productIds) continue;
    for (const id of handler.productIds(block as never)) ids.add(id);
  }
  return [...ids];
}

export function extractPageTargetSlugs(blocks: CmsBlockInput[]): string[] {
  const slugs = new Set<string>();
  for (const block of blocks) {
    const handler = BLOCK_REGISTRY[block.type];
    if (!handler) continue;
    for (const slug of handler.pageSlugs(block as never)) slugs.add(slug);
  }
  return [...slugs];
}

export async function validateBlockReferences(
  blocks: CmsBlockInput[],
  context: CmsBlockContext
): Promise<void> {
  const mediaIds = extractMediaIds(blocks);
  if (mediaIds.length > 0) {
    const found = await prisma.mediaAsset.findMany({
      where: {
        id: { in: mediaIds },
        tenantId: context.tenantId,
        siteId: context.siteId,
        kind: "IMAGE",
      },
      select: { id: true },
    });
    if (found.length !== mediaIds.length) {
      throw new AppError(
        400,
        "INVALID_MEDIA_REFERENCE",
        "Una o más imágenes referenciadas no existen en el sitio o no son imágenes válidas"
      );
    }
  }

  const productIds = extractProductIds(blocks);
  if (productIds.length > 0) {
    const found = await prisma.product.findMany({ where: { id: { in: productIds }, tenantId: context.tenantId, siteId: context.siteId, status: { not: "ARCHIVED" } }, select: { id: true } });
    if (found.length !== productIds.length) throw new AppError(400, "INVALID_PRODUCT_REFERENCE", "Uno o más productos referenciados no pertenecen al sitio o están archivados");
  }

  const pageSlugs = extractPageTargetSlugs(blocks);
  if (pageSlugs.length > 0) {
    const pages = await prisma.page.findMany({
      where: {
        tenantId: context.tenantId,
        siteId: context.siteId,
        slug: { in: pageSlugs },
        status: { not: "ARCHIVED" },
      },
      select: { slug: true },
    });
    const foundSlugs = new Set(pages.map((page) => page.slug));
    if (pageSlugs.some((slug) => !foundSlugs.has(slug))) {
      throw new AppError(
        400,
        "INVALID_PAGE_REFERENCE",
        "La página de destino del botón no existe en este sitio"
      );
    }
  }
}
