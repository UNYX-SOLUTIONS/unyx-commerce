import { randomUUID } from "node:crypto";
import { Prisma, type SiteModuleConfig, type TenantStatus } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveTenantId, type TenantActor } from "../../middleware/tenantScope.js";
import type { ModuleProfile, PlatformModuleKey, SiteModuleState } from "@unyx-commerce/shared-types";
import type { TenantCreateInput as SharedTenantCreateInput, TenantUpdateInput as SharedTenantUpdateInput } from "@unyx-commerce/shared-schemas";
import {
  getProfileModules,
  modulesFromConfig,
  modulesToColumns,
  validateModuleDependencies,
} from "../provisioning/siteModules.js";

export type TenantCreateInput = SharedTenantCreateInput;
export type TenantUpdateInput = SharedTenantUpdateInput;

const tenantInclude = {
  sites: { include: { moduleConfig: true }, orderBy: { name: "asc" as const } },
  _count: { select: { users: true } },
} satisfies Prisma.TenantInclude;

type TenantRecord = Prisma.TenantGetPayload<{ include: typeof tenantInclude }>;

export interface TenantSummaryDto {
  id: string;
  name: string;
  legalName: string | null;
  taxId: string | null;
  slug: string;
  contactEmail: string | null;
  contactPhone: string | null;
  country: string;
  currency: string;
  timezone: string;
  status: TenantStatus;
  sites: Array<{
    id: string;
    name: string;
    slug: string | null;
    domain: string | null;
    allowedOrigins: string[];
    locale: string;
    timezone: string;
    currency: string;
    environment: string;
    status: "ACTIVE" | "PENDING" | "SUSPENDED";
    modules: SiteModuleState;
    moduleConfigSource: "site" | "legacy";
  }>;
  usersCount: number;
  adminsCount: number;
  createdAt: string;
  updatedAt: string;
}

function serializeSite(site: TenantRecord["sites"][number]) {
  const state = modulesFromConfig(site.moduleConfig);
  return {
    id: site.id,
    name: site.name,
    slug: site.slug,
    domain: site.domain,
    allowedOrigins: site.allowedOrigins ?? [],
    locale: site.locale,
    timezone: site.timezone,
    currency: site.currency,
    environment: site.environment,
    status: site.status as "ACTIVE" | "PENDING" | "SUSPENDED",
    modules: state,
    moduleConfigSource: site.moduleConfig ? ("site" as const) : ("legacy" as const),
  };
}

function serializeTenant(tenant: TenantRecord): TenantSummaryDto {
  return {
    id: tenant.id,
    name: tenant.name,
    legalName: tenant.legalName,
    taxId: tenant.taxId,
    slug: tenant.slug,
    contactEmail: tenant.contactEmail,
    contactPhone: tenant.contactPhone,
    country: tenant.country,
    currency: tenant.currency,
    timezone: tenant.timezone,
    status: tenant.status,
    sites: tenant.sites.map(serializeSite),
    usersCount: tenant._count.users,
    adminsCount: tenant._count.users,
    createdAt: tenant.createdAt.toISOString(),
    updatedAt: tenant.updatedAt.toISOString(),
  };
}

function normalizeOptional(value: string | undefined | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function normalizeDomain(value: string | undefined | null): string | null {
  const normalized = normalizeOptional(value)?.toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "") ?? null;
  if (!normalized) return null;
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(normalized)) {
    throw new AppError(400, "INVALID_SITE_DOMAIN", "El dominio solo admite letras minúsculas, números, puntos y guiones (sin protocolo ni ruta)");
  }
  return normalized;
}

export function normalizeSlug(value: string): string {
  return value.trim().toLowerCase();
}

export function assertValidOrigins(origins: string[] | undefined, environment = "STAGING"): string[] {
  const normalized = [...new Set((origins ?? []).map((origin) => origin.trim().replace(/\/+$/, "")))];
  for (const origin of normalized) {
    try {
      const url = new URL(origin);
      if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin) {
        throw new Error("invalid origin");
      }
      if (environment === "PRODUCTION" && url.protocol !== "https:") {
        throw new AppError(400, "ORIGIN_HTTPS_REQUIRED", "Los orígenes autorizados deben usar HTTPS en producción");
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(400, "INVALID_ALLOWED_ORIGIN", `Origen autorizado inválido: ${origin}`);
    }
  }
  return normalized;
}

export function resolveSiteModulesInput(input: {
  moduleProfile?: ModuleProfile;
  modules?: Partial<Record<PlatformModuleKey, boolean>>;
  existing?: SiteModuleConfig | null;
}): { profile: ModuleProfile; modules: Record<PlatformModuleKey, boolean> } {
  const profile = input.moduleProfile ?? (input.modules ? "CUSTOM" : "INFORMATIONAL");
  const base = profile === "CUSTOM"
    ? (input.existing ? modulesFromConfig(input.existing).modules : getProfileModules("CUSTOM"))
    : getProfileModules(profile);
  const modules = { ...base, ...(input.modules ?? {}) } as Record<PlatformModuleKey, boolean>;
  const issues = validateModuleDependencies(modules);
  if (issues.length > 0) {
    throw new AppError(400, "MODULE_DEPENDENCY_INVALID", issues.join(" "));
  }
  return { profile, modules };
}

