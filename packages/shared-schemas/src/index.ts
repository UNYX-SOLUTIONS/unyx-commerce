import { z } from "zod";

export const userRoleEnum = z.enum(["SUPER_ADMIN", "CLIENT_ADMIN"]);

export const tenantStatusEnum = z.enum(["ACTIVE", "PENDING", "SUSPENDED"]);

export const siteStatusEnum = z.enum(["ACTIVE", "PENDING", "SUSPENDED"]);

export const siteEnvironmentEnum = z.enum(["DEVELOPMENT", "STAGING", "PRODUCTION"]);

export const moduleProfileEnum = z.enum([
  "INFORMATIONAL",
  "DIGITAL_STORE",
  "PHYSICAL_STORE",
  "SERVICES",
  "BOOKINGS",
  "MIXED",
  "CUSTOM",
]);

export const platformModuleKeyEnum = z.enum([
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
]);

export const loginSchema = z.object({
  email: z.email("Ingresa un correo electrónico válido").toLowerCase(),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(6, "La contraseña actual debe tener al menos 6 caracteres"),
  newPassword: z.string().min(8, "La nueva contraseña debe tener al menos 8 caracteres"),
});

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "El slug debe tener al menos 2 caracteres")
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "El slug solo admite minúsculas, números y guiones");

const normalizedDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(180)
  .refine(
    (value) => value === "" || /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(value),
    "El dominio solo admite letras minúsculas, números, puntos y guiones (sin protocolo ni ruta)"
  );

const allowedOriginSchema = z
  .string()
  .trim()
  .url("Ingresa un origen http(s) válido")
  .transform((value) => value.replace(/\/+$/, ""))
  .refine((value) => {
    try {
      const url = new URL(value);
      return (url.protocol === "http:" || url.protocol === "https:") && url.origin === value;
    } catch {
      return false;
    }
  }, "El origen debe ser exactamente scheme://host[:port] sin ruta");

const timeZoneSchema = z
  .string()
  .trim()
  .min(3)
  .max(80)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("es-EC", { timeZone: value }).format(new Date());
      return true;
    } catch {
      return false;
    }
  }, "Zona horaria IANA inválida");

const currencySchema = z.string().trim().toUpperCase().length(3).regex(/^[A-Z]{3}$/, "Usa un código de moneda ISO de 3 letras");

export const siteCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  domain: normalizedDomainSchema.optional().or(z.literal("")),
  allowedOrigins: z.array(allowedOriginSchema).max(30).default([]),
  locale: z.string().trim().min(2).max(20).default("es-EC"),
  currency: currencySchema.default("USD"),
  timezone: timeZoneSchema.default("America/Guayaquil"),
  environment: siteEnvironmentEnum.default("STAGING"),
  status: siteStatusEnum.default("PENDING"),
  moduleProfile: moduleProfileEnum.optional(),
  modules: z.record(platformModuleKeyEnum, z.boolean()).optional(),
}).strict();

export const siteUpdateSchema = siteCreateSchema.partial().strict();

export const siteModulesUpdateSchema = z.object({
  profile: moduleProfileEnum.optional(),
  modules: z.record(platformModuleKeyEnum, z.boolean()),
}).strict();

export const tenantSiteInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema.optional(),
  domain: normalizedDomainSchema.optional().or(z.literal("")),
  allowedOrigins: z.array(allowedOriginSchema).max(30).optional(),
  locale: z.string().trim().min(2).max(20).optional(),
  currency: currencySchema.optional(),
  timezone: timeZoneSchema.optional(),
  environment: siteEnvironmentEnum.optional(),
  status: siteStatusEnum.default("PENDING"),
  moduleProfile: moduleProfileEnum.optional(),
  modules: z.record(platformModuleKeyEnum, z.boolean()).optional(),
});

export const tenantCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  legalName: z.string().trim().max(180).optional().or(z.literal("")),
  taxId: z.string().trim().max(40).optional().or(z.literal("")),
  slug: slugSchema,
  contactEmail: z.email().optional().or(z.literal("")),
  contactPhone: z.string().trim().max(40).optional().or(z.literal("")),
  country: z.string().trim().toUpperCase().length(2).default("EC"),
  currency: currencySchema.default("USD"),
  timezone: timeZoneSchema.default("America/Guayaquil"),
  status: tenantStatusEnum.default("PENDING"),
  site: tenantSiteInputSchema.optional(),
});

export const tenantUpdateSchema = tenantCreateSchema.partial();

export const tenantStatusUpdateSchema = z.object({
  status: z.enum(["ACTIVE", "PENDING", "SUSPENDED"]),
}).strict();

