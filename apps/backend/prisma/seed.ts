import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { imageSize } from "image-size";
import { createCategory, createProduct, publishCategory, publishProduct } from "../src/modules/commerce/commerce.service.js";
import { DEFAULT_TEMPLATES, validateTemplateVariables } from "../src/modules/notifications/notifications.templates.js";

const prisma = new PrismaClient();
const seedDir = path.dirname(fileURLToPath(import.meta.url));
const PAO_HERO_SEED_FILE = path.join(seedDir, "seed-assets", "pao", "hero-cafe-1600.webp");

const PAO_HERO_BLOCK_BASE = {
  id: "hero-inicio",
  type: "hero",
  schemaVersion: 1,
  position: 0,
  visible: true,
  props: {
    headline: "Pao Barzallo.",
    description: "La experiencia te acompaña en esta nueva aventura.",
    desktopImageId: null as string | null,
    mobileImageId: null as string | null,
    focalPoint: { x: 0, y: 1 },
    imageFit: "cover",
    decorativeStar: true,
    cta: {
      label: "Agenda ya",
      target: { type: "section", sectionKey: "asesorias" },
    },
    backgroundColor: "#390c0e",
    gradient: {
      enabled: false,
      from: "#390c0e",
      to: "#282322",
      angle: 135,
    },
  },
};

export const PAO_HERO_BLOCK = {
  ...PAO_HERO_BLOCK_BASE,
  props: PAO_HERO_BLOCK_BASE.props,
};

function getUploadRootForSeed() {
  const configured = process.env.UPLOAD_DIR || "uploads";
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

async function ensurePaoAsset(
  tenantId: string,
  siteId: string,
  seedFile: string,
  fileName: string,
  originalName: string,
  mimeType: string,
  altText: string,
  subDir = ""
) {
  const seedPath = path.join(seedDir, "seed-assets", "pao", seedFile);
  const buffer = await readFile(seedPath);
  const checksum = createHash("sha256").update(buffer).digest("hex");
  const dimensions = imageSize(buffer);
  const targetPath = path.resolve(getUploadRootForSeed(), tenantId, siteId, fileName);

  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, buffer);

  const data = {
    originalName,
    mimeType,
    kind: "IMAGE" as const,
    sizeBytes: buffer.length,
    width: dimensions.width ?? null,
    height: dimensions.height ?? null,
    altText,
    checksum,
  };

  return prisma.mediaAsset.upsert({
    where: { siteId_fileName: { siteId, fileName } },
    update: data,
    create: { tenantId, siteId, fileName, ...data },
  });
}

async function ensurePaoHeroAsset(tenantId: string, siteId: string) {
  return ensurePaoAsset(
    tenantId,
    siteId,
    "hero-cafe-1600.webp",
    "seed-pao-hero-cafe-1600.webp",
    "hero-cafe-1600.webp",
    "image/webp",
    "Paola Barzallo en un retrato cálido de cafetería"
  );
}

