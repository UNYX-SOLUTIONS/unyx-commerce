import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { SiteModuleConfig, TenantStatus } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveSiteScope } from "../cms/scope.js";
import { getActor } from "../cms/cms.utils.js";
import type { PlatformModuleKey, ModuleProfile, PlatformModuleProfileDto, SiteModuleState } from "@unyx-commerce/shared-types";

export const MODULE_KEYS: PlatformModuleKey[] = [
  "CMS",
  "CATALOG",
  "DIGITAL_PRODUCTS",
  "PHYSICAL_PRODUCTS",
  "SERVICES",
  "BOOKINGS",
  "PAYMENTS",
  "NOTIFICATIONS",
  "BUYER_MANAGEMENT",
  "DIGITAL_DELIVERY",
];

export const MODULE_COLUMN: Record<PlatformModuleKey, keyof Pick<SiteModuleConfig,
  "cmsEnabled" | "catalogEnabled" | "digitalProductsEnabled" | "physicalProductsEnabled" | "servicesEnabled" | "bookingsEnabled" | "paymentsEnabled" | "notificationsEnabled" | "buyerManagementEnabled" | "digitalDeliveryEnabled">> = {
  CMS: "cmsEnabled",
  CATALOG: "catalogEnabled",
  DIGITAL_PRODUCTS: "digitalProductsEnabled",
  PHYSICAL_PRODUCTS: "physicalProductsEnabled",
  SERVICES: "servicesEnabled",
  BOOKINGS: "bookingsEnabled",
  PAYMENTS: "paymentsEnabled",
  NOTIFICATIONS: "notificationsEnabled",
  BUYER_MANAGEMENT: "buyerManagementEnabled",
  DIGITAL_DELIVERY: "digitalDeliveryEnabled",
};

export const MODULE_LABELS: Record<PlatformModuleKey, string> = {
  CMS: "CMS / Sitio web",
  CATALOG: "Catálogo",
  DIGITAL_PRODUCTS: "Productos digitales",
  PHYSICAL_PRODUCTS: "Productos físicos",
  SERVICES: "Servicios",
  BOOKINGS: "Reservas",
  PAYMENTS: "Pagos",
  NOTIFICATIONS: "Notificaciones",
  BUYER_MANAGEMENT: "Gestión de compradores",
  DIGITAL_DELIVERY: "Entrega digital",
};

function stateFromBooleans(profile: ModuleProfile, values: Partial<Record<PlatformModuleKey, boolean>>): SiteModuleState {
  const modules = {} as Record<PlatformModuleKey, boolean>;
  for (const key of MODULE_KEYS) modules[key] = Boolean(values[key]);
  return { profile, modules };
}

export const MODULE_PROFILES: PlatformModuleProfileDto[] = [
  {
    id: "INFORMATIONAL",
    label: "Sitio informativo",
    description: "CMS y páginas publicadas; sin comercio ni reservas.",
    modules: stateFromBooleans("INFORMATIONAL", { CMS: true }).modules,
  },
  {
    id: "DIGITAL_STORE",
    label: "Tienda digital",
    description: "Catálogo, productos digitales, pagos, notificaciones, compradores y entrega digital.",
    modules: stateFromBooleans("DIGITAL_STORE", { CMS: true, CATALOG: true, DIGITAL_PRODUCTS: true, PAYMENTS: true, NOTIFICATIONS: true, BUYER_MANAGEMENT: true, DIGITAL_DELIVERY: true }).modules,
  },
  {
    id: "PHYSICAL_STORE",
    label: "Tienda física",
    description: "Catálogo y productos físicos con pagos, notificaciones y gestión de compradores.",
    modules: stateFromBooleans("PHYSICAL_STORE", { CMS: true, CATALOG: true, PHYSICAL_PRODUCTS: true, PAYMENTS: true, NOTIFICATIONS: true, BUYER_MANAGEMENT: true }).modules,
  },
  {
    id: "SERVICES",
    label: "Servicios",
    description: "Catálogo de servicios, pagos, notificaciones y compradores; sin agenda de reservas.",
    modules: stateFromBooleans("SERVICES", { CMS: true, CATALOG: true, SERVICES: true, PAYMENTS: true, NOTIFICATIONS: true, BUYER_MANAGEMENT: true }).modules,
  },
  {
    id: "BOOKINGS",
    label: "Reservas",
    description: "Servicios reservables, agenda, pagos, notificaciones y compradores.",
    modules: stateFromBooleans("BOOKINGS", { CMS: true, CATALOG: true, SERVICES: true, BOOKINGS: true, PAYMENTS: true, NOTIFICATIONS: true, BUYER_MANAGEMENT: true }).modules,
  },
  {
    id: "MIXED",
    label: "Modelo mixto",
    description: "Todos los módulos habilitados (digital, físico, servicios, reservas y entrega digital).",
    modules: stateFromBooleans("MIXED", Object.fromEntries(MODULE_KEYS.map((key) => [key, true])) as Record<PlatformModuleKey, boolean>).modules,
  },
];