export const tenantQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: tenantStatusEnum.optional(),
});

export const adminInviteSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.email("Ingresa un correo electrónico válido").toLowerCase(),
  role: z.enum(["CLIENT_ADMIN"]).default("CLIENT_ADMIN"),
}).strict();

export const adminUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  active: z.boolean().optional(),
}).strict();

export const adminAccessAcceptSchema = z.object({
  token: z.string().trim().min(20).max(300),
  password: z.string().min(12, "La contraseña debe tener al menos 12 caracteres").max(200),
}).strict();

export const storefrontCredentialCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  allowedOrigins: z.array(allowedOriginSchema).max(30).default([]),
}).strict();

export const storefrontCredentialRotateSchema = z.object({
  allowedOrigins: z.array(allowedOriginSchema).max(30).optional(),
}).strict();

/* =========================================================
 * CMS - Contratos compartidos
 * ========================================================= */

export const pageStatusEnum = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]);

export const mediaKindEnum = z.enum(["IMAGE", "DOCUMENT"]);

export const menuLocationEnum = z.enum(["HEADER", "FOOTER"]);

export const menuLinkTypeEnum = z.enum(["INTERNAL", "EXTERNAL"]);

export const cmsSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "El slug es obligatorio")
  .max(80, "El slug es demasiado largo")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "El slug solo admite minúsculas, números y guiones");

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color hexadecimal inválido (formato #RRGGBB)");

export const cmsSiteQuerySchema = z.object({
  siteId: z.string().trim().min(1, "Debe indicar el sitio web"),
  tenantId: z.string().trim().min(1).optional(),
});

export const pageQuerySchema = cmsSiteQuerySchema.extend({
  search: z.string().trim().optional(),
  status: pageStatusEnum.optional(),
});

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

export const heroCtaTargetSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }).strict(),
  z
    .object({
      type: z.literal("section"),
      sectionKey: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Clave de sección inválida"),
    })
    .strict(),
  z
    .object({
      type: z.literal("page"),
      slug: cmsSlugSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("external"),
      url: z
        .string()
        .trim()
        .min(8)
        .max(500)
        .refine(isHttpsUrl, "Solo se permiten URLs externas HTTPS"),
    })
    .strict(),
]);

export const heroPropsSchema = z
  .object({
    headline: z.string().trim().min(1, "El título es obligatorio").max(160),
    description: z.string().trim().max(1000),
    desktopImageId: z.string().trim().min(1).max(64).nullable(),
    mobileImageId: z.string().trim().min(1).max(64).nullable(),
    focalPoint: z
      .object({
        x: z.coerce.number().min(0).max(1),
        y: z.coerce.number().min(0).max(1),
      })
      .strict(),
    imageFit: z.enum(["cover", "contain"]),
    decorativeStar: z.boolean().default(true),
    cta: z
      .object({
        label: z.string().trim().max(80),
        target: heroCtaTargetSchema,
      })
      .strict(),
    backgroundColor: hexColorSchema,
    gradient: z
      .object({
        enabled: z.boolean(),
        from: hexColorSchema,
        to: hexColorSchema,
        angle: z.coerce.number().int().min(0).max(360),
      })
      .strict(),
  })
  .strict();

export const heroBlockSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-zA-Z0-9_-]+$/, "Identificador de sección inválido"),
    type: z.literal("hero"),
    schemaVersion: z.literal(1),
    position: z.coerce.number().int().min(0).max(100),
    visible: z.boolean(),
    props: heroPropsSchema,
  })
  .strict();

const mediaIdSchema = z.string().trim().min(1).max(64).nullable();
const focalPointSchema = z
  .object({ x: z.coerce.number().min(0).max(1), y: z.coerce.number().min(0).max(1) })
  .strict();
const gradientSchema = z
  .object({
    enabled: z.boolean(),
    from: hexColorSchema,
    to: hexColorSchema,
    angle: z.coerce.number().int().min(0).max(360),
  })
  .strict();
const ctaSchema = z.object({ label: z.string().trim().max(80), target: heroCtaTargetSchema }).strict();
const blockBase = {
  id: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/, "Identificador de sección inválido"),
  schemaVersion: z.literal(1),
  position: z.coerce.number().int().min(0).max(100),
  visible: z.boolean(),
};

export const wordsBarPropsSchema = z
  .object({
    words: z.array(z.string().trim().min(1).max(40)).min(1).max(12),
    separator: z.string().trim().min(1).max(8),
    textColor: hexColorSchema,
    backgroundColor: hexColorSchema,
    gradient: gradientSchema,
    animationEnabled: z.boolean(),
    animationDurationSec: z.coerce.number().int().min(5).max(60),
  })
  .strict();
