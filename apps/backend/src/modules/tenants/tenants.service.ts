import { Prisma, type TenantStatus } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveTenantId, type TenantActor } from "../../middleware/tenantScope.js";
import type {
  TenantCreateInput,
  TenantQueryInput,
  TenantUpdateInput,
} from "@unyx-commerce/shared-schemas";

const tenantInclude = {
  sites: { orderBy: { name: "asc" as const } },
  _count: { select: { users: true } },
} satisfies Prisma.TenantInclude;

type TenantRecord = Prisma.TenantGetPayload<{ include: typeof tenantInclude }>;

export interface TenantSummaryDto {
  id: string;
  name: string;
  slug: string;
  contactEmail: string | null;
  status: TenantStatus;
  sites: Array<{
    id: string;
    name: string;
    domain: string | null;
    status: "ACTIVE" | "PENDING";
  }>;
  usersCount: number;
  createdAt: string;
  updatedAt: string;
}

function serializeTenant(tenant: TenantRecord): TenantSummaryDto {
  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    contactEmail: tenant.contactEmail,
    status: tenant.status,
    sites: tenant.sites.map((site) => ({
      id: site.id,
      name: site.name,
      domain: site.domain,
      status: site.status,
    })),
    usersCount: tenant._count.users,
    createdAt: tenant.createdAt.toISOString(),
    updatedAt: tenant.updatedAt.toISOString(),
  };
}

export async function listTenants(
  actor: TenantActor,
  query: TenantQueryInput
): Promise<TenantSummaryDto[]> {
  const forcedTenantId =
    actor.role === "SUPER_ADMIN" ? undefined : resolveTenantId(actor);

  const where: Prisma.TenantWhereInput = {
    ...(forcedTenantId ? { id: forcedTenantId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: "insensitive" } },
            { slug: { contains: query.search, mode: "insensitive" } },
            { contactEmail: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const tenants = await prisma.tenant.findMany({
    where,
    include: tenantInclude,
    orderBy: [{ name: "asc" }],
  });

  return tenants.map(serializeTenant);
}

export async function getTenant(
  actor: TenantActor,
  requestedTenantId: string
): Promise<TenantSummaryDto> {
  const tenantId = resolveTenantId(actor, requestedTenantId);
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: tenantInclude,
  });

  if (!tenant) {
    throw new AppError(404, "TENANT_NOT_FOUND", "Cliente no encontrado");
  }

  return serializeTenant(tenant);
}

export async function createTenant(input: TenantCreateInput): Promise<TenantSummaryDto> {
  const existing = await prisma.tenant.findUnique({ where: { slug: input.slug } });
  if (existing) {
    throw new AppError(409, "TENANT_SLUG_EXISTS", "Ya existe un cliente con ese slug");
  }

  const tenant = await prisma.tenant.create({
    data: {
      name: input.name,
      slug: input.slug,
      contactEmail: input.contactEmail || null,
      status: input.status,
      ...(input.site?.name
        ? {
            sites: {
              create: {
                name: input.site.name,
                domain: input.site.domain || null,
                status: input.site.status,
              },
            },
          }
        : {}),
    },
    include: tenantInclude,
  });

  return serializeTenant(tenant);
}

export async function updateTenant(
  actor: TenantActor,
  tenantId: string,
  input: TenantUpdateInput
): Promise<TenantSummaryDto> {
  const scopedTenantId = resolveTenantId(actor, tenantId);

  const existing = await prisma.tenant.findUnique({ where: { id: scopedTenantId } });
  if (!existing) {
    throw new AppError(404, "TENANT_NOT_FOUND", "Cliente no encontrado");
  }

  if (input.slug && input.slug !== existing.slug) {
    const slugOwner = await prisma.tenant.findUnique({ where: { slug: input.slug } });
    if (slugOwner) {
      throw new AppError(409, "TENANT_SLUG_EXISTS", "Ya existe un cliente con ese slug");
    }
  }

  await prisma.tenant.update({
    where: { id: scopedTenantId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.contactEmail !== undefined
        ? { contactEmail: input.contactEmail || null }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.site?.name
        ? {
            sites: {
              create: {
                name: input.site.name,
                domain: input.site.domain || null,
                status: input.site.status,
              },
            },
          }
        : {}),
    },
    include: tenantInclude,
  });

  const updated = await prisma.tenant.findUniqueOrThrow({
    where: { id: scopedTenantId },
    include: tenantInclude,
  });

  return serializeTenant(updated);
}