async function assertUniqueTenantSlug(slug: string, excludeId?: string): Promise<void> {
  const existing = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (existing && existing.id !== excludeId) {
    throw new AppError(409, "TENANT_SLUG_EXISTS", "Ya existe un cliente con ese slug");
  }
}

async function assertUniqueSiteSlug(slug: string, excludeId?: string): Promise<void> {
  const existing = await prisma.site.findUnique({ where: { slug }, select: { id: true } });
  if (existing && existing.id !== excludeId) {
    throw new AppError(409, "SITE_SLUG_EXISTS", "Ya existe un sitio con ese slug");
  }
}

async function assertUniqueSiteDomain(domain: string | null, excludeId?: string): Promise<void> {
  if (!domain) return;
  const existing = await prisma.site.findUnique({ where: { domain }, select: { id: true } });
  if (existing && existing.id !== excludeId) {
    throw new AppError(409, "SITE_DOMAIN_EXISTS", "Ya existe un sitio con ese dominio");
  }
}

function isUniqueError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002";
}

export async function listTenants(actor: TenantActor, query: { status?: TenantStatus; search?: string }): Promise<TenantSummaryDto[]> {
  const forcedTenantId = actor.role === "SUPER_ADMIN" ? undefined : resolveTenantId(actor);
  const where: Prisma.TenantWhereInput = {
    ...(forcedTenantId ? { id: forcedTenantId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: "insensitive" } },
            { legalName: { contains: query.search, mode: "insensitive" } },
            { slug: { contains: query.search, mode: "insensitive" } },
            { contactEmail: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const tenants = await prisma.tenant.findMany({ where, include: tenantInclude, orderBy: [{ name: "asc" }] });
  return tenants.map(serializeTenant);
}

export async function getTenant(actor: TenantActor, requestedTenantId: string): Promise<TenantSummaryDto> {
  const tenantId = resolveTenantId(actor, requestedTenantId);
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, include: tenantInclude });
  if (!tenant) throw new AppError(404, "TENANT_NOT_FOUND", "Cliente no encontrado");
  return serializeTenant(tenant);
}

export async function createTenant(input: TenantCreateInput, actorId?: string): Promise<TenantSummaryDto> {
  const slug = normalizeSlug(input.slug);
  await assertUniqueTenantSlug(slug);

  let siteData: { site: Prisma.SiteCreateWithoutTenantInput; module: { profile: ModuleProfile; modules: Record<PlatformModuleKey, boolean> } } | null = null;
  if (input.site?.name) {
    const siteSlug = normalizeSlug(input.site.slug || slug);
    const domain = normalizeDomain(input.site.domain);
    const environment = (input.site.environment ?? "STAGING").toUpperCase();
    const allowedOrigins = assertValidOrigins(input.site.allowedOrigins, environment);
    const modules = resolveSiteModulesInput({ moduleProfile: input.site.moduleProfile, modules: input.site.modules });
    siteData = {
      site: {
        name: input.site.name.trim(),
        slug: siteSlug,
        domain,
        allowedOrigins,
        locale: input.site.locale ?? "es-EC",
        currency: (input.site.currency ?? input.currency ?? "USD").toUpperCase(),
        timezone: input.site.timezone ?? input.timezone ?? "America/Guayaquil",
        environment,
        status: input.site.status ?? "PENDING",
      },
      module: modules,
    };
  }

  try {
    const tenant = await prisma.$transaction(async (tx) => {
      const created = await tx.tenant.create({
        data: {
          name: input.name.trim(),
          legalName: normalizeOptional(input.legalName),
          taxId: normalizeOptional(input.taxId),
          slug,
          contactEmail: normalizeOptional(input.contactEmail)?.toLowerCase() ?? null,
          contactPhone: normalizeOptional(input.contactPhone),
          country: (input.country ?? "EC").toUpperCase(),
          currency: (input.currency ?? "USD").toUpperCase(),
          timezone: input.timezone ?? "America/Guayaquil",
          status: input.status ?? "PENDING",
        },
      });
      let createdSiteId: string | null = null;
      if (siteData) {
        const site = await tx.site.create({ data: { ...siteData.site, tenantId: created.id } });
        createdSiteId = site.id;
        await tx.siteModuleConfig.create({
          data: { tenantId: created.id, siteId: site.id, profile: siteData.module.profile, ...modulesToColumns(siteData.module.modules), updatedById: actorId ?? null },
        });
      }
      await tx.adminAuditLog.create({
        data: {
          action: siteData ? "TENANT_AND_SITE_CREATED" : "TENANT_CREATED",
          actor: actorId ? "admin" : "system",
          actorUserId: actorId ?? null,
          tenantId: created.id,
          siteId: createdSiteId,
          metadata: { slug, status: created.status, siteRequested: Boolean(siteData) },
        },
      });
      return tx.tenant.findUniqueOrThrow({ where: { id: created.id }, include: tenantInclude });
    });
    return serializeTenant(tenant);
  } catch (error) {
    if (isUniqueError(error)) throw new AppError(409, "TENANT_OR_SITE_CONFLICT", "Ya existe un cliente o sitio con el slug o dominio indicado");
    throw error;
  }
}