export const wordsBarBlockSchema = z.object({ ...blockBase, type: z.literal("wordsBar"), props: wordsBarPropsSchema }).strict();

export const aboutPropsSchema = z
  .object({
    eyebrow: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(160),
    bio: z.string().trim().max(1600),
    primaryImageId: mediaIdSchema,
    secondaryImageId: mediaIdSchema,
    primaryFocalPoint: focalPointSchema,
    secondaryFocalPoint: focalPointSchema,
    imageFit: z.enum(["cover", "contain"]),
    cta: ctaSchema,
    showStamp: z.boolean(),
    stampText: z.string().trim().max(80),
  })
  .strict();
export const aboutBlockSchema = z.object({ ...blockBase, type: z.literal("about"), props: aboutPropsSchema }).strict();

export const advisoryStepSchema = z.object({ number: z.string().trim().min(1).max(4), title: z.string().trim().min(1).max(120) }).strict();
export const advisoryServiceSchema = z.object({ slug: cmsSlugSchema, productId: z.string().trim().min(1).max(64).nullable().optional(), imageMediaId: mediaIdSchema, focalPoint: focalPointSchema }).strict();
export const advisoryPropsSchema = z
  .object({
    eyebrow: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(180),
    description: z.string().trim().max(800),
    highlight: z.string().trim().max(300),
    showStar: z.boolean(),
    steps: z.array(advisoryStepSchema).min(1).max(8),
    services: z.array(advisoryServiceSchema).min(1).max(6),
  })
  .strict();
export const advisoryBlockSchema = z.object({ ...blockBase, type: z.literal("advisory"), props: advisoryPropsSchema }).strict();

export const shopGuideSchema = z.object({ guideId: cmsSlugSchema, productId: z.string().trim().min(1).max(64).nullable().optional(), imageMediaId: mediaIdSchema, focalPoint: focalPointSchema }).strict();
export const shopPropsSchema = z
  .object({
    eyebrow: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(160),
    subtitle: z.string().trim().max(120),
    description: z.string().trim().max(800),
    cta: ctaSchema,
    guides: z.array(shopGuideSchema).min(1).max(6),
  })
  .strict();
export const shopBlockSchema = z.object({ ...blockBase, type: z.literal("shop"), props: shopPropsSchema }).strict();

export const newsletterPropsSchema = z
  .object({
    eyebrow: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(800),
    emailPlaceholder: z.string().trim().min(1).max(80),
    buttonText: z.string().trim().min(1).max(80),
    showContactLinks: z.boolean(),
  })
  .strict();
export const newsletterBlockSchema = z.object({ ...blockBase, type: z.literal("newsletter"), props: newsletterPropsSchema }).strict();

export const legalDocumentPropsSchema = z
  .object({
    eyebrow: z.string().trim().min(1).max(80),
    markdown: z.string().min(1).max(120000),
  })
  .strict();
export const legalDocumentBlockSchema = z.object({ ...blockBase, type: z.literal("legalDocument"), props: legalDocumentPropsSchema }).strict();

export const pageIntroPropsSchema = z
  .object({
    eyebrow: z.string().trim().max(80),
    title: z.string().trim().min(1).max(180),
    description: z.string().trim().max(1200),
    primaryCta: ctaSchema,
    secondaryCta: ctaSchema,
    imageMediaId: mediaIdSchema,
    imageAlt: z.string().trim().max(200),
    note: z.string().trim().max(500),
  })
  .strict();
export const pageIntroBlockSchema = z.object({ ...blockBase, type: z.literal("pageIntro"), props: pageIntroPropsSchema }).strict();

export const cmsBlockSchema = z.discriminatedUnion("type", [
  heroBlockSchema,
  wordsBarBlockSchema,
  aboutBlockSchema,
  advisoryBlockSchema,
  shopBlockSchema,
  newsletterBlockSchema,
  legalDocumentBlockSchema,
  pageIntroBlockSchema,
]);

export const pageBlocksSchema = z
  .array(cmsBlockSchema)
  .max(40, "La página supera el máximo de secciones permitido")
  .superRefine((blocks, ctx) => {
    const seen = new Set<string>();
    blocks.forEach((block, index) => {
      if (seen.has(block.id)) {
        ctx.addIssue({
          code: "custom",
          message: "Los identificadores de sección deben ser únicos",
          path: [index, "id"],
        });
      }
      seen.add(block.id);
    });
  });