export function getProfileModules(profile: ModuleProfile): Record<PlatformModuleKey, boolean> {
  if (profile === "CUSTOM") return stateFromBooleans("CUSTOM", { CMS: true }).modules;
  const found = MODULE_PROFILES.find((item) => item.id === profile) ?? MODULE_PROFILES[0]!;
  return { ...found.modules };
}

export function modulesFromConfig(config: SiteModuleConfig | null | undefined): SiteModuleState {
  if (!config) {
    return {
      profile: "CUSTOM",
      modules: Object.fromEntries(MODULE_KEYS.map((key) => [key, true])) as Record<PlatformModuleKey, boolean>,
    };
  }
  const modules = {} as Record<PlatformModuleKey, boolean>;
  for (const key of MODULE_KEYS) modules[key] = Boolean(config[MODULE_COLUMN[key]]);
  return { profile: config.profile as ModuleProfile, modules };
}

export function modulesToColumns(modules: Record<PlatformModuleKey, boolean>): Record<string, boolean> {
  const data: Record<string, boolean> = {};
  for (const key of MODULE_KEYS) data[MODULE_COLUMN[key]] = Boolean(modules[key]);
  return data;
}

export function validateModuleDependencies(modules: Record<PlatformModuleKey, boolean>): string[] {
  const issues: string[] = [];
  if (modules.DIGITAL_PRODUCTS && !modules.CATALOG) issues.push("Productos digitales requiere habilitar Catálogo.");
  if (modules.PHYSICAL_PRODUCTS && !modules.CATALOG) issues.push("Productos físicos requiere habilitar Catálogo.");
  if (modules.DIGITAL_DELIVERY && !modules.DIGITAL_PRODUCTS) issues.push("Entrega digital requiere habilitar Productos digitales.");
  if (modules.BOOKINGS && !modules.SERVICES) issues.push("Reservas requiere habilitar Servicios.");
  return issues;
}

export async function getSiteModules(siteId: string, tenantId: string): Promise<{ state: SiteModuleState; source: "site" | "legacy" }> {
  const config = await prisma.siteModuleConfig.findUnique({ where: { siteId } });
  if (!config || config.tenantId !== tenantId) return { state: modulesFromConfig(null), source: "legacy" };
  return { state: modulesFromConfig(config), source: "site" };
}

export async function isSiteModuleEnabled(siteId: string, tenantId: string, moduleKey: PlatformModuleKey): Promise<boolean> {
  const { state } = await getSiteModules(siteId, tenantId);
  return state.modules[moduleKey];
}

export async function assertSiteModuleEnabled(scope: { tenantId: string; siteId: string }, moduleKey: PlatformModuleKey): Promise<void> {
  if (!(await isSiteModuleEnabled(scope.siteId, scope.tenantId, moduleKey))) {
    throw new AppError(403, "MODULE_DISABLED", `El módulo ${MODULE_LABELS[moduleKey]} no está habilitado para este sitio`);
  }
}

export function assertSiteOperationalState(status: { siteStatus: string; tenantStatus: TenantStatus }, action = "operar"): void {
  if (status.tenantStatus === "SUSPENDED") {
    throw new AppError(403, "TENANT_SUSPENDED", `El cliente está suspendido; no es posible ${action} hasta reactivarlo`);
  }
  if (status.siteStatus === "SUSPENDED") {
    throw new AppError(403, "SITE_SUSPENDED", `El sitio está suspendido; no es posible ${action} hasta reactivarlo`);
  }
}

export async function assertSiteOperational(scope: { tenantId: string; siteId: string }, action = "operar"): Promise<void> {
  const [site, tenant] = await Promise.all([
    prisma.site.findFirst({ where: { id: scope.siteId, tenantId: scope.tenantId }, select: { status: true } }),
    prisma.tenant.findUnique({ where: { id: scope.tenantId }, select: { status: true } }),
  ]);
  if (!site || !tenant) throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
  assertSiteOperationalState({ siteStatus: site.status, tenantStatus: tenant.status }, action);
}

function scopeParamsFromRequest(req: Request): { siteId?: unknown; tenantId?: unknown } {
  const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
  return {
    siteId: req.query.siteId ?? body.siteId ?? req.headers["x-site-id"],
    tenantId: req.query.tenantId ?? body.tenantId ?? req.headers["x-tenant-id"],
  };
}

/**
 * Middleware administrativo: resuelve el sitio, valida suspensión y módulo.
 * Las lecturas se permiten en sitios suspendidos para conservar historial; las escrituras se bloquean.
 */
