import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveTenantId, type TenantActor } from "../../middleware/tenantScope.js";
import type { ModuleProfile, PlatformModuleKey } from "@unyx-commerce/shared-types";
import {
  MODULE_KEYS,
  getProfileModules,
  getSiteModules,
  modulesFromConfig,
  modulesToColumns,
  validateModuleDependencies,
} from "../provisioning/siteModules.js";
import {
  assertUniqueSiteDomain,
  assertUniqueSiteSlug,
  assertValidOrigins,
  isUniqueError,
  normalizeDomain,
  normalizeSlug,
  resolveSiteModulesInput,
} from "../tenants/tenants.service.js";

type SiteInput = {
  name?: string;
  slug?: string;
  domain?: string | null;
  allowedOrigins?: string[];
  locale?: string;
  currency?: string;
  timezone?: string;
  environment?: string;
  status?: "ACTIVE" | "PENDING" | "SUSPENDED";
  moduleProfile?: ModuleProfile;
  modules?: Partial<Record<PlatformModuleKey, boolean>>;
};

const siteInclude = { moduleConfig: true, tenant: { select: { id: true, name: true, slug: true, status: true } } } satisfies Prisma.SiteInclude;

function serializeSite(site: Prisma.SiteGetPayload<{ include: typeof siteInclude }>) {
  const state = modulesFromConfig(site.moduleConfig);
  return {
    id: site.id,
    tenantId: site.tenantId,
    name: site.name,
    slug: site.slug,
    domain: site.domain,
    allowedOrigins: site.allowedOrigins ?? [],
    locale: site.locale,
    currency: site.currency,
    timezone: site.timezone,
    environment: site.environment,
    status: site.status,
    modules: state,
    moduleConfigSource: site.moduleConfig ? ("site" as const) : ("legacy" as const),
    createdAt: site.createdAt.toISOString(),
    updatedAt: site.updatedAt.toISOString(),
    tenant: { id: site.tenant.id, name: site.tenant.name, slug: site.tenant.slug, status: site.tenant.status },
  };
}

export type SiteDto = ReturnType<typeof serializeSite>;

export async function listSites(actor: TenantActor, tenantId: string): Promise<SiteDto[]> {
  const scopedTenantId = resolveTenantId(actor, tenantId);
  const tenant = await prisma.tenant.findUnique({ where: { id: scopedTenantId }, select: { id: true } });
  if (!tenant) throw new AppError(404, "TENANT_NOT_FOUND", "Cliente no encontrado");
  const sites = await prisma.site.findMany({ where: { tenantId: scopedTenantId }, include: siteInclude, orderBy: [{ name: "asc" }] });
  return sites.map(serializeSite);
}

export async function getSite(actor: TenantActor, tenantId: string, siteId: string): Promise<SiteDto> {
  const scopedTenantId = resolveTenantId(actor, tenantId);
  const site = await prisma.site.findFirst({ where: { id: siteId, tenantId: scopedTenantId }, include: siteInclude });
  if (!site) throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
  return serializeSite(site);
}

