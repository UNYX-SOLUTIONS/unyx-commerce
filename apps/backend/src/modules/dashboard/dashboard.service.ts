import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveTenantId, type TenantActor } from "../../middleware/tenantScope.js";
import { localDateString } from "../bookings/bookings.time.js";

export interface PlatformModuleDto {
  key: string;
  group: string;
  label: string;
  route: string;
  status: "PENDING";
}

export const PENDING_MODULES: PlatformModuleDto[] = [
  { key: "comercio.cupones", group: "Comercio", label: "Cupones", route: "/comercio/cupones", status: "PENDING" },
  { key: "gestion.reportes", group: "Gestión", label: "Reportes", route: "/gestion/reportes", status: "PENDING" },
  { key: "gestion.integraciones", group: "Gestión", label: "Integraciones", route: "/gestion/integraciones", status: "PENDING" },
  { key: "gestion.usuarios-permisos", group: "Gestión", label: "Usuarios y permisos", route: "/gestion/usuarios-permisos", status: "PENDING" },
];

export async function getSuperAdminDashboard() {
  const [tenantsTotal, tenantsActive, sitesTotal, clientAdminsTotal, tenants] =
    await prisma.$transaction([
      prisma.tenant.count(),
      prisma.tenant.count({ where: { status: "ACTIVE" } }),
      prisma.site.count(),
      prisma.user.count({ where: { role: "CLIENT_ADMIN" } }),
      prisma.tenant.findMany({
        include: {
          sites: { orderBy: { name: "asc" } },
          _count: { select: { users: true } },
        },
        orderBy: [{ createdAt: "desc" }],
      }),
    ]);

  return {
    stats: {
      tenantsTotal,
      tenantsActive,
      sitesTotal,
      clientAdminsTotal,
      modulesPending: PENDING_MODULES.length,
    },
    tenants: tenants.map((tenant) => ({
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
    })),
  };
}

export async function getTenantDashboard(actor: TenantActor, requestedTenantId?: string) {
  const tenantId = resolveTenantId(actor, requestedTenantId);
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: {
      sites: { orderBy: { name: "asc" } },
      _count: { select: { users: true } },
    },
  });

  if (!tenant) {
    throw new AppError(404, "TENANT_NOT_FOUND", "Cliente no encontrado");
  }

  return {
    tenant: {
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
    },
    modules: PENDING_MODULES,
    bookings: await getTenantBookingIndicators(tenant.id, tenant.sites),
    generatedAt: new Date().toISOString(),
  };
}

function startOfLocalDayUtc(date: Date, timeZone: string): Date {
  const localDate = localDateString(date, timeZone);
  const [y, m, d] = localDate.split("-").map(Number);
  let guess = Date.UTC(y!, m! - 1, d!, 0, 0, 0);
  for (let i = 0; i < 3; i += 1) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
    const offset = asUtc - guess;
    const next = Date.UTC(y!, m! - 1, d!, 0, 0, 0) - offset;
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

async function getTenantBookingIndicators(tenantId: string, sites: Array<{ id: string; timezone: string }>) {
  const now = new Date();
  const todayRanges = sites.map((site) => {
    const start = startOfLocalDayUtc(now, site.timezone);
    return { siteId: site.id, startsAt: { gte: start, lt: new Date(start.getTime() + 86400000) } };
  });
  const [statusGroups, today, upcoming, occupancy, byServiceGroups, payments] = await Promise.all([
    prisma.booking.groupBy({ by: ["status"], where: { tenantId }, _count: { _all: true } }),
    todayRanges.length ? prisma.booking.count({ where: { tenantId, OR: todayRanges, status: { in: ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED"] } } }) : Promise.resolve(0),
    prisma.booking.count({ where: { tenantId, startsAt: { gte: now }, status: { in: ["PENDING_PAYMENT", "CONFIRMED", "RESCHEDULED"] } } }),
    prisma.booking.aggregate({ where: { tenantId, startsAt: { gte: now, lte: new Date(now.getTime() + 30 * 86400000) }, status: { in: ["CONFIRMED", "RESCHEDULED"] } }, _sum: { durationMinutes: true } }),
    prisma.booking.groupBy({ by: ["serviceId"], where: { tenantId }, _count: { _all: true } }),
    prisma.payment.groupBy({ by: ["environment", "currency"], where: { tenantId, status: "PAID", order: { booking: { isNot: null } } }, _sum: { confirmedAmountCents: true } }),
  ]);
  const counts: Record<string, number> = {};
  for (const group of statusGroups) counts[group.status] = group._count._all;
  const serviceIds = byServiceGroups.map((g) => g.serviceId);
  const serviceRows = serviceIds.length ? await prisma.bookingService.findMany({ where: { id: { in: serviceIds }, tenantId }, include: { product: { select: { name: true } } } }) : [];
  const serviceName = new Map(serviceRows.map((s) => [s.id, s.product.name]));
  const sandboxPaidCents = payments.filter((p) => p.environment === "SANDBOX").reduce((sum, p) => sum + (p._sum.confirmedAmountCents ?? 0), 0);
  const productionPaidCents = payments.filter((p) => p.environment === "PRODUCTION").reduce((sum, p) => sum + (p._sum.confirmedAmountCents ?? 0), 0);
  return {
    indicators: {
      today,
      upcoming,
      pendingPayment: counts.PENDING_PAYMENT ?? 0,
      confirmed: (counts.CONFIRMED ?? 0) + (counts.RESCHEDULED ?? 0),
      rescheduled: counts.RESCHEDULED ?? 0,
      completed: counts.COMPLETED ?? 0,
      cancelled: counts.CANCELLED ?? 0,
      noShow: counts.NO_SHOW ?? 0,
      expired: counts.EXPIRED ?? 0,
      pendingResolution: counts.PENDING_RESOLUTION ?? 0,
      occupancyMinutesNext30Days: occupancy._sum.durationMinutes ?? 0,
    },
    byService: byServiceGroups
      .map((g) => ({ serviceId: g.serviceId, serviceName: serviceName.get(g.serviceId) ?? "Servicio", count: g._count._all }))
      .sort((a, b) => b.count - a.count),
    revenue: {
      sandboxPaidCents,
      productionPaidCents,
      realOperationsPaidCents: productionPaidCents,
      note: "Los ingresos Sandbox se muestran separados y no representan cobros reales. Las reservas pendientes de pago no se contabilizan como ingresos.",
    },
  };
}