export function requireSiteModule(moduleKey: PlatformModuleKey, options: { allowReadWhenSuspended?: boolean; allowWhenSuspended?: boolean } = {}): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const scope = await resolveSiteScope(getActor(req), scopeParamsFromRequest(req));
      const method = req.method.toUpperCase();
      const isRead = method === "GET" || method === "HEAD" || method === "OPTIONS";
      const [site, tenant] = await Promise.all([
        prisma.site.findUnique({ where: { id: scope.siteId }, select: { status: true } }),
        prisma.tenant.findUnique({ where: { id: scope.tenantId }, select: { status: true } }),
      ]);
      if (!site || !tenant) throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
      const suspendedAllowed = options.allowWhenSuspended || (isRead && options.allowReadWhenSuspended !== false);
      if (!suspendedAllowed) {
        assertSiteOperationalState({ siteStatus: site.status, tenantStatus: tenant.status }, isRead ? "consultar" : "operar sobre datos");
      }
      const { state } = await getSiteModules(scope.siteId, scope.tenantId);
      if (!state.modules[moduleKey]) {
        throw new AppError(403, "MODULE_DISABLED", `El módulo ${MODULE_LABELS[moduleKey]} no está habilitado para este sitio`);
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

function hashCredentialKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Middleware público Storefront: valida suspensión, módulo y (si el sitio tiene credenciales activas)
 * la clave privada enviada en `x-storefront-key` o `Authorization: Bearer <clave>`.
 * Sitios existentes sin credenciales siguen funcionando por siteKey/slug/dominio para compatibilidad.
 */
export function requireStorefrontModule(moduleKey?: PlatformModuleKey): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const raw = typeof req.params.siteKey === "string" ? req.params.siteKey.trim() : "";
      const key = raw.toLowerCase();
      if (!raw) throw new AppError(400, "SITE_REQUIRED", "Debe indicar el sitio web");
      const site = await prisma.site.findFirst({
        where: { OR: [{ id: raw }, { slug: key }, { domain: key }] },
        include: { tenant: { select: { status: true } }, moduleConfig: true },
      });
      if (!site) throw new AppError(404, "SITE_NOT_FOUND", "Sitio web no encontrado");
      assertSiteOperationalState({ siteStatus: site.status, tenantStatus: site.tenant.status }, "operar el sitio");

      const anyCredentials = await prisma.storefrontCredential.findMany({ where: { siteId: site.id }, orderBy: { createdAt: "desc" } });
      if (anyCredentials.length > 0) {
        const activeCredentials = anyCredentials.filter((item) => item.status === "ACTIVE");
        const headerValue = typeof req.headers["x-storefront-key"] === "string" ? req.headers["x-storefront-key"].trim() : "";
        const bearer = typeof req.headers.authorization === "string" && /^Bearer\s+/i.test(req.headers.authorization)
          ? req.headers.authorization.replace(/^Bearer\s+/i, "").trim()
          : "";
        const presented = headerValue || bearer;
        if (!presented) throw new AppError(401, "STOREFRONT_CREDENTIAL_REQUIRED", "Este sitio requiere una credencial Storefront activa (x-storefront-key)");
        const prefix = presented.startsWith("unyx_sf_") ? presented.slice(0, presented.indexOf(".") > 0 ? presented.indexOf(".") : presented.length) : "";
        const credential = activeCredentials.find((item) => item.keyPrefix === prefix);
        if (!credential) throw new AppError(401, "STOREFRONT_CREDENTIAL_INVALID", "Credencial Storefront inválida o revocada");
        const presentedHash = Buffer.from(hashCredentialKey(presented), "hex");
        const expectedHash = Buffer.from(credential.keyHash, "hex");
        if (presentedHash.length !== expectedHash.length || !timingSafeEqual(presentedHash, expectedHash)) {
          throw new AppError(401, "STOREFRONT_CREDENTIAL_INVALID", "Credencial Storefront inválida o revocada");
        }
        const cronOrigin = typeof req.headers.origin === "string" ? req.headers.origin.replace(/\/+$/, "") : "";
        if (credential.allowedOrigins.length > 0 && cronOrigin && !credential.allowedOrigins.includes(cronOrigin)) {
          throw new AppError(403, "STOREFRONT_ORIGIN_NOT_ALLOWED", "Origen no autorizado para esta credencial Storefront");
        }
        await prisma.storefrontCredential.update({ where: { id: credential.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
      }

      if (moduleKey) {
        const state = modulesFromConfig(site.moduleConfig);
        if (!state.modules[moduleKey]) {
          throw new AppError(403, "MODULE_DISABLED", `El módulo ${MODULE_LABELS[moduleKey]} no está habilitado para este sitio`);
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
