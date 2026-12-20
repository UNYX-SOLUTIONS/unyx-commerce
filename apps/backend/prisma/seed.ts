import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const PAO_HERO_BLOCK = {
  id: "hero-inicio",
  type: "hero",
  schemaVersion: 1,
  position: 0,
  visible: true,
  props: {
    headline: "Pao Barzallo.",
    description: "La experiencia te acompaña en esta nueva aventura.",
    desktopImageId: null,
    mobileImageId: null,
    focalPoint: { x: 0.4, y: 0.45 },
    imageFit: "cover",
    cta: {
      label: "Agenda ya",
      target: { type: "section", sectionKey: "asesorias" },
    },
    backgroundColor: "#390c0e",
    gradient: {
      enabled: true,
      from: "#390c0e",
      to: "#282322",
      angle: 135,
    },
  },
};

async function main() {
  const superAdminPassword = process.env.SEED_SUPERADMIN_PASSWORD || "CommerceAdmin123!";
  const clientAdminPassword = process.env.SEED_CLIENT_ADMIN_PASSWORD || "PaoBarzallo123!";

  const superAdminHash = await bcrypt.hash(superAdminPassword, 10);

  const superAdmin = await prisma.user.upsert({
    where: { email: "superadmin@unyxsolutions.com" },
    update: {
      name: "Superadministrador UNYX",
      role: "SUPER_ADMIN",
      active: true,
      tenantId: null,
    },
    create: {
      email: "superadmin@unyxsolutions.com",
      passwordHash: superAdminHash,
      name: "Superadministrador UNYX",
      role: "SUPER_ADMIN",
    },
  });

  const paoTenant = await prisma.tenant.upsert({
    where: { slug: "pao-barzallo" },
    update: {
      name: "Pao Barzallo",
      contactEmail: "contacto@pao-barzallo.demo",
      status: "ACTIVE",
    },
    create: {
      name: "Pao Barzallo",
      slug: "pao-barzallo",
      contactEmail: "contacto@pao-barzallo.demo",
      status: "ACTIVE",
    },
  });

  let paoSite = await prisma.site.findFirst({
    where: { tenantId: paoTenant.id, name: "Sitio principal" },
  });

  if (paoSite) {
    paoSite = await prisma.site.update({
      where: { id: paoSite.id },
      data: {
        slug: "pao-barzallo",
        domain: "pao-barzallo.demo",
        locale: "es-EC",
        timezone: "America/Guayaquil",
        status: "ACTIVE",
      },
    });
  } else {
    paoSite = await prisma.site.create({
      data: {
        name: "Sitio principal",
        slug: "pao-barzallo",
        domain: "pao-barzallo.demo",
        locale: "es-EC",
        timezone: "America/Guayaquil",
        status: "ACTIVE",
        tenantId: paoTenant.id,
      },
    });
  }

  const clientAdminHash = await bcrypt.hash(clientAdminPassword, 10);

  await prisma.user.upsert({
    where: { email: "admin@pao-barzallo.demo" },
    update: {
      name: "Administrador Pao Barzallo",
      role: "CLIENT_ADMIN",
      active: true,
      tenantId: paoTenant.id,
    },
    create: {
      email: "admin@pao-barzallo.demo",
      passwordHash: clientAdminHash,
      name: "Administrador Pao Barzallo",
      role: "CLIENT_ADMIN",
      tenantId: paoTenant.id,
    },
  });

  await prisma.theme.upsert({
    where: { siteId: paoSite.id },
    update: {},
    create: {
      tenantId: paoTenant.id,
      siteId: paoSite.id,
      primaryColor: "#390c0e",
      secondaryColor: "#F5E8B8",
      accentColor: "#fed8a8",
      headingFont: "Fraunces",
      bodyFont: "Manrope",
      buttonStyle: "pill",
      borderRadiusPx: 16,
      sectionSpacingPx: 80,
    },
  });

  const headerMenu = await prisma.menu.upsert({
    where: { siteId_location: { siteId: paoSite.id, location: "HEADER" } },
    update: {},
    create: {
      tenantId: paoTenant.id,
      siteId: paoSite.id,
      location: "HEADER",
      name: "Menú principal",
    },
  });

  if ((await prisma.menuItem.count({ where: { menuId: headerMenu.id } })) === 0) {
    await prisma.menuItem.createMany({
      data: [
        { label: "Inicio", linkType: "INTERNAL" as const, target: "/", visible: true },
        { label: "Sobre mí", linkType: "INTERNAL" as const, target: "/#sobre-mi", visible: true },
        { label: "Asesorías", linkType: "INTERNAL" as const, target: "/#asesorias", visible: true },
        { label: "Shop", linkType: "INTERNAL" as const, target: "/#shop", visible: true },
        { label: "Contacto", linkType: "INTERNAL" as const, target: "/#contacto", visible: true },
      ].map((item, index) => ({
        ...item,
        menuId: headerMenu.id,
        tenantId: paoTenant.id,
        siteId: paoSite.id,
        position: index,
      })),
    });
  }

  const footerMenu = await prisma.menu.upsert({
    where: { siteId_location: { siteId: paoSite.id, location: "FOOTER" } },
    update: {},
    create: {
      tenantId: paoTenant.id,
      siteId: paoSite.id,
      location: "FOOTER",
      name: "Menú del pie",
    },
  });

  if ((await prisma.menuItem.count({ where: { menuId: footerMenu.id } })) === 0) {
    await prisma.menuItem.createMany({
      data: [
        { label: "Términos y condiciones", linkType: "INTERNAL" as const, target: "/legal/terminos", visible: true },
        { label: "Política de privacidad", linkType: "INTERNAL" as const, target: "/legal/privacidad", visible: true },
        { label: "UNYX Solutions", linkType: "EXTERNAL" as const, target: "https://unyxsolutions.com", visible: true },
      ].map((item, index) => ({
        ...item,
        menuId: footerMenu.id,
        tenantId: paoTenant.id,
        siteId: paoSite.id,
        position: index,
      })),
    });
  }

  const existingPage = await prisma.page.findUnique({
    where: { siteId_slug: { siteId: paoSite.id, slug: "inicio" } },
  });

  if (!existingPage) {
    await prisma.$transaction(async (tx) => {
      const page = await tx.page.create({
        data: {
          tenantId: paoTenant.id,
          siteId: paoSite.id,
          title: "Inicio",
          slug: "inicio",
          status: "DRAFT",
        },
      });

      const revision = await tx.pageRevision.create({
        data: {
          pageId: page.id,
          tenantId: paoTenant.id,
          siteId: paoSite.id,
          version: 1,
          schemaVersion: 1,
          title: "Inicio",
          blocks: [PAO_HERO_BLOCK] as unknown as Prisma.InputJsonValue,
          createdById: superAdmin.id,
        },
      });

      await tx.page.update({
        where: { id: page.id },
        data: {
          status: "PUBLISHED",
          draftRevisionId: revision.id,
          publishedRevisionId: revision.id,
          publishedAt: new Date(),
        },
      });
    });
  }

  console.log(
    "Seed de UNYX Commerce completado: usuarios demo, cliente Pao Barzallo, sitio, tema, menús y página Inicio con Hero."
  );
}

main()
  .catch((error) => {
    console.error("Error ejecutando el seed:", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
