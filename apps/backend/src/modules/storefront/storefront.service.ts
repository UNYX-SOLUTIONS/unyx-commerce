import type { MenuItem, MenuLocation } from "@prisma/client";
import type { CmsBlockInput } from "@unyx-commerce/shared-schemas";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { extractMediaIds } from "../cms/blocks.js";
import { resolveMediaAssetMap } from "../cms/media.service.js";
import { getThemeForStorefront } from "../cms/theme.service.js";
import { getStorefrontGlobals } from "../cms/globals.service.js";
import type { SiteScope } from "../cms/scope.js";

function withNoIndexSeo(value: unknown): unknown {
  const seo = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return { ...seo, indexable: false };
}

/**
 * INC-20: los ambientes no productivos nunca exponen SEO indexable aunque el
 * CMS publicado tenga indexable=true. Producción conserva la configuración publicada.
 */
export function applyStorefrontSeoPolicy<T extends Record<string, unknown>>(payload: T, appEnv: string = env.APP_ENV): T {
  if (appEnv === "production") return payload;
  let result: Record<string, unknown> = payload;
  const globals = payload.globals;
  if (globals && typeof globals === "object" && !Array.isArray(globals)) {
    const current = globals as Record<string, unknown>;
    result = { ...result, globals: { ...current, seo: withNoIndexSeo(current.seo) } };
  }
  const page = payload.page;
  if (page && typeof page === "object" && !Array.isArray(page)) {
    const current = page as Record<string, unknown>;
    result = { ...result, page: { ...current, seo: withNoIndexSeo(current.seo) } };
  }
  return result as T;
}

async function resolvePublicSite(siteKey: string): Promise<SiteScope> {
  const key = siteKey.trim();
  if (!key) {
    throw new AppError(400, "SITE_REQUIRED", "Debe indicar el sitio web");
  }

  const site = await prisma.site.findFirst({
    where: {
      OR: [{ id: key }, { slug: key }, { domain: key }],
      tenant: { status: { not: "SUSPENDED" } },
    },
  });

  if (!site) {
    throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
  }

  return { tenantId: site.tenantId, siteId: site.id, site };
}

function publicSite(site: SiteScope["site"]) {
  return {
    id: site.id,
    name: site.name,
    slug: site.slug ?? site.id,
    domain: site.domain,
  };
}

function toPublicMenuItems(items: MenuItem[]) {
  return items.map((item) => ({
    id: item.id,
    label: item.label,
    linkType: item.linkType,
    target: item.target,
    position: item.position,
    visible: item.visible,
  }));
}

async function getMenuForScope(scope: SiteScope, location: MenuLocation) {
  const menu = await prisma.menu.findUnique({
    where: { siteId_location: { siteId: scope.siteId, location } },
    include: {
      items: {
        where: { visible: true },
        orderBy: { position: "asc" },
      },
    },
  });

  return {
    location,
    items: menu ? toPublicMenuItems(menu.items) : [],
  };
}

export async function getStorefrontSite(siteKey: string) {
  const scope = await resolvePublicSite(siteKey);
  const theme = await getThemeForStorefront(scope);
  const [header, footer] = await Promise.all([
    getMenuForScope(scope, "HEADER"),
    getMenuForScope(scope, "FOOTER"),
  ]);

  const globals = await getStorefrontGlobals(scope);
  return applyStorefrontSeoPolicy({
    site: publicSite(scope.site),
    theme,
    menus: { header, footer },
    globals,
  });
}

export async function getStorefrontPage(siteKey: string, slug: string) {
  const scope = await resolvePublicSite(siteKey);
  const page = await prisma.page.findFirst({
    where: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      slug,
      status: "PUBLISHED",
    },
    include: { publishedRevision: true },
  });

  if (!page || !page.publishedRevision) {
    throw new AppError(404, "PAGE_NOT_FOUND", "Página no encontrada o no publicada");
  }

  const publishedBlocks = Array.isArray(page.publishedRevision.blocks)
    ? (page.publishedRevision.blocks as unknown as CmsBlockInput[])
    : [];
  const blocks = publishedBlocks
    .filter((block) => block.visible !== false)
    .sort((a, b) => a.position - b.position);
  const assets = await resolveMediaAssetMap(scope, extractMediaIds(blocks));
  const theme = await getThemeForStorefront(scope);

  return applyStorefrontSeoPolicy({
    site: publicSite(scope.site),
    theme,
    page: {
      id: page.id,
      title: page.publishedRevision.title || page.title,
      slug: page.slug,
      seo: page.seo ?? null,
      publishedAt: page.publishedAt ? page.publishedAt.toISOString() : null,
      revision: {
        version: page.publishedRevision.version,
        schemaVersion: page.publishedRevision.schemaVersion,
        blocks,
        createdAt: page.publishedRevision.createdAt.toISOString(),
      },
      assets,
    },
  });
}

export async function getStorefrontMenu(siteKey: string, location: MenuLocation) {
  const scope = await resolvePublicSite(siteKey);
  return getMenuForScope(scope, location);
}
