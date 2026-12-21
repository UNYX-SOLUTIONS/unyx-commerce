import type { Theme } from "@prisma/client";
import type { ThemeUpdateInput } from "@unyx-commerce/shared-schemas";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "./scope.js";
import { resolveMediaAssetMap } from "./media.service.js";

export const DEFAULT_THEME = {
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
  logoMediaId: null as string | null,
  faviconMediaId: null as string | null,
} as const;

function publishedData(theme: Theme): ThemeUpdateInput {
  return {
    primaryColor: theme.primaryColor,
    secondaryColor: theme.secondaryColor,
    accentColor: theme.accentColor,
    backgroundColor: theme.backgroundColor,
    textColor: theme.textColor,
    mutedTextColor: theme.mutedTextColor,
    headingFont: theme.headingFont as ThemeUpdateInput["headingFont"],
    bodyFont: theme.bodyFont as ThemeUpdateInput["bodyFont"],
    buttonStyle: theme.buttonStyle as ThemeUpdateInput["buttonStyle"],
    borderRadiusPx: theme.borderRadiusPx,
    sectionSpacingPx: theme.sectionSpacingPx,
    logoMediaId: theme.logoMediaId,
    faviconMediaId: theme.faviconMediaId,
  };
}

function draftData(theme: Theme): ThemeUpdateInput {
  const stored = theme.draftData;
  if (stored && typeof stored === "object") {
    return { ...publishedData(theme), ...(stored as Partial<ThemeUpdateInput>) };
  }
  return publishedData(theme);
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

async function serialize(theme: Theme, scope: SiteScope, mode: "draft" | "published") {
  const data = mode === "draft" ? draftData(theme) : publishedData(theme);
  const assets = await resolveMediaAssetMap(scope, [data.logoMediaId ?? "", data.faviconMediaId ?? ""]);
  return {
    id: theme.id,
    siteId: theme.siteId,
    ...data,
    logo: data.logoMediaId ? assets[data.logoMediaId] ?? null : null,
    favicon: data.faviconMediaId ? assets[data.faviconMediaId] ?? null : null,
    revision: theme.revision,
    hasUnpublishedChanges: stable(draftData(theme)) !== stable(publishedData(theme)),
    updatedAt: theme.updatedAt.toISOString(),
  };
}

export async function ensureThemeRow(scope: SiteScope): Promise<Theme> {
  const existing = await prisma.theme.findUnique({ where: { siteId: scope.siteId } });
  if (existing) {
    if (existing.tenantId !== scope.tenantId) {
      throw new AppError(403, "FORBIDDEN_TENANT", "El tema no pertenece al cliente indicado");
    }
    return existing;
  }
  return prisma.theme.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, ...DEFAULT_THEME } });
}

async function validateThemeMedia(scope: SiteScope, mediaIds: Array<string | null>) {
  const ids = mediaIds.filter((id): id is string => Boolean(id));
  if (ids.length === 0) return;
  const found = await prisma.mediaAsset.findMany({
    where: { id: { in: ids }, tenantId: scope.tenantId, siteId: scope.siteId, kind: "IMAGE" },
    select: { id: true },
  });
  if (found.length !== ids.length) {
    throw new AppError(400, "INVALID_MEDIA_REFERENCE", "Los recursos de identidad visual deben ser imágenes existentes del sitio");
  }
}

export async function getTheme(scope: SiteScope) {
  return serialize(await ensureThemeRow(scope), scope, "draft");
}

export async function getThemeForStorefront(scope: SiteScope) {
  const theme = await prisma.theme.findUnique({ where: { siteId: scope.siteId } });
  if (!theme) {
    return { id: "default", siteId: scope.siteId, ...DEFAULT_THEME, logo: null, favicon: null, revision: 0, hasUnpublishedChanges: false, updatedAt: new Date(0).toISOString() };
  }
  return serialize(theme, scope, "published");
}

export async function updateTheme(scope: SiteScope, input: ThemeUpdateInput) {
  await validateThemeMedia(scope, [input.logoMediaId, input.faviconMediaId]);
  const existing = await ensureThemeRow(scope);
  const updated = await prisma.theme.update({
    where: { id: existing.id },
    data: { draftData: input as unknown as object },
  });
  return serialize(updated, scope, "draft");
}

export async function publishTheme(scope: SiteScope, actorId: string, input?: ThemeUpdateInput) {
  if (input) await updateTheme(scope, input);
  const current = await ensureThemeRow(scope);
  const data = draftData(current);
  const published = await prisma.$transaction(async (tx) => {
    const latest = await tx.themeRevision.findFirst({ where: { themeId: current.id }, orderBy: { version: "desc" }, select: { version: true } });
    const nextRevision = current.revision + 1;
    await tx.themeRevision.create({
      data: {
        themeId: current.id,
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        version: (latest?.version ?? 0) + 1,
        data: data as unknown as object,
        createdById: actorId,
      },
    });
    return tx.theme.update({
      where: { id: current.id },
      data: { ...data, draftData: data as unknown as object, revision: nextRevision },
    });
  });
  return serialize(published, scope, "draft");
}

export async function listThemeRevisions(scope: SiteScope) {
  const theme = await ensureThemeRow(scope);
  const revisions = await prisma.themeRevision.findMany({
    where: { themeId: theme.id },
    orderBy: { version: "desc" },
    include: { createdBy: { select: { name: true } } },
  });
  return revisions.map((r) => ({ id: r.id, version: r.version, createdAt: r.createdAt.toISOString(), createdByName: r.createdBy?.name ?? null, data: r.data }));
}

export async function restoreThemeRevision(scope: SiteScope, revisionId: string) {
  const theme = await ensureThemeRow(scope);
  const source = await prisma.themeRevision.findFirst({ where: { id: revisionId, themeId: theme.id, tenantId: scope.tenantId, siteId: scope.siteId } });
  if (!source) throw new AppError(404, "REVISION_NOT_FOUND", "Revisión no encontrada");
  return updateTheme(scope, source.data as unknown as ThemeUpdateInput);
}