export const pageCreateSchema = z
  .object({
    title: z.string().trim().min(1, "El título es obligatorio").max(160),
    slug: cmsSlugSchema,
    template: z.enum(["hero", "blank"]).default("hero"),
  })
  .strict();

export const pageUpdateMetaSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    slug: cmsSlugSchema.optional(),
  })
  .strict();

export const pageDraftSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "El título de la página es obligatorio")
      .max(160, "El título de la página no puede superar 160 caracteres")
      .optional(),
    blocks: pageBlocksSchema,
    expectedDraftRevisionId: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export const pagePublishSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "El título de la página es obligatorio")
      .max(160, "El título de la página no puede superar 160 caracteres")
      .optional(),
    blocks: pageBlocksSchema.optional(),
    expectedDraftRevisionId: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export const mediaQuerySchema = cmsSiteQuerySchema.extend({
  search: z.string().trim().optional(),
  kind: mediaKindEnum.optional(),
});

export const mediaAltSchema = z
  .object({
    altText: z.string().trim().max(300, "El texto alternativo es demasiado largo"),
  })
  .strict();

export const allowedThemeFonts = [
  "Fraunces",
  "Manrope",
  "Hanken Grotesk",
  "Inter",
  "Georgia",
] as const;

export const allowedButtonStyles = ["solid", "outline", "pill"] as const;

export const themeUpdateSchema = z
  .object({
    primaryColor: hexColorSchema,
    secondaryColor: hexColorSchema,
    accentColor: hexColorSchema,
    backgroundColor: hexColorSchema,
    textColor: hexColorSchema,
    mutedTextColor: hexColorSchema,
    headingFont: z.enum(allowedThemeFonts),
    bodyFont: z.enum(allowedThemeFonts),
    buttonStyle: z.enum(allowedButtonStyles),
    borderRadiusPx: z.coerce.number().int().min(0).max(32),
    sectionSpacingPx: z.coerce.number().int().min(16).max(160),
    logoMediaId: z.string().trim().min(1).max(64).nullable(),
    faviconMediaId: z.string().trim().min(1).max(64).nullable(),
  })
  .strict();

export const seoSchema = z
  .object({
    title: z.string().trim().max(160),
    description: z.string().trim().max(320),
    ogImageMediaId: mediaIdSchema,
    canonicalUrl: z.string().trim().max(500).refine((v) => v === "" || isHttpsUrl(v), "URL canónica inválida"),
    indexable: z.boolean(),
  })
  .strict();

export const headerGlobalSchema = z
  .object({
    brandText: z.string().trim().min(1).max(80),
    logoMediaId: mediaIdSchema,
    showAccount: z.boolean(),
    showCart: z.boolean(),
    showMenuButton: z.boolean(),
  })
  .strict();

export const footerLinkSchema = ctaSchema;
export const footerGlobalSchema = z
  .object({
    brandTagline: z.string().trim().max(240),
    contactEmail: z.string().trim().email().or(z.literal("")),
    instagramUrl: z.string().trim().max(500).refine((v) => v === "" || isHttpsUrl(v), "URL inválida"),
    tiktokUrl: z.string().trim().max(500).refine((v) => v === "" || isHttpsUrl(v), "URL inválida"),
    exploreTitle: z.string().trim().min(1).max(60),
    connectTitle: z.string().trim().min(1).max(60),
    signatureText: z.string().trim().min(1).max(80),
    copyrightText: z.string().trim().min(1).max(200),
    legalLinks: z.array(z.object({ label: z.string().trim().min(1).max(80), href: z.string().trim().min(1).max(500) }).strict()).max(6),
    developerName: z.string().trim().min(1).max(80),
    developerUrl: z.string().trim().max(500).refine(isHttpsUrl, "URL inválida"),
    showDeveloperCredit: z.boolean(),
  })
  .strict();
export const globalContentSchema = z.discriminatedUnion("key", [
  z.object({ key: z.literal("HEADER"), data: headerGlobalSchema }).strict(),
  z.object({ key: z.literal("FOOTER"), data: footerGlobalSchema }).strict(),
  z.object({ key: z.literal("SEO"), data: seoSchema }).strict(),
]);
export const globalPublishSchema = z.object({ data: z.unknown().optional(), expectedDraftRevisionId: z.string().trim().min(1).max(64).optional() }).strict();

