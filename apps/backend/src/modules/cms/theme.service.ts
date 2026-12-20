import type { Theme } from "@prisma/client";
import type { ThemeUpdateInput } from "@unyx-commerce/shared-schemas";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "./scope.js";
import { resolveMediaAssetMap } from "./media.service.js";

export const DEFAULT_THEME = {
  primaryColor: "#390c0e",
  secondaryColor: "#F5E8B8",
  accentColor: "#fed8a8",
  headingFont: "Fraunces",
  bodyFont: "Manrope",
  buttonStyle: "pill",
  borderRadiusPx: 16,
  sectionSpacingPx: 80,
} as const;

export async function ensureThemeRow(scope: SiteScope): Promise<Theme> {
  const existing = await prisma.theme.findUnique({ where: { siteId: scope.siteId } });
  if (existing) {
    if (existing.tenantId !== scope.tenantId) {
      throw new AppError(403, "FORBIDDEN_TENANT", "El tema no pertenece al cliente indicado");
    }
    return existing;
  }

  return prisma.theme.create({
    data: {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      ...DEFAULT_THEME,
    },
  });
}

export async function serializeTheme(theme: Theme, scope: SiteScope) {
  const assets = await resolveMediaAssetMap(scope, [
    theme.logoMediaId ?? "",
    theme.faviconMediaId ?? "",
  ]);

  return {
    id: theme.id,
    siteId: theme.siteId,
    primaryColor: theme.primaryColor,
    secondaryColor: theme.secondaryColor,
    accentColor: theme.accentColor,
    headingFont: theme.headingFont,
    bodyFont: theme.bodyFont,
    buttonStyle: theme.buttonStyle as "solid" | "outline" | "pill",
    borderRadiusPx: theme.borderRadiusPx,
    sectionSpacingPx: theme.sectionSpacingPx,
    logoMediaId: theme.logoMediaId,
    faviconMediaId: theme.faviconMediaId,
    logo: theme.logoMediaId ? assets[theme.logoMediaId] ?? null : null,
    favicon: theme.faviconMediaId ? assets[theme.faviconMediaId] ?? null : null,
    revision: theme.revision,
    updatedAt: theme.updatedAt.toISOString(),
  };
}

async function validateThemeMedia(scope: SiteScope, mediaIds: Array<string | null>) {
  const ids = mediaIds.filter((id): id is string => Boolean(id));
  if (ids.length === 0) return;

  const found = await prisma.mediaAsset.findMany({
    where: {
      id: { in: ids },
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      kind: "IMAGE",
    },
    select: { id: true },
  });

  if (found.length !== ids.length) {
    throw new AppError(
      400,
      "INVALID_MEDIA_REFERENCE",
      "Los recursos de identidad visual deben ser imágenes existentes del sitio"
    );
  }
}

export async function getTheme(scope: SiteScope) {
  const theme = await ensureThemeRow(scope);
  return serializeTheme(theme, scope);
}

export async function getThemeForStorefront(scope: SiteScope) {
  const theme = await prisma.theme.findUnique({ where: { siteId: scope.siteId } });
  if (!theme) {
    return {
      id: "default",
      siteId: scope.siteId,
      ...DEFAULT_THEME,
      logoMediaId: null,
      faviconMediaId: null,
      logo: null,
      favicon: null,
      revision: 0,
      updatedAt: new Date(0).toISOString(),
    };
  }
  return serializeTheme(theme, scope);
}

export async function updateTheme(scope: SiteScope, input: ThemeUpdateInput) {
  await validateThemeMedia(scope, [input.logoMediaId, input.faviconMediaId]);
  await ensureThemeRow(scope);

  const theme = await prisma.theme.update({
    where: { siteId: scope.siteId },
    data: {
      primaryColor: input.primaryColor,
      secondaryColor: input.secondaryColor,
      accentColor: input.accentColor,
      headingFont: input.headingFont,
      bodyFont: input.bodyFont,
      buttonStyle: input.buttonStyle,
      borderRadiusPx: input.borderRadiusPx,
      sectionSpacingPx: input.sectionSpacingPx,
      logoMediaId: input.logoMediaId,
      faviconMediaId: input.faviconMediaId,
      revision: { increment: 1 },
    },
  });

  return serializeTheme(theme, scope);
}