export async function updateTenant(actor: TenantActor, tenantId: string, input: TenantUpdateInput, actorId?: string): Promise<TenantSummaryDto> {
  const scopedTenantId = resolveTenantId(actor, tenantId);
  const existing = await prisma.tenant.findUnique({ where: { id: scopedTenantId } });
  if (!existing) throw new AppError(404, "TENANT_NOT_FOUND", "Cliente no encontrado");

  const nextSlug = input.slug !== undefined ? normalizeSlug(input.slug) : undefined;
  if (nextSlug && nextSlug !== existing.slug) await assertUniqueTenantSlug(nextSlug, scopedTenantId);

  let siteData: { site: Prisma.SiteCreateWithoutTenantInput; module: { profile: ModuleProfile; modules: Record<PlatformModuleKey, boolean> } } | null = null;
  if (input.site?.name) {
    const siteSlug = normalizeSlug(input.site.slug || `${nextSlug ?? existing.slug}-${randomUUID().slice(0, 6)}`);
    await assertUniqueSiteSlug(siteSlug);
    const domain = normalizeDomain(input.site.domain);
    await assertUniqueSiteDomain(domain);
    const environment = (input.site.environment ?? "STAGING").toUpperCase();
    const allowedOrigins = assertValidOrigins(input.site.allowedOrigins, environment);
    const modules = resolveSiteModulesInput({ moduleProfile: input.site.moduleProfile, modules: input.site.modules });
    siteData = {
      site: {
        name: input.site.name.trim(),
        slug: siteSlug,
        domain,
        allowedOrigins,
        locale: input.site.locale ?? "es-EC",
        currency: (input.site.currency ?? input.currency ?? existing.currency ?? "USD").toUpperCase(),
        timezone: input.site.timezone ?? input.timezone ?? existing.timezone ?? "America/Guayaquil",
        environment,
        status: input.site.status ?? "PENDING",
      },
      module: modules,
    };
  }

  const nextStatus = input.status ?? existing.status;
  try {
    const tenant = await prisma.$transaction(async (tx) => {
      await tx.tenant.update({
        where: { id: scopedTenantId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.legalName !== undefined ? { legalName: normalizeOptional(input.legalName) } : {}),
          ...(input.taxId !== undefined ? { taxId: normalizeOptional(input.taxId) } : {}),
          ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
          ...(input.contactEmail !== undefined ? { contactEmail: normalizeOptional(input.contactEmail)?.toLowerCase() ?? null } : {}),
          ...(input.contactPhone !== undefined ? { contactPhone: normalizeOptional(input.contactPhone) } : {}),
          ...(input.country !== undefined ? { country: input.country.toUpperCase() } : {}),
          ...(input.currency !== undefined ? { currency: input.currency.toUpperCase() } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
        },
      });
      let createdSiteId: string | null = null;
      if (siteData) {
        const site = await tx.site.create({ data: { ...siteData.site, tenantId: scopedTenantId } });
        createdSiteId = site.id;
        await tx.siteModuleConfig.create({
          data: { tenantId: scopedTenantId, siteId: site.id, profile: siteData.module.profile, ...modulesToColumns(siteData.module.modules), updatedById: actorId ?? null },
        });
      }
      if (nextStatus !== existing.status) {
        await tx.adminAuditLog.create({
          data: {
            action: nextStatus === "SUSPENDED" ? "TENANT_SUSPENDED" : nextStatus === "ACTIVE" ? "TENANT_ACTIVATED" : "TENANT_STATUS_UPDATED",
            actor: actorId ? "admin" : "system",
            actorUserId: actorId ?? null,
            tenantId: scopedTenantId,
            metadata: { previousStatus: existing.status, status: nextStatus },
          },
        });
      }
      await tx.adminAuditLog.create({
        data: {
          action: createdSiteId ? "TENANT_AND_SITE_UPDATED" : "TENANT_UPDATED",
          actor: actorId ? "admin" : "system",
          actorUserId: actorId ?? null,
          tenantId: scopedTenantId,
          siteId: createdSiteId,
          metadata: { slug: nextSlug ?? existing.slug, status: nextStatus, siteCreated: Boolean(createdSiteId) },
        },
      });
      return tx.tenant.findUniqueOrThrow({ where: { id: scopedTenantId }, include: tenantInclude });
    });
    return serializeTenant(tenant);
  } catch (error) {
    if (isUniqueError(error)) throw new AppError(409, "TENANT_OR_SITE_CONFLICT", "Ya existe un cliente o sitio con el slug o dominio indicado");
    throw error;
  }
}

export async function updateTenantStatus(actor: TenantActor, tenantId: string, status: TenantStatus, actorId?: string): Promise<TenantSummaryDto> {
  return updateTenant(actor, tenantId, { status }, actorId);
}

export { assertUniqueSiteSlug, assertUniqueSiteDomain, isUniqueError };
