import { z } from "zod";

export const userRoleEnum = z.enum(["SUPER_ADMIN", "CLIENT_ADMIN"]);

export const tenantStatusEnum = z.enum(["ACTIVE", "PENDING", "SUSPENDED"]);

export const siteStatusEnum = z.enum(["ACTIVE", "PENDING"]);

export const loginSchema = z.object({
  email: z.email("Ingresa un correo electrónico válido").toLowerCase(),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(6, "La contraseña actual debe tener al menos 6 caracteres"),
  newPassword: z.string().min(8, "La nueva contraseña debe tener al menos 8 caracteres"),
});

export const tenantSiteInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  domain: z.string().trim().min(3).max(180).optional().or(z.literal("")),
  status: siteStatusEnum.default("PENDING"),
});

export const tenantCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "El slug solo admite minúsculas, números y guiones"),
  contactEmail: z.email().optional().or(z.literal("")),
  status: tenantStatusEnum.default("PENDING"),
  site: tenantSiteInputSchema.optional(),
});

export const tenantUpdateSchema = tenantCreateSchema.partial();

export const tenantQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: tenantStatusEnum.optional(),
});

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

export const cmsBlockSchema = z.discriminatedUnion("type", [heroBlockSchema]);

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
    title: z.string().trim().min(1).max(160).optional(),
    blocks: pageBlocksSchema,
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
    headingFont: z.enum(allowedThemeFonts),
    bodyFont: z.enum(allowedThemeFonts),
    buttonStyle: z.enum(allowedButtonStyles),
    borderRadiusPx: z.coerce.number().int().min(0).max(32),
    sectionSpacingPx: z.coerce.number().int().min(16).max(160),
    logoMediaId: z.string().trim().min(1).max(64).nullable(),
    faviconMediaId: z.string().trim().min(1).max(64).nullable(),
  })
  .strict();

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
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type TenantCreateInput = z.infer<typeof tenantCreateSchema>;
export type TenantUpdateInput = z.infer<typeof tenantUpdateSchema>;
export type TenantQueryInput = z.infer<typeof tenantQuerySchema>;

export type PageStatusInput = z.infer<typeof pageStatusEnum>;
export type PageQueryInput = z.infer<typeof pageQuerySchema>;
export type MediaKindInput = z.infer<typeof mediaKindEnum>;
export type MenuLocationInput = z.infer<typeof menuLocationEnum>;
export type MenuLinkTypeInput = z.infer<typeof menuLinkTypeEnum>;
export type HeroCtaTargetInput = z.infer<typeof heroCtaTargetSchema>;
export type HeroPropsInput = z.infer<typeof heroPropsSchema>;
export type HeroBlockInput = z.infer<typeof heroBlockSchema>;
export type CmsBlockInput = z.infer<typeof cmsBlockSchema>;
export type PageCreateInput = z.infer<typeof pageCreateSchema>;
export type PageUpdateMetaInput = z.infer<typeof pageUpdateMetaSchema>;
export type PageDraftInput = z.infer<typeof pageDraftSchema>;
export type MediaQueryInput = z.infer<typeof mediaQuerySchema>;
export type MediaAltInput = z.infer<typeof mediaAltSchema>;
export type ThemeUpdateInput = z.infer<typeof themeUpdateSchema>;
export type MenuItemInput = z.infer<typeof menuItemInputSchema>;
export type MenuItemsUpdateInput = z.infer<typeof menuItemsUpdateSchema>;