export async function createSite(actor: TenantActor, tenantId: string, input: SiteInput, actorId?: string): Promise<SiteDto> {
  const scopedTenantId = resolveTenantId(actor, tenantId);
  if (actor.role !== "SUPER_ADMIN") throw new AppError(403, "FORBIDDEN", "Solo SUPER_ADMIN puede crear sitios");
  const tenant = await prisma.tenant.findUnique({ where: { id: scopedTenantId } });
  if (!tenant) throw new AppError(404, "TENANT_NOT_FOUND", "Cliente no encontrado");
  if (!input.name?.trim()) throw new AppError(400, "SITE_NAME_REQUIRED", "El nombre del sitio es obligatorio");
  const slug = normalizeSlug(input.slug || "");
  if (!slug) throw new AppError(400, "SITE_SLUG_REQUIRED", "El slug del sitio es obligatorio");
  await assertUniqueSiteSlug(slug);
  const domain = normalizeDomain(input.domain);
  await assertUniqueSiteDomain(domain);
  const environment = (input.environment ?? "STAGING").toUpperCase();
  const allowedOrigins = assertValidOrigins(input.allowedOrigins, environment);
  const modules = resolveSiteModulesInput({ moduleProfile: input.moduleProfile, modules: input.modules });

  try {
    const site = await prisma.$transaction(async (tx) => {
      const created = await tx.site.create({
        data: {
          tenantId: scopedTenantId,
          name: input.name!.trim(),
          slug,
          domain,
          allowedOrigins,
          locale: input.locale ?? "es-EC",
          currency: (input.currency ?? tenant.currency ?? "USD").toUpperCase(),
          timezone: input.timezone ?? tenant.timezone ?? "America/Guayaquil",
          environment,
          status: input.status ?? "ACTIVE",
        },
      });
      await tx.siteModuleConfig.create({
        data: {
          tenantId: scopedTenantId,
          siteId: created.id,
          profile: modules.profile,
          ...modulesToColumns(modules.modules),
          updatedById: actorId ?? null,
        },
      });
      await tx.adminAuditLog.create({
        data: {
          action: "SITE_CREATED",
          actor: "admin",
          actorUserId: actorId ?? null,
          tenantId: scopedTenantId,
          siteId: created.id,
          metadata: { slug, domain, environment, status: created.status, profile: modules.profile, modules: modules.modules },
        },
      });
      return tx.site.findUniqueOrThrow({ where: { id: created.id }, include: siteInclude });
    });
    return serializeSite(site);
  } catch (error) {
    if (isUniqueError(error)) throw new AppError(409, "SITE_CONFLICT", "Ya existe un sitio con ese slug o dominio");
    throw error;
  }
}

