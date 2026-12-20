import type { Menu, MenuItem, MenuLocation } from "@prisma/client";
import type { MenuItemsUpdateInput } from "@unyx-commerce/shared-schemas";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "./scope.js";

type MenuWithItems = Menu & { items: MenuItem[] };

export function serializeMenu(menu: MenuWithItems, items = menu.items) {
  return {
    id: menu.id,
    siteId: menu.siteId,
    location: menu.location,
    name: menu.name,
    revision: menu.revision,
    updatedAt: menu.updatedAt.toISOString(),
    items: [...items]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        id: item.id,
        label: item.label,
        linkType: item.linkType,
        target: item.target,
        position: item.position,
        visible: item.visible,
      })),
  };
}

export async function ensureMenus(scope: SiteScope): Promise<MenuWithItems[]> {
  const locations: Array<{ location: MenuLocation; name: string }> = [
    { location: "HEADER", name: "Menú principal" },
    { location: "FOOTER", name: "Menú del pie" },
  ];

  for (const item of locations) {
    await prisma.menu.upsert({
      where: { siteId_location: { siteId: scope.siteId, location: item.location } },
      update: {},
      create: {
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        location: item.location,
        name: item.name,
      },
    });
  }

  return prisma.menu.findMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId },
    include: { items: { orderBy: { position: "asc" } } },
  });
}

export async function getMenus(scope: SiteScope) {
  const menus = await ensureMenus(scope);
  const header = menus.find((menu) => menu.location === "HEADER");
  const footer = menus.find((menu) => menu.location === "FOOTER");

  if (!header || !footer) {
    throw new AppError(500, "MENU_SETUP_ERROR", "No fue posible inicializar los menús del sitio");
  }

  return {
    header: serializeMenu(header),
    footer: serializeMenu(footer),
  };
}

export async function updateMenuItems(
  scope: SiteScope,
  menuId: string,
  input: MenuItemsUpdateInput
) {
  const menu = await prisma.menu.findFirst({
    where: { id: menuId, tenantId: scope.tenantId, siteId: scope.siteId },
  });
  if (!menu) {
    throw new AppError(404, "MENU_NOT_FOUND", "Menú no encontrado");
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.menuItem.deleteMany({ where: { menuId: menu.id } });

    if (input.items.length > 0) {
      await tx.menuItem.createMany({
        data: input.items.map((item, index) => ({
          menuId: menu.id,
          tenantId: scope.tenantId,
          siteId: scope.siteId,
          label: item.label,
          linkType: item.linkType,
          target: item.target,
          position: index,
          visible: item.visible,
        })),
      });
    }

    return tx.menu.update({
      where: { id: menu.id },
      data: { revision: { increment: 1 } },
      include: { items: { orderBy: { position: "asc" } } },
    });
  });

  return serializeMenu(updated);
}

export async function getPublicMenu(scope: SiteScope, location: MenuLocation) {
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
    items: menu ? serializeMenu(menu).items.filter((item) => item.visible) : [],
  };
}