export const menuItemInputSchema = z
  .object({
    label: z.string().trim().min(1, "La etiqueta es obligatoria").max(80),
    linkType: menuLinkTypeEnum,
    target: z.string().trim().min(1, "El destino es obligatorio").max(500),
    visible: z.boolean(),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.linkType === "INTERNAL") {
      const valid =
        item.target.startsWith("/") &&
        !item.target.startsWith("//") &&
        !/[\s\u0000-\u001f\u007f]/.test(item.target);

      if (!valid) {
        ctx.addIssue({
          code: "custom",
          message: "El enlace interno debe iniciar con / y no contener espacios",
          path: ["target"],
        });
      }
      return;
    }

    if (!isHttpsUrl(item.target)) {
      ctx.addIssue({
        code: "custom",
        message: "Solo se permiten URLs externas HTTPS",
        path: ["target"],
      });
    }
  });

export const menuItemsUpdateSchema = z
  .object({
    items: z.array(menuItemInputSchema).max(50, "El menú supera el máximo de elementos"),
  })
  .strict();

export type UserRoleInput = z.infer<typeof userRoleEnum>;
export type TenantStatusInput = z.infer<typeof tenantStatusEnum>;
export type SiteStatusInput = z.infer<typeof siteStatusEnum>;
export type SiteEnvironmentInput = z.infer<typeof siteEnvironmentEnum>;
export type ModuleProfileInput = z.infer<typeof moduleProfileEnum>;
export type PlatformModuleKeyInput = z.infer<typeof platformModuleKeyEnum>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type TenantCreateInput = z.infer<typeof tenantCreateSchema>;
export type TenantUpdateInput = z.infer<typeof tenantUpdateSchema>;
export type TenantStatusUpdateInput = z.infer<typeof tenantStatusUpdateSchema>;
export type TenantQueryInput = z.infer<typeof tenantQuerySchema>;
export type SiteCreateInput = z.infer<typeof siteCreateSchema>;
export type SiteUpdateInput = z.infer<typeof siteUpdateSchema>;
export type SiteModulesUpdateInput = z.infer<typeof siteModulesUpdateSchema>;
export type AdminInviteInput = z.infer<typeof adminInviteSchema>;
export type AdminUpdateInput = z.infer<typeof adminUpdateSchema>;
export type AdminAccessAcceptInput = z.infer<typeof adminAccessAcceptSchema>;
export type StorefrontCredentialCreateInput = z.infer<typeof storefrontCredentialCreateSchema>;
export type StorefrontCredentialRotateInput = z.infer<typeof storefrontCredentialRotateSchema>;

export type PageStatusInput = z.infer<typeof pageStatusEnum>;
export type PageQueryInput = z.infer<typeof pageQuerySchema>;
export type MediaKindInput = z.infer<typeof mediaKindEnum>;
export type MenuLocationInput = z.infer<typeof menuLocationEnum>;
export type MenuLinkTypeInput = z.infer<typeof menuLinkTypeEnum>;
export type HeroCtaTargetInput = z.infer<typeof heroCtaTargetSchema>;
export type HeroPropsInput = z.infer<typeof heroPropsSchema>;
export type HeroBlockInput = z.infer<typeof heroBlockSchema>;
export type CmsBlockInput = z.infer<typeof cmsBlockSchema>;
export type WordsBarBlockInput = z.infer<typeof wordsBarBlockSchema>;
export type AboutBlockInput = z.infer<typeof aboutBlockSchema>;
export type AdvisoryBlockInput = z.infer<typeof advisoryBlockSchema>;
export type ShopBlockInput = z.infer<typeof shopBlockSchema>;
export type NewsletterBlockInput = z.infer<typeof newsletterBlockSchema>;
export type LegalDocumentBlockInput = z.infer<typeof legalDocumentBlockSchema>;
export type PageIntroBlockInput = z.infer<typeof pageIntroBlockSchema>;
export type SeoInput = z.infer<typeof seoSchema>;
export type HeaderGlobalInput = z.infer<typeof headerGlobalSchema>;
export type FooterGlobalInput = z.infer<typeof footerGlobalSchema>;
export type GlobalContentInput = z.infer<typeof globalContentSchema>;
export type PageCreateInput = z.infer<typeof pageCreateSchema>;
export type PageUpdateMetaInput = z.infer<typeof pageUpdateMetaSchema>;
export type PageDraftInput = z.infer<typeof pageDraftSchema>;
export type PagePublishInput = z.infer<typeof pagePublishSchema>;
export type MediaQueryInput = z.infer<typeof mediaQuerySchema>;
export type MediaAltInput = z.infer<typeof mediaAltSchema>;
export type ThemeUpdateInput = z.infer<typeof themeUpdateSchema>;
export type MenuItemInput = z.infer<typeof menuItemInputSchema>;
export type MenuItemsUpdateInput = z.infer<typeof menuItemsUpdateSchema>;
