import { randomUUID } from "node:crypto";
import type { HeroBlockInput, HeroPropsInput } from "@unyx-commerce/shared-schemas";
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
  cta: { label: "", target: { type: "none" } },
  backgroundColor: "#0f172a",
  gradient: {
    enabled: false,
    from: "#0f172a",
    to: "#1e293b",
    angle: 135,
  },
};

/**
 * Registro de componentes editables. Cada tipo y versión tiene su esquema Zod
 * en @unyx-commerce/shared-schemas; el backend rechaza tipos desconocidos.
 */
export const BLOCK_REGISTRY = {
  hero: {
    type: "hero",
    schemaVersion: 1,
    label: "Hero",
    mediaIds: (block: HeroBlockInput): string[] =>
      [block.props.desktopImageId, block.props.mobileImageId].filter(
        (id): id is string => Boolean(id)
      ),
    pageSlugs: (block: HeroBlockInput): string[] =>
      block.props.cta.target.type === "page" ? [block.props.cta.target.slug] : [],
  },
} as const;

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

export function normalizeBlocks(blocks: HeroBlockInput[]): HeroBlockInput[] {
  return [...blocks]
    .sort((a, b) => a.position - b.position)
    .map((block, index) => ({ ...block, position: index }));
}

export function extractMediaIds(blocks: HeroBlockInput[]): string[] {
  const ids = new Set<string>();
  for (const block of blocks) {
    const handler = BLOCK_REGISTRY[block.type];
    if (!handler) continue;
    for (const id of handler.mediaIds(block)) ids.add(id);
  }
  return [...ids];
}

export function extractPageTargetSlugs(blocks: HeroBlockInput[]): string[] {
  const slugs = new Set<string>();
  for (const block of blocks) {
    const handler = BLOCK_REGISTRY[block.type];
    if (!handler) continue;
    for (const slug of handler.pageSlugs(block)) slugs.add(slug);
  }
  return [...slugs];
}

/**
 * Valida que las imágenes y páginas referenciadas existan, pertenezcan al
 * mismo tenant/site y que las imágenes sean de tipo IMAGE.
 */
export async function validateBlockReferences(
  blocks: HeroBlockInput[],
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
