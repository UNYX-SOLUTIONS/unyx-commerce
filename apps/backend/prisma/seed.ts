import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const superAdminPassword = process.env.SEED_SUPERADMIN_PASSWORD || "CommerceAdmin123!";
  const clientAdminPassword = process.env.SEED_CLIENT_ADMIN_PASSWORD || "PaoBarzallo123!";

  const superAdminHash = await bcrypt.hash(superAdminPassword, 10);

  await prisma.user.upsert({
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

  const existingSite = await prisma.site.findFirst({
    where: { tenantId: paoTenant.id, name: "Sitio principal" },
  });

  if (!existingSite) {
    await prisma.site.create({
      data: {
        name: "Sitio principal",
        domain: "pao-barzallo.demo",
        status: "PENDING",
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

  console.log(
    "Seed de UNYX Commerce completado: superadministrador, cliente demo Pao Barzallo y sitio principal."
  );
}

main()
  .catch((error) => {
    console.error("Error ejecutando el seed:", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
