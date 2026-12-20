import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { resolveTenantId, type TenantActor } from "../../middleware/tenantScope.js";

export interface PlatformModuleDto {
  key: string;
  group: string;
  label: string;
  route: string;
  status: "PENDING";
}

export const PENDING_MODULES: PlatformModuleDto[] = [
  { key: "sitio-web.paginas", group: "Sitio web", label: "Páginas", route: "/sitio-web/paginas", status: "PENDING" },
  { key: "sitio-web.multimedia", group: "Sitio web", label: "Multimedia", route: "/sitio-web/multimedia", status: "PENDING" },
  { key: "sitio-web.menus", group: "Sitio web", label: "Menús", route: "/sitio-web/menus", status: "PENDING" },
  { key: "sitio-web.identidad-visual", group: "Sitio web", label: "Identidad visual", route: "/sitio-web/identidad-visual", status: "PENDING" },
  { key: "comercio.productos", group: "Comercio", label: "Productos", route: "/comercio/productos", status: "PENDING" },
  { key: "comercio.categorias", group: "Comercio", label: "Categorías", route: "/comercio/categorias", status: "PENDING" },
  { key: "comercio.pedidos", group: "Comercio", label: "Pedidos", route: "/comercio/pedidos", status: "PENDING" },
  { key: "comercio.clientes", group: "Comercio", label: "Clientes", route: "/comercio/clientes", status: "PENDING" },
  { key: "comercio.cupones", group: "Comercio", label: "Cupones", route: "/comercio/cupones", status: "PENDING" },
  { key: "comercio.pagos", group: "Comercio", label: "Pagos", route: "/comercio/pagos", status: "PENDING" },
  { key: "reservas.calendario", group: "Reservas", label: "Calendario", route: "/reservas/calendario", status: "PENDING" },
  { key: "reservas.servicios", group: "Reservas", label: "Servicios", route: "/reservas/servicios", status: "PENDING" },
  { key: "reservas.disponibilidad", group: "Reservas", label: "Disponibilidad", route: "/reservas/disponibilidad", status: "PENDING" },
  { key: "gestion.notificaciones", group: "Gestión", label: "Notificaciones", route: "/gestion/notificaciones", status: "PENDING" },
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
    generatedAt: new Date().toISOString(),
  };
}