async function main() {
  const seedDevUsers = process.env.APP_ENV === "development";
  let superAdmin;
  if (seedDevUsers) {
    const superAdminPassword = process.env.SEED_SUPERADMIN_PASSWORD;
    if (!superAdminPassword) throw new Error("SEED_SUPERADMIN_PASSWORD es obligatorio en desarrollo; no se usan contraseñas por defecto");
    const superAdminHash = await bcrypt.hash(superAdminPassword, 10);
    superAdmin = await prisma.user.upsert({
      where: { email: "superadmin@unyxsolutions.com" },
      update: { name: "Superadministrador UNYX", role: "SUPER_ADMIN", active: true, tenantId: null },
      create: { email: "superadmin@unyxsolutions.com", passwordHash: superAdminHash, name: "Superadministrador UNYX", role: "SUPER_ADMIN" },
    });
  } else {
    const existingSuperAdmin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN", active: true } });
    if (!existingSuperAdmin) {
      throw new Error("No existe SUPER_ADMIN. Ejecuta primero el CLI de bootstrap seguro (apps/backend/dist/cli/bootstrap-admin.js --confirm) antes de cualquier seed de contenido.");
    }
    superAdmin = existingSuperAdmin;
  }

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

  if (seedDevUsers) {
    const clientAdminPassword = process.env.SEED_CLIENT_ADMIN_PASSWORD;
    if (!clientAdminPassword) throw new Error("SEED_CLIENT_ADMIN_PASSWORD es obligatorio en desarrollo; no se usan contraseñas por defecto");
    const clientAdminHash = await bcrypt.hash(clientAdminPassword, 10);
    await prisma.user.upsert({
      where: { email: "admin@pao-barzallo.demo" },
      update: { name: "Administrador Pao Barzallo", role: "CLIENT_ADMIN", active: true, tenantId: paoTenant.id },
      create: { email: "admin@pao-barzallo.demo", passwordHash: clientAdminHash, name: "Administrador Pao Barzallo", role: "CLIENT_ADMIN", tenantId: paoTenant.id },
    });
  }

  await prisma.theme.upsert({
    where: { siteId: paoSite.id },
    update: {},
    create: {
      tenantId: paoTenant.id,
      siteId: paoSite.id,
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
    },
  });

  const existingTheme = await prisma.theme.findUnique({ where: { siteId: paoSite.id } });
  if (existingTheme && existingTheme.secondaryColor === "#F5E8B8") {
    await prisma.theme.update({ where: { id: existingTheme.id }, data: { secondaryColor: "#F5ECC7" } });
  }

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

  const footerItems = await prisma.menuItem.findMany({ where: { menuId: footerMenu.id } });
  const legacyFooter =
    footerItems.length === 0 ||
    (footerItems.length === 3 && footerItems.some((i) => i.target === "/legal/terminos"));
  if (legacyFooter) {
    await prisma.menuItem.deleteMany({ where: { menuId: footerMenu.id } });
    await prisma.menuItem.createMany({
      data: [
        { label: "Sobre mí", linkType: "INTERNAL" as const, target: "/#sobre-mi", visible: true },
        { label: "Asesorías", linkType: "INTERNAL" as const, target: "/#asesorias", visible: true },
        { label: "Shop", linkType: "INTERNAL" as const, target: "/#shop", visible: true },
        { label: "Contacto", linkType: "INTERNAL" as const, target: "/#contacto", visible: true },
      ].map((item, index) => ({
        ...item,
        menuId: footerMenu.id,
        tenantId: paoTenant.id,
        siteId: paoSite.id,
        position: index,
      })),
    });
  }

  const heroAsset = await ensurePaoHeroAsset(paoTenant.id, paoSite.id);
  const aboutNewYork = await ensurePaoAsset(paoTenant.id, paoSite.id, "about-newyork.jpg", "seed-pao-about-newyork.jpg", "about-newyork.jpg", "image/jpeg", "Paola Barzallo frente a The Vessel en Nueva York");
  const aboutDunes = await ensurePaoAsset(paoTenant.id, paoSite.id, "about-dunes.jpg", "seed-pao-about-dunes.jpg", "about-dunes.jpg", "image/jpeg", "Paola Barzallo sentada en las dunas del desierto");
  const advisoryLaptop = await ensurePaoAsset(paoTenant.id, paoSite.id, "advisory-laptop.jpg", "seed-pao-advisory-laptop.jpg", "advisory-laptop.jpg", "image/jpeg", "Paola Barzallo trabajando en su laptop");
  const advisoryVisas = await ensurePaoAsset(paoTenant.id, paoSite.id, "advisory-visas.jpg", "seed-pao-advisory-visas.jpg", "advisory-visas.jpg", "image/jpeg", "Asesorías de visas");
  const guideNy = await ensurePaoAsset(paoTenant.id, paoSite.id, "shop-guide-new-york.jpg", "seed-pao-shop-guide-new-york.jpg", "shop-guide-new-york.jpg", "image/jpeg", "Puente de Brooklyn con el skyline de Manhattan al atardecer");
  const guideEuro = await ensurePaoAsset(paoTenant.id, paoSite.id, "shop-guide-eurotrip.jpg", "seed-pao-shop-guide-eurotrip.jpg", "shop-guide-eurotrip.jpg", "image/jpeg", "Calle parisina con la Torre Eiffel al fondo");
  const guidePanama = await ensurePaoAsset(paoTenant.id, paoSite.id, "shop-guide-panama.jpg", "seed-pao-shop-guide-panama.jpg", "shop-guide-panama.jpg", "image/jpeg", "Casco Antiguo de Panamá con el skyline de la ciudad al atardecer");
  const featuredNy = await ensurePaoAsset(paoTenant.id, paoSite.id, "featured-newyork-guide.jpg", "seed-pao-featured-newyork-guide.jpg", "featured-newyork-guide.jpg", "image/jpeg", "Portada digital de New York Travel Guide");

  const paoHeroBlock = { ...PAO_HERO_BLOCK, props: { ...PAO_HERO_BLOCK.props, desktopImageId: heroAsset.id } };

  const seededBlocks = {
    wordsBar: {
      id: "words-inicio", type: "wordsBar", schemaVersion: 1, position: 1, visible: true,
      props: {
        words: ["TRAVEL", "BUSINESS", "LIFESTYLE", "EXPLORE MORE", "LIVE FULLY"],
        separator: "✦", textColor: "#390c0e", backgroundColor: "#F5ECC7",
        gradient: { enabled: false, from: "#F5ECC7", to: "#F5ECC7", angle: 90 },
        animationEnabled: false, animationDurationSec: 24,
      },
    },
    about: {
      id: "sobre-mi-inicio", type: "about", schemaVersion: 1, position: 2, visible: true,
      props: {
        eyebrow: "Sobre mí", title: "¡Hola, soy Pao!",
        bio: "Soy emprendedora, viajera y curiosa por naturaleza. Creo en las experiencias que nos transforman, en las ideas que se convierten en oportunidades y en disfrutar cada paso del camino.",
        primaryImageId: aboutNewYork.id, secondaryImageId: aboutDunes.id,
        primaryFocalPoint: { x: 0.5, y: 0.5 }, secondaryFocalPoint: { x: 0.5, y: 0.5 },
        imageFit: "cover", cta: { label: "Conoce un poquito más de mí", target: { type: "page", slug: "sobre-mi" } },
        showStamp: true, stampText: "VIAJES · HISTORIAS · RECOMENDACIONES",
      },
    },
    advisory: {
      id: "asesorias-inicio", type: "advisory", schemaVersion: 1, position: 3, visible: true,
      props: {
        eyebrow: "Asesorías personalizadas", title: "Construyamos nuevas posibilidades.",
        description: "Ideas claras, decisiones estratégicas y un plan de acción a tu medida.",
        highlight: "Tu asesoría personalizada al alcance de un click.", showStar: true,
        steps: [
          { number: "01", title: "Elige tu asesoría" },
          { number: "02", title: "Selecciona fecha y horario" },
          { number: "03", title: "Confirma tu reserva" },
          { number: "04", title: "Conéctate conmigo" },
        ],
        services: [
          { slug: "impulsa-tu-negocio", imageMediaId: advisoryLaptop.id, focalPoint: { x: 0.5, y: 0.5 } },
          { slug: "estrategia-de-marca-personal", imageMediaId: aboutNewYork.id, focalPoint: { x: 0.5, y: 0.55 } },
          { slug: "visas", imageMediaId: advisoryVisas.id, focalPoint: { x: 0.5, y: 0.5 } },
        ],
      },
    },
    shop: {
      id: "shop-inicio", type: "shop", schemaVersion: 1, position: 4, visible: true,
      props: {
        eyebrow: "Shop", title: "Para tu próxima aventura.", subtitle: "Travel guides.",
        description: "Guías digitales para descubrir el mundo a tu manera.",
        cta: { label: "Descubre más", target: { type: "page", slug: "shop" } },
        guides: [
          { guideId: "new-york", imageMediaId: guideNy.id, focalPoint: { x: 0.55, y: 0.55 } },
          { guideId: "eurotrip", imageMediaId: guideEuro.id, focalPoint: { x: 0.5, y: 0.5 } },
          { guideId: "panama", imageMediaId: guidePanama.id, focalPoint: { x: 0.5, y: 0.55 } },
        ],
      },
    },
    newsletter: {
      id: "newsletter-inicio", type: "newsletter", schemaVersion: 1, position: 5, visible: true,
      props: {
        eyebrow: "Cartas desde el camino", title: "Let's keep in touch.",
        description: "Destinos, inspiración, recursos y novedades directamente en tu correo.",
        emailPlaceholder: "tu@correo.com", buttonText: "Suscribirme", showContactLinks: false,
      },
    },
  };
  const landingOrder = ["hero", "wordsBar", "about", "advisory", "shop", "newsletter"] as const;
  const existingPage = await prisma.page.findUnique({
    where: { siteId_slug: { siteId: paoSite.id, slug: "inicio" } },
    include: { draftRevision: true, publishedRevision: true, revisions: { orderBy: { version: "desc" }, take: 1 } },
  });

  if (!existingPage) {
    await prisma.$transaction(async (tx) => {
      const page = await tx.page.create({ data: { tenantId: paoTenant.id, siteId: paoSite.id, title: "Inicio", slug: "inicio", status: "DRAFT" } });
      const blocks = landingOrder.map((type, index) => (type === "hero" ? { ...paoHeroBlock, position: index } : { ...seededBlocks[type], position: index }));
      const revision = await tx.pageRevision.create({
        data: { pageId: page.id, tenantId: paoTenant.id, siteId: paoSite.id, version: 1, schemaVersion: 1, title: "Inicio", blocks: blocks as unknown as Prisma.InputJsonValue, createdById: superAdmin.id },
      });
      await tx.page.update({
        where: { id: page.id },
        data: { status: "PUBLISHED", draftRevisionId: revision.id, publishedRevisionId: revision.id, publishedAt: new Date(), seo: { title: "Pao Barzallo", description: "Viajes, negocios y una vida llena de posibilidades.", ogImageMediaId: heroAsset.id, canonicalUrl: "https://www.paobarzallo.com", indexable: true } },
      });
    });
  } else {
    const baseBlocks = Array.isArray(existingPage.publishedRevision?.blocks)
      ? (existingPage.publishedRevision.blocks as unknown as Array<{ id: string; type: string; position: number; props: Record<string, unknown> }>)
      : Array.isArray(existingPage.draftRevision?.blocks)
        ? (existingPage.draftRevision.blocks as unknown as Array<{ id: string; type: string; position: number; props: Record<string, unknown> }>)
        : [];
    if (!landingOrder.every((type) => baseBlocks.some((b) => b.type === type))) {
      const merged = landingOrder.map((type, index) => {
        const existing = baseBlocks.find((b) => b.type === type);
        if (existing) return { ...existing, position: index };
        return type === "hero" ? { ...paoHeroBlock, position: index } : { ...seededBlocks[type], position: index };
      });
      const nextVersion = (existingPage.revisions[0]?.version ?? 0) + 1;
      await prisma.$transaction(async (tx) => {
        const revision = await tx.pageRevision.create({
          data: { pageId: existingPage.id, tenantId: paoTenant.id, siteId: paoSite.id, version: nextVersion, schemaVersion: 1, title: "Inicio", blocks: merged as unknown as Prisma.InputJsonValue, createdById: superAdmin.id },
        });
        await tx.page.update({
          where: { id: existingPage.id },
          data: { status: "PUBLISHED", draftRevisionId: revision.id, publishedRevisionId: revision.id, publishedAt: new Date(), archivedAt: null },
        });
      });
    }
  }

  const existingSlugs = new Set((await prisma.page.findMany({ where: { siteId: paoSite.id }, select: { slug: true } })).map((p) => p.slug));
  const ensureSeededPage = async (slug: string, title: string, block: Record<string, unknown>, seo: { title: string; description: string; canonicalUrl: string }) => {
    if (existingSlugs.has(slug)) return;
    await prisma.$transaction(async (tx) => {
      const page = await tx.page.create({ data: { tenantId: paoTenant.id, siteId: paoSite.id, title, slug, status: "DRAFT" } });
      const revision = await tx.pageRevision.create({
        data: { pageId: page.id, tenantId: paoTenant.id, siteId: paoSite.id, version: 1, schemaVersion: 1, title, blocks: [{ ...block, position: 0 }] as unknown as Prisma.InputJsonValue, createdById: superAdmin.id },
      });
      await tx.page.update({
        where: { id: page.id },
        data: { status: "PUBLISHED", draftRevisionId: revision.id, publishedRevisionId: revision.id, publishedAt: new Date(), archivedAt: null, seo: { ...seo, ogImageMediaId: null, indexable: true } },
      });
    });
  };
  const privacyMd = await readFile(path.join(seedDir, "seed-assets", "pao", "privacy.md"), "utf8");
  const termsMd = await readFile(path.join(seedDir, "seed-assets", "pao", "terms.md"), "utf8");
  await ensureSeededPage("politica-de-privacidad", "Política de Protección de Datos Personales", { id: "legal-privacidad", type: "legalDocument", schemaVersion: 1, visible: true, props: { eyebrow: "Documento legal", markdown: privacyMd } }, { title: "Política de Protección de Datos Personales", description: "Política de protección de datos personales de Pao Barzallo.", canonicalUrl: "https://www.paobarzallo.com/politica-de-privacidad" });
  await ensureSeededPage("terminos-y-condiciones", "Términos y Condiciones de Uso y Contratación", { id: "legal-terminos", type: "legalDocument", schemaVersion: 1, visible: true, props: { eyebrow: "Documento legal", markdown: termsMd } }, { title: "Términos y Condiciones de Uso y Contratación", description: "Términos y condiciones de uso y contratación de Pao Barzallo.", canonicalUrl: "https://www.paobarzallo.com/terminos-y-condiciones" });
  await ensureSeededPage("sobre-mi", "Sobre mí", { id: "intro-sobre-mi", type: "pageIntro", schemaVersion: 1, visible: true, props: { eyebrow: "Mi historia", title: "Una vida llena de posibilidades.", description: "Soy Paola Barzallo: ingeniera, magíster en marketing y negocios, emprendedora y fundadora de Luxviajes. Este es un espacio para compartir lo que aprendo mientras viajo, construyo y vivo.", primaryCta: { label: "Explora mis asesorías", target: { type: "page", slug: "asesorias" } }, secondaryCta: { label: "Descubre la tienda", target: { type: "page", slug: "shop" } }, imageMediaId: aboutNewYork.id, imageAlt: "Paola Barzallo frente a The Vessel en Nueva York", note: "Texto de demostración. La biografía extensa será incorporada y aprobada antes de la publicación." } }, { title: "Sobre mí", description: "Conoce a Paola Barzallo, viajera, emprendedora y fundadora de Luxviajes.", canonicalUrl: "https://www.paobarzallo.com/sobre-mi" });
  await ensureSeededPage("shop", "Shop", { id: "intro-shop", type: "pageIntro", schemaVersion: 1, visible: true, props: { eyebrow: "The Pao Shop", title: "Para tu próxima aventura.", description: "Guías, recursos y esenciales elegidos para acompañarte a descubrir el mundo a tu manera. Los productos físicos llegarán en una próxima etapa.", primaryCta: { label: "¿Necesitas una asesoría?", target: { type: "page", slug: "asesorias" } }, secondaryCta: { label: "", target: { type: "none" } }, imageMediaId: featuredNy.id, imageAlt: "Guía destacada New York Travel Guide", note: "Cada producto nace de una mirada editorial y personal. No encontrarás un catálogo infinito, sino una selección cuidada." } }, { title: "Shop", description: "Guías de viaje y recursos seleccionados por Pao Barzallo.", canonicalUrl: "https://www.paobarzallo.com/shop" });
  await ensureSeededPage("asesorias", "Asesorías", { id: "intro-asesorias", type: "pageIntro", schemaVersion: 1, visible: true, props: { eyebrow: "Asesorías personalizadas", title: "Construyamos nuevas posibilidades.", description: "Conversaciones cercanas para ordenar ideas, tomar decisiones y avanzar con más claridad. Un espacio para tu negocio, tu marca personal o tu próximo viaje.", primaryCta: { label: "Ver asesorías", target: { type: "section", sectionKey: "asesorias-disponibles" } }, secondaryCta: { label: "", target: { type: "none" } }, imageMediaId: advisoryLaptop.id, imageAlt: "Paola Barzallo trabajando con su laptop", note: "Sesiones virtuales y presenciales · Cupos demostrativos" } }, { title: "Asesorías", description: "Asesorías personalizadas de negocio, marca personal y visas con Pao Barzallo.", canonicalUrl: "https://www.paobarzallo.com/asesorias" });

  const globalSeeds = [
    { key: "HEADER", data: { brandText: "Pao Barzallo.", logoMediaId: null, showAccount: true, showCart: true, showMenuButton: true } },
    { key: "FOOTER", data: { brandTagline: "Viajes, negocios y una vida llena de posibilidades.", contactEmail: "info@paobarzallo.com", instagramUrl: "https://www.instagram.com/paobazallomerino/", tiktokUrl: "https://www.tiktok.com/@paobarzallomerino", exploreTitle: "Explorar", connectTitle: "Conectar", signatureText: "Pao Barzallo.", copyrightText: "© 2026 Pao Barzallo. Todos los derechos reservados", legalLinks: [{ label: "Políticas de privacidad", href: "/politica-de-privacidad" }, { label: "Términos y condiciones", href: "/terminos-y-condiciones" }], developerName: "UNYX SOLUTIONS", developerUrl: "https://www.unyxsolutions.com/", showDeveloperCredit: true } },
    { key: "SEO", data: { title: "Pao Barzallo", description: "Viajes, negocios y una vida llena de posibilidades.", ogImageMediaId: heroAsset.id, canonicalUrl: "https://www.paobarzallo.com", indexable: true } },
  ];
  for (const item of globalSeeds) {
    const existing = await prisma.globalContent.findUnique({ where: { siteId_key: { siteId: paoSite.id, key: item.key } } });
    if (existing) continue;
    await prisma.$transaction(async (tx) => {
      const content = await tx.globalContent.create({ data: { tenantId: paoTenant.id, siteId: paoSite.id, key: item.key } });
      const revision = await tx.globalContentRevision.create({
        data: { globalContentId: content.id, tenantId: paoTenant.id, siteId: paoSite.id, version: 1, data: item.data as unknown as Prisma.InputJsonValue, createdById: superAdmin.id },
      });
      await tx.globalContent.update({ where: { id: content.id }, data: { draftRevisionId: revision.id, publishedRevisionId: revision.id } });
    });
  }


  // Catálogo comercial Pao Barzallo (idempotente: no sobrescribe productos/categorías existentes)
  const scope = { tenantId: paoTenant.id, siteId: paoSite.id, site: paoSite };
  const catDefs = [
    { name: "Travel Guides", slug: "guias", description: "Guías de viaje digitales.", order: 0, visible: true },
    { name: "Asesorías personalizadas", slug: "asesorias-personalizadas", description: "Servicios de negocio y marca personal.", order: 1, visible: true },
    { name: "Asesorías de visas", slug: "asesorias-de-visas", description: "Orientación para procesos de visa.", order: 2, visible: true },
    { name: "Infoproductos", slug: "infoproductos", description: "Recursos digitales.", order: 3, visible: true },
    { name: "Travel Essentials", slug: "travel-essentials", description: "Próximamente.", order: 4, visible: true },
    { name: "Everyday Lifestyle", slug: "everyday-lifestyle", description: "Próximamente.", order: 5, visible: true },
  ];
  const categoryIds: Record<string, string> = {};
  for (const def of catDefs) {
    let cat = await prisma.productCategory.findUnique({ where: { siteId_slug: { siteId: paoSite.id, slug: def.slug } } });
    if (!cat) {
      const created = await createCategory(scope, { ...def, imageMediaId: null, parentId: null, seo: undefined } as never);
      cat = await publishCategory(scope, created.id);
    }
    categoryIds[def.slug] = cat.id;
  }
  const imgEuro = await ensurePaoAsset(paoTenant.id, paoSite.id, "featured-eurotrip-guide.jpg", "seed-pao-featured-eurotrip-guide.jpg", "featured-eurotrip-guide.jpg", "image/jpeg", "Portada digital de Eurotrip Travel Guide");
  const imgPanama = await ensurePaoAsset(paoTenant.id, paoSite.id, "featured-panama-guide.jpg", "seed-pao-featured-panama-guide.jpg", "featured-panama-guide.jpg", "image/jpeg", "Portada digital de Panamá Travel Guide");
  const imgVisaUs = await ensurePaoAsset(paoTenant.id, paoSite.id, "visa-estados-unidos.jpg", "seed-pao-visa-estados-unidos.jpg", "visa-estados-unidos.jpg", "image/jpeg", "Asesoría de visa Estados Unidos");
  const imgVisaCa = await ensurePaoAsset(paoTenant.id, paoSite.id, "visa-canada.jpg", "seed-pao-visa-canada.jpg", "visa-canada.jpg", "image/jpeg", "Asesoría de visa Canadá");
  const imgVisaMx = await ensurePaoAsset(paoTenant.id, paoSite.id, "visa-mexico.jpg", "seed-pao-visa-mexico.jpg", "visa-mexico.jpg", "image/jpeg", "Asesoría de visa México");
  const imgEssentials = await ensurePaoAsset(paoTenant.id, paoSite.id, "shop-travel-essentials.jpg", "seed-pao-shop-travel-essentials.jpg", "shop-travel-essentials.jpg", "image/jpeg", "Travel Essentials próximamente");
  const imgLifestyle = await ensurePaoAsset(paoTenant.id, paoSite.id, "shop-everyday-lifestyle.jpg", "seed-pao-shop-everyday-lifestyle.jpg", "shop-everyday-lifestyle.jpg", "image/jpeg", "Everyday Lifestyle próximamente");

  const productDefs = [
    { name: "New York Travel Guide", slug: "new-york-travel-guide", sku: "PAO-NY-GUIDE", type: "DIGITAL", category: "guias", priceCents: 2400, description: "Rincones especiales, recomendaciones y experiencias para organizar tu viaje y disfrutar la ciudad a tu propio ritmo.", primaryImageId: featuredNy.id, featured: true, sortOrder: 1, attributes: { format: "PDF digital", theme: "ivory", imagePosition: "55% 55%", guideId: "new-york", statusLabel: "Disponible" } },
    { name: "Eurotrip Travel Guide", slug: "eurotrip-travel-guide", sku: "PAO-EU-GUIDE", type: "DIGITAL", category: "guias", priceCents: 2400, description: "Descubre ciudades icónicas, rincones inolvidables y experiencias únicas para recorrer Europa a tu propio ritmo.", primaryImageId: imgEuro.id, featured: true, sortOrder: 2, attributes: { format: "PDF digital", theme: "wine", imagePosition: "50% 50%", guideId: "eurotrip", statusLabel: "Disponible" } },
    { name: "Panamá Travel Guide", slug: "panama-travel-guide", sku: "PAO-PA-GUIDE", type: "DIGITAL", category: "guias", priceCents: 2400, description: "Entre historia, naturaleza y el encanto del trópico.", primaryImageId: imgPanama.id, featured: true, sortOrder: 3, attributes: { format: "PDF digital", theme: "butter", imagePosition: "50% 55%", guideId: "panama", statusLabel: "Disponible" } },
    { name: "Impulsa tu negocio", slug: "impulsa-tu-negocio", sku: "PAO-SRV-IMPULSA", type: "BOOKABLE_SERVICE", category: "asesorias-personalizadas", priceCents: 8500, description: "Ordena ideas y traza una estrategia real.", primaryImageId: advisoryLaptop.id, featured: true, sortOrder: 10, attributes: { durationMinutes: 60, duration: "60 min", modalities: ["Virtual"], cardDescription: "Ordena ideas y traza una estrategia real.", serviceKey: "impulsa-tu-negocio" } },
    { name: "Estrategia de marca personal", slug: "estrategia-de-marca-personal", sku: "PAO-SRV-MARCA", type: "BOOKABLE_SERVICE", category: "asesorias-personalizadas", priceCents: 6500, description: "Potencia tu historia y tu presencia.", primaryImageId: aboutNewYork.id, featured: true, sortOrder: 11, attributes: { durationMinutes: 45, duration: "45 min", modalities: ["Virtual"], cardDescription: "Potencia tu historia y tu presencia.", serviceKey: "estrategia-de-marca-personal" } },
    { name: "Asesoría de visa Estados Unidos", slug: "visa-estados-unidos", sku: "PAO-VISA-US", type: "BOOKABLE_SERVICE", category: "asesorias-de-visas", priceCents: null, description: "Prepárate para tu proceso de solicitud.", primaryImageId: imgVisaUs.id, featured: false, sortOrder: 20, attributes: { destination: "Estados Unidos", modalities: ["Virtual"], pricePending: true, serviceKey: "visa-estados-unidos" } },
    { name: "Asesoría de visa Schengen", slug: "visa-schengen", sku: "PAO-VISA-SCHENGEN", type: "BOOKABLE_SERVICE", category: "asesorias-de-visas", priceCents: null, description: "Organiza tu solicitud para viajar a Europa.", primaryImageId: guideEuro.id, featured: false, sortOrder: 21, attributes: { destination: "Schengen", modalities: ["Virtual"], pricePending: true, serviceKey: "visa-schengen" } },
    { name: "Asesoría de visa Canadá", slug: "visa-canada", sku: "PAO-VISA-CA", type: "BOOKABLE_SERVICE", category: "asesorias-de-visas", priceCents: null, description: "Orientación para preparar tu solicitud.", primaryImageId: imgVisaCa.id, featured: false, sortOrder: 22, attributes: { destination: "Canadá", modalities: ["Virtual"], pricePending: true, serviceKey: "visa-canada" } },
    { name: "Asesoría de visa México", slug: "visa-mexico", sku: "PAO-VISA-MX", type: "BOOKABLE_SERVICE", category: "asesorias-de-visas", priceCents: null, description: "Conoce los pasos para tu proceso de visa.", primaryImageId: imgVisaMx.id, featured: false, sortOrder: 23, attributes: { destination: "México", modalities: ["Virtual"], pricePending: true, serviceKey: "visa-mexico" } },
    { name: "Travel Essentials", slug: "travel-essentials", sku: "PAO-PROD-ESSENTIALS", type: "PHYSICAL", category: "travel-essentials", priceCents: null, description: "Productos esenciales para viajar. Próximamente.", primaryImageId: imgEssentials.id, featured: false, sortOrder: 30, availability: "COMING_SOON", attributes: { badge: "Próximamente" } },
    { name: "Everyday Lifestyle", slug: "everyday-lifestyle", sku: "PAO-PROD-LIFESTYLE", type: "PHYSICAL", category: "everyday-lifestyle", priceCents: null, description: "Una selección para tu día a día. Próximamente.", primaryImageId: imgLifestyle.id, featured: false, sortOrder: 31, availability: "COMING_SOON", attributes: { badge: "Próximamente" } },
  ] as const;
  const productIds: Record<string, string> = {};
  for (const def of productDefs) {
    let product = await prisma.product.findUnique({ where: { siteId_slug: { siteId: paoSite.id, slug: def.slug } } });
    if (!product) {
      const input = {
        name: def.name, slug: def.slug, sku: def.sku, type: def.type,
        shortDescription: def.description, description: def.description,
        primaryImageId: def.primaryImageId, priceCents: def.priceCents ?? null,
        compareAtPriceCents: null, currency: "USD", taxConfig: { taxable: true, taxClass: "standard" },
        availability: (def as { availability?: string }).availability ?? "AVAILABLE", visible: true,
        featured: def.featured, sortOrder: def.sortOrder, attributes: def.attributes,
        categoryIds: [categoryIds[def.category]], images: [{ mediaAssetId: def.primaryImageId, altText: def.name }],
        variants: [], relatedProductIds: [], seo: { title: def.name, description: def.description, ogImageMediaId: def.primaryImageId, canonicalUrl: `https://www.paobarzallo.com/shop/${def.slug}`, indexable: true },
      };
      const created = await createProduct(scope, input as never);
      product = await prisma.product.findUniqueOrThrow({ where: { id: created.id } });
      await publishProduct(scope, product.id);
    }
    productIds[def.slug] = product.id;
  }
  const relationDefs: Array<[string, string]> = [
    ["new-york-travel-guide", "visa-estados-unidos"],
    ["eurotrip-travel-guide", "visa-schengen"],
    ["panama-travel-guide", "visa-estados-unidos"],
    ["panama-travel-guide", "visa-schengen"],
  ];
  for (const [from, to] of relationDefs) {
    await prisma.productRelation.upsert({ where: { productId_relatedProductId: { productId: productIds[from]!, relatedProductId: productIds[to]! } }, update: {}, create: { tenantId: paoTenant.id, siteId: paoSite.id, productId: productIds[from]!, relatedProductId: productIds[to]!, position: 0 } });
  }
  for (const slug of Object.keys(productIds)) await publishProduct(scope, productIds[slug]!);

  // =========================================================
  // FASE 8: configuración inicial de Reservas para Pao Barzallo
  // Horarios y políticas marcados explícitamente como datos de desarrollo.
  // No se sobrescriben configuraciones existentes.
  // =========================================================
  // En producción no se crean horarios/políticas ficticias ni productos devTest.
  if (process.env.APP_ENV !== "production") {
  const testScheduleName = "Horario de prueba (desarrollo)";
  let bookingSchedule = await prisma.availabilitySchedule.findFirst({ where: { tenantId: paoTenant.id, siteId: paoSite.id, name: testScheduleName } });
  if (!bookingSchedule) {
    bookingSchedule = await prisma.availabilitySchedule.create({
      data: {
        tenantId: paoTenant.id,
        siteId: paoSite.id,
        name: testScheduleName,
        description: "Horario ficticio de desarrollo (L-V 09:00-12:00 y 14:00-17:00). No representa disponibilidad real de Paola Barzallo.",
        timezone: "America/Guayaquil",
        active: true,
        isTestData: true,
        rules: {
          create: [1, 2, 3, 4, 5].flatMap((dayOfWeek) => [
            { dayOfWeek, startMinute: 9 * 60, endMinute: 12 * 60, label: "Mañana (prueba)" },
            { dayOfWeek, startMinute: 14 * 60, endMinute: 17 * 60, label: "Tarde (prueba)" },
          ]),
        },
      },
    });
  }
  let paoResource = await prisma.bookingResource.findFirst({ where: { tenantId: paoTenant.id, siteId: paoSite.id, name: "Paola Barzallo", type: "PERSON" } });
  if (!paoResource) {
    paoResource = await prisma.bookingResource.create({
      data: {
        tenantId: paoTenant.id,
        siteId: paoSite.id,
        name: "Paola Barzallo",
        type: "PERSON",
        description: "Recurso inicial compartido para los servicios de Pao Barzallo. Disponibilidad de prueba en desarrollo.",
        timezone: "America/Guayaquil",
        capacity: 1,
        active: true,
        isTestData: false,
        availabilityScheduleId: bookingSchedule.id,
      },
    });
  }
  let testResource = await prisma.bookingResource.findFirst({ where: { tenantId: paoTenant.id, siteId: paoSite.id, name: "Profesional de prueba (desarrollo)", type: "PERSON" } });
  if (!testResource) {
    testResource = await prisma.bookingResource.create({
      data: {
        tenantId: paoTenant.id,
        siteId: paoSite.id,
        name: "Profesional de prueba (desarrollo)",
        type: "PERSON",
        description: "Profesional ficticio para validación funcional de reservas.",
        timezone: "America/Guayaquil",
        capacity: 1,
        active: true,
        isTestData: true,
        availabilityScheduleId: bookingSchedule.id,
      },
    });
  }
  const testPolicy = {
    allowCustomerCancellation: true,
    allowCustomerReschedule: true,
    minNoticeMinutes: 0,
    maxReschedules: 2,
    requiresRefundReview: true,
    isTestPolicy: true,
    text: "Política ficticia de desarrollo/pruebas. No es una política comercial real de Pao Barzallo.",
  };
  const ensureBookingService = async (args: {
    productId: string;
    durationMinutes: number;
    resourceId: string;
    isTestData: boolean;
    cancellationPolicy: unknown;
    reschedulePolicy: unknown;
    questions: Array<{ label: string; type: string; required: boolean; helpText?: string; options?: string[]; maxLength?: number }>;
  }) => {
    const existing = await prisma.bookingService.findUnique({ where: { productId: args.productId } });
    if (existing) {
      await prisma.bookingResourceAssignment.upsert({
        where: { serviceId_resourceId: { serviceId: existing.id, resourceId: args.resourceId } },
        update: {},
        create: { tenantId: paoTenant.id, siteId: paoSite.id, serviceId: existing.id, resourceId: args.resourceId, priority: 0 },
      });
      return existing;
    }
    const created = await prisma.bookingService.create({
      data: {
        tenantId: paoTenant.id,
        siteId: paoSite.id,
        productId: args.productId,
        durationMinutes: args.durationMinutes,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        modality: "VIRTUAL",
        capacity: 1,
        availabilityScheduleId: bookingSchedule!.id,
        minNoticeMinutes: 0,
        maxHorizonDays: 60,
        slotIntervalMinutes: 30,
        cancellationPolicy: args.cancellationPolicy as Prisma.InputJsonValue,
        reschedulePolicy: args.reschedulePolicy as Prisma.InputJsonValue,
        confirmationRequirements: { requiresPayment: true, autoConfirmOnPayment: true, requiresManualApproval: false },
        reminderOffsetsMinutes: [1440, 60],
        followUpDelayMinutes: 1440,
        meetingProvider: "MANUAL",
        active: true,
        isTestData: args.isTestData,
        internalNotes: "Configuración de desarrollo Fase 8. Horarios/recordatorios de prueba.",
        resourceAssignments: { create: { tenantId: paoTenant.id, siteId: paoSite.id, resourceId: args.resourceId, priority: 0 } },
        questions: {
          create: args.questions.map((q, index) => ({
            tenantId: paoTenant.id,
            siteId: paoSite.id,
            label: q.label,
            helpText: q.helpText ?? null,
            type: q.type as never,
            required: q.required,
            options: q.options ? (q.options as Prisma.InputJsonValue) : Prisma.JsonNull,
            maxLength: q.maxLength ?? null,
            position: index,
            active: true,
          })),
        },
      },
    });
    return created;
  };
  const paoServiceConfigs = [
    { slug: "impulsa-tu-negocio", durationMinutes: 60, questions: [{ label: "¿Cuál es el objetivo principal de tu sesión?", type: "LONG_TEXT", required: true, maxLength: 1500 }] },
    { slug: "estrategia-de-marca-personal", durationMinutes: 45, questions: [{ label: "¿Qué aspecto de tu marca personal deseas trabajar?", type: "LONG_TEXT", required: true, maxLength: 1500 }] },
    { slug: "visa-estados-unidos", durationMinutes: 0, questions: [{ label: "¿Qué aspecto de tu proceso de visa te gustaría orientar?", type: "SHORT_TEXT", required: false, maxLength: 300 }] },
    { slug: "visa-schengen", durationMinutes: 0, questions: [{ label: "¿Qué aspecto de tu proceso de visa te gustaría orientar?", type: "SHORT_TEXT", required: false, maxLength: 300 }] },
    { slug: "visa-canada", durationMinutes: 0, questions: [{ label: "¿Qué aspecto de tu proceso de visa te gustaría orientar?", type: "SHORT_TEXT", required: false, maxLength: 300 }] },
    { slug: "visa-mexico", durationMinutes: 0, questions: [{ label: "¿Qué aspecto de tu proceso de visa te gustaría orientar?", type: "SHORT_TEXT", required: false, maxLength: 300 }] },
  ] as const;
  for (const cfg of paoServiceConfigs) {
    const productId = productIds[cfg.slug];
    if (!productId) continue;
    const isVisa = cfg.slug.startsWith("visa-");
    await ensureBookingService({
      productId,
      durationMinutes: cfg.durationMinutes,
      resourceId: paoResource.id,
      isTestData: true,
      cancellationPolicy: isVisa ? null : testPolicy,
      reschedulePolicy: isVisa ? null : testPolicy,
      questions: [...cfg.questions],
    });
  }

  // Servicio/producto ficticio para validación funcional de la Fase 8 (no se muestra en la landing de Pao).
  const devTestSlug = "asesoria-prueba-desarrollo";
  let devTestProduct = await prisma.product.findUnique({ where: { siteId_slug: { siteId: paoSite.id, slug: devTestSlug } } });
  if (!devTestProduct) {
    const created = await createProduct(scope, {
      name: "Asesoría de prueba (desarrollo)",
      slug: devTestSlug,
      sku: "DEV-SRV-TEST",
      type: "BOOKABLE_SERVICE",
      shortDescription: "Servicio ficticio para validar reservas, bloqueos, pagos Sandbox y notificaciones locales.",
      description: "Servicio ficticio de desarrollo. No representa un servicio comercial real de Pao Barzallo.",
      primaryImageId: advisoryLaptop.id,
      priceCents: 5000,
      compareAtPriceCents: null,
      currency: "USD",
      taxConfig: { taxable: true, taxClass: "development-test", taxRateBps: 0, pricesIncludeTax: true },
      availability: "AVAILABLE",
      visible: true,
      featured: false,
      sortOrder: 99,
      attributes: { devTest: true, durationMinutes: 30, duration: "30 min", modalities: ["Virtual"], serviceKey: devTestSlug, cardDescription: "Servicio de prueba (desarrollo)." },
      categoryIds: [categoryIds["asesorias-personalizadas"]!],
      images: [{ mediaAssetId: advisoryLaptop.id, altText: "Asesoría de prueba (desarrollo)" }],
      variants: [],
      relatedProductIds: [],
      seo: { title: "Asesoría de prueba (desarrollo)", description: "Servicio ficticio de desarrollo.", ogImageMediaId: advisoryLaptop.id, canonicalUrl: `https://www.paobarzallo.com/asesorias/${devTestSlug}`, indexable: false },
    } as never);
    devTestProduct = await prisma.product.findUniqueOrThrow({ where: { id: created.id } });
    await publishProduct(scope, devTestProduct.id);
  }
  const devTestService = await ensureBookingService({
    productId: devTestProduct.id,
    durationMinutes: 30,
    resourceId: testResource.id,
    isTestData: true,
    cancellationPolicy: testPolicy,
    reschedulePolicy: testPolicy,
    questions: [
      { label: "Motivo de la sesión de prueba", type: "SHORT_TEXT", required: true, maxLength: 300 },
      { label: "¿Confirmas que esta es una reserva de prueba sin cobro real?", type: "CHECKBOX", required: true },
      { label: "Preferencia de contacto (opcional)", type: "SINGLE_SELECT", required: false, options: ["Correo electrónico", "Teléfono"] },
    ],
  });
  if (devTestService) {
    await prisma.bookingResourceAssignment.upsert({
      where: { serviceId_resourceId: { serviceId: devTestService.id, resourceId: testResource.id } },
      update: {},
      create: { tenantId: paoTenant.id, siteId: paoSite.id, serviceId: devTestService.id, resourceId: testResource.id, priority: 0 },
    });
  }
  }

  // Migración compatible: enriquece bloques existentes con productId estable sin tocar imágenes, orden ni ediciones
  const inicioForBind = await prisma.page.findUnique({
    where: { siteId_slug: { siteId: paoSite.id, slug: "inicio" } },
    include: { publishedRevision: true, draftRevision: true, revisions: { orderBy: { version: "desc" }, take: 1 } },
  });
  if (inicioForBind) {
    const baseRev = inicioForBind.publishedRevision ?? inicioForBind.draftRevision;
    const rawBlocks = Array.isArray(baseRev?.blocks) ? structuredClone(baseRev!.blocks as unknown as Array<Record<string, any>>) : [];
    const guideMap: Record<string, string> = { "new-york": "new-york-travel-guide", eurotrip: "eurotrip-travel-guide", panama: "panama-travel-guide" };
    let changedBind = false;
    for (const block of rawBlocks) {
      if (block?.type === "shop" && Array.isArray(block.props?.guides)) {
        for (const item of block.props.guides) {
          const slug = guideMap[item.guideId] ?? item.guideId;
          const pid = productIds[slug];
          if (pid && item.productId !== pid) { item.productId = pid; changedBind = true; }
        }
      }
      if (block?.type === "advisory" && Array.isArray(block.props?.services)) {
        for (const item of block.props.services) {
          if (item.slug === "visas") { if (item.productId !== null) { item.productId = null; changedBind = true; } continue; }
          const pid = productIds[item.slug];
          if (pid && item.productId !== pid) { item.productId = pid; changedBind = true; }
        }
      }
    }
    if (changedBind) {
      const nextVersion = (inicioForBind.revisions[0]?.version ?? 0) + 1;
      await prisma.$transaction(async (tx) => {
        const rev = await tx.pageRevision.create({
          data: { pageId: inicioForBind.id, tenantId: paoTenant.id, siteId: paoSite.id, version: nextVersion, schemaVersion: 1, title: inicioForBind.title, blocks: rawBlocks as unknown as Prisma.InputJsonValue, createdById: superAdmin.id },
        });
        await tx.page.update({ where: { id: inicioForBind.id }, data: { draftRevisionId: rev.id, publishedRevisionId: rev.id, publishedAt: new Date() } });
      });
    }
  }

  // Notificaciones: plantillas publicadas Pao, reglas y configuración SMTP Sandbox local (Mailpit)
  for (const def of DEFAULT_TEMPLATES) {
    const existingTpl = await prisma.notificationTemplate.findUnique({ where: { siteId_key: { siteId: paoSite.id, key: def.key } } });
    if (existingTpl) continue;
    const errors = validateTemplateVariables(def.data);
    if (errors.length) continue;
    await prisma.$transaction(async (tx) => {
      const tpl = await tx.notificationTemplate.create({ data: { tenantId: paoTenant.id, siteId: paoSite.id, key: def.key, name: def.name, event: def.key, status: "PUBLISHED", draftData: def.data as unknown as Prisma.InputJsonValue, publishedData: def.data as unknown as Prisma.InputJsonValue, draftVersion: 1, publishedVersion: 1, publishedAt: new Date() } });
      await tx.notificationTemplateRevision.create({ data: { templateId: tpl.id, tenantId: paoTenant.id, siteId: paoSite.id, version: 1, action: "PUBLISHED", data: def.data as unknown as Prisma.InputJsonValue } });
      await tx.notificationRule.upsert({ where: { siteId_event: { siteId: paoSite.id, event: def.key } }, update: {}, create: { tenantId: paoTenant.id, siteId: paoSite.id, event: def.key, templateId: tpl.id, enabled: true, mandatory: def.mandatory, config: def.key === "PAYMENT_CONFIRMED" ? { combineWithDigitalDelivery: true } : {} } });
    });
  }
  const existingMail = await prisma.mailTransportConfig.findUnique({ where: { siteId_environment: { siteId: paoSite.id, environment: "SANDBOX" } } });
  if (!existingMail) {
    await prisma.mailTransportConfig.create({ data: { tenantId: paoTenant.id, siteId: paoSite.id, environment: "SANDBOX", host: "mailpit", port: 1025, secure: false, fromName: "Pao Barzallo (Sandbox local)", fromEmail: "sandbox@pao-barzallo.invalid", replyToEmail: "info@paobarzallo.com", siteUrl: "http://localhost:5174", enabled: true } });
  }
  console.log("Seed de UNYX Commerce completado: usuarios demo, Pao Barzallo, tema, menús, landing completa, legales, páginas editoriales y globales.");
}

main()
  .catch((error) => {
    console.error("Error ejecutando el seed:", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