export async function updateSite(actor: TenantActor, tenantId: string, siteId: string, input: SiteInput, actorId?: string): Promise<SiteDto> {
  const scopedTenantId = resolveTenantId(actor, tenantId);
  if (actor.role !== "SUPER_ADMIN") throw new AppError(403, "FORBIDDEN", "Solo SUPER_ADMIN puede editar sitios");
  const existing = await prisma.site.findFirst({ where: { id: siteId, tenantId: scopedTenantId }, include: { moduleConfig: true } });
  if (!existing) throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
  const nextSlug = input.slug !== undefined ? normalizeSlug(input.slug) : existing.slug;
  if (nextSlug && nextSlug !== existing.slug) await assertUniqueSiteSlug(nextSlug, siteId);
  const nextDomain = input.domain !== undefined ? normalizeDomain(input.domain) : existing.domain;
  if (nextDomain !== existing.domain) await assertUniqueSiteDomain(nextDomain, siteId);
  const nextEnvironment = (input.environment ?? existing.environment).toUpperCase();
  const nextOrigins = input.allowedOrigins !== undefined
    ? assertValidOrigins(input.allowedOrigins, nextEnvironment)
    : assertValidOrigins(existing.allowedOrigins ?? [], nextEnvironment);
  if (input.environment === "PRODUCTION" && input.allowedOrigins === undefined) {
    assertValidOrigins(existing.allowedOrigins ?? [], "PRODUCTION");
  }
  const modules = input.moduleProfile || input.modules
    ? resolveSiteModulesInput({ moduleProfile: input.moduleProfile, modules: input.modules, existing: existing.moduleConfig })
    : null;
  if (modules && !existing.moduleConfig) {
    // compatibilidad: site legado sin config explícita pasa a tener configuración propia
  }
  const nextStatus = input.status ?? existing.status;
  try {
    const site = await prisma.$transaction(async (tx) => {
      await tx.site.update({
        where: { id: siteId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(nextSlug !== undefined ? { slug: nextSlug || null } : {}),
          ...(input.domain !== undefined ? { domain: nextDomain } : {}),
          ...(input.allowedOrigins !== undefined || input.environment !== undefined ? { allowedOrigins: nextOrigins } : {}),
          ...(input.locale !== undefined ? { locale: input.locale } : {}),
          ...(input.currency !== undefined ? { currency: input.currency.toUpperCase() } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.environment !== undefined ? { environment: nextEnvironment } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
        },
      });
      if (modules) {
        await tx.siteModuleConfig.upsert({
          where: { siteId },
          create: { tenantId: scopedTenantId, siteId, profile: modules.profile, ...modulesToColumns(modules.modules), updatedById: actorId ?? null },
          update: { profile: modules.profile, ...modulesToColumns(modules.modules), updatedById: actorId ?? null },
        });
      }
      if (input.status === "SUSPENDED" && existing.status !== "SUSPENDED") {
        await tx.adminAuditLog.create({
          data: { action: "SITE_SUSPENDED", actor: "admin", actorUserId: actorId ?? null, tenantId: scopedTenantId, siteId, metadata: { previousStatus: existing.status } },
        });
      } else if (input.status && input.status !== "SUSPENDED" && existing.status === "SUSPENDED") {
        await tx.adminAuditLog.create({
          data: { action: "SITE_REACTIVATED", actor: "admin", actorUserId: actorId ?? null, tenantId: scopedTenantId, siteId, metadata: { status: input.status } },
        });
      }
      await tx.adminAuditLog.create({
        data: {
          action: modules ? "SITE_AND_MODULES_UPDATED" : "SITE_UPDATED",
          actor: "admin",
          actorUserId: actorId ?? null,
          tenantId: scopedTenantId,
          siteId,
          metadata: { slug: nextSlug ?? null, domain: nextDomain, environment: nextEnvironment, status: nextStatus, profile: modules?.profile ?? null },
        },
      });
      return tx.site.findUniqueOrThrow({ where: { id: siteId }, include: siteInclude });
    });
    return serializeSite(site);
  } catch (error) {
    if (isUniqueError(error)) throw new AppError(409, "SITE_CONFLICT", "Ya existe un sitio con ese slug o dominio");
    throw error;
  }
}

export async function getSiteModulesForActor(actor: TenantActor, tenantId: string, siteId: string) {
  const scopedTenantId = resolveTenantId(actor, tenantId);
  const site = await prisma.site.findFirst({ where: { id: siteId, tenantId: scopedTenantId }, include: { moduleConfig: true } });
  if (!site) throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
  const result = await getSiteModules(site.id, scopedTenantId);
  return {
    siteId: site.id,
    tenantId: site.tenantId,
    profile: result.state.profile,
    modules: result.state.modules,
    source: result.source,
  };
}

export async function updateSiteModules(
  actor: TenantActor,
  tenantId: string,
  siteId: string,
  input: { profile?: ModuleProfile; modules: Partial<Record<PlatformModuleKey, boolean>> },
  actorId?: string
) {
  const scopedTenantId = resolveTenantId(actor, tenantId);
  if (actor.role !== "SUPER_ADMIN") throw new AppError(403, "FORBIDDEN", "Solo SUPER_ADMIN puede configurar módulos");
  const existing = await prisma.site.findFirst({ where: { id: siteId, tenantId: scopedTenantId }, include: { moduleConfig: true } });
  if (!existing) throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
  const profile: ModuleProfile = input.profile ?? (existing.moduleConfig?.profile as ModuleProfile | undefined) ?? "CUSTOM";
  const current = existing.moduleConfig ? modulesFromConfig(existing.moduleConfig).modules : Object.fromEntries(MODULE_KEYS.map((key) => [key, true])) as Record<PlatformModuleKey, boolean>;
  const next = { ...current, ...input.modules } as Record<PlatformModuleKey, boolean>;
  const issues = validateModuleDependencies(next);
  if (issues.length > 0) throw new AppError(400, "MODULE_DEPENDENCY_INVALID", issues.join(" "));
  const saved = await prisma.$transaction(async (tx) => {
    const config = await tx.siteModuleConfig.upsert({
      where: { siteId },
      create: { tenantId: scopedTenantId, siteId, profile, ...modulesToColumns(next), updatedById: actorId ?? null },
      update: { profile, ...modulesToColumns(next), updatedById: actorId ?? null },
    });
    await tx.adminAuditLog.create({
      data: {
        action: "SITE_MODULES_UPDATED",
        actor: "admin",
        actorUserId: actorId ?? null,
        tenantId: scopedTenantId,
        siteId,
        metadata: { profile, modules: next },
      },
    });
    return config;
  });
  return { siteId, tenantId: scopedTenantId, profile: saved.profile as ModuleProfile, modules: modulesFromConfig(saved).modules, source: "site" as const };
}

export { getProfileModules };
