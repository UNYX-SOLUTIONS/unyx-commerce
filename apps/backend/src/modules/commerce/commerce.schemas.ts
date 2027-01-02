import { z } from "zod";

const slugSchema = z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug inválido");
const mediaId = z.string().trim().min(1).max(64).nullable().optional();
const seoSchema = z.object({
  title: z.string().trim().max(160).default(""),
  description: z.string().trim().max(320).default(""),
  ogImageMediaId: mediaId,
  canonicalUrl: z.string().trim().max(500).default(""),
  indexable: z.boolean().default(true),
}).strict();

export const productTypeEnum = z.enum(["DIGITAL", "PHYSICAL", "SERVICE", "BOOKABLE_SERVICE"]);
export const productStatusEnum = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]);
export const availabilityEnum = z.enum(["AVAILABLE", "COMING_SOON", "OUT_OF_STOCK", "UNAVAILABLE"]);

export const digitalPolicySchema = z.object({
  maxDownloads: z.preprocess((value) => (value === "" || value === undefined ? undefined : value), z.coerce.number().int().min(0).max(100000).nullable().optional()),
  accessPeriodDays: z.preprocess((value) => (value === "" || value === undefined ? undefined : value), z.coerce.number().int().min(0).max(36500).nullable().optional()),
  linkTtlMinutes: z.preprocess((value) => (value === "" || value === undefined ? undefined : value), z.coerce.number().int().min(5).max(1440).optional()),
}).strict();

export const productInputSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio").max(160),
  slug: slugSchema,
  sku: z.string().trim().max(64).nullable().optional(),
  type: productTypeEnum,
  shortDescription: z.string().trim().max(400).default(""),
  description: z.string().trim().max(20000).default(""),
  primaryImageId: mediaId,
  priceCents: z.coerce.number().int().min(0).max(100000000).nullable().optional(),
  compareAtPriceCents: z.coerce.number().int().min(0).max(100000000).nullable().optional(),
  currency: z.string().trim().length(3).default("USD"),
  taxConfig: z.object({ taxable: z.boolean().default(true), taxClass: z.string().trim().max(40).default("standard"), taxRateBps: z.coerce.number().int().min(0).max(10000).nullable().optional(), pricesIncludeTax: z.boolean().optional() }).strict().nullable().optional(),
  availability: availabilityEnum.default("AVAILABLE"),
  visible: z.boolean().default(true),
  featured: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  attributes: z.record(z.string(), z.unknown()).default({}),
  categoryIds: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  images: z.array(z.object({ mediaAssetId: z.string().trim().min(1).max(64), altText: z.string().trim().max(240).default("") })).max(20).default([]),
  variants: z.array(z.object({ name: z.string().trim().min(1).max(120), sku: z.string().trim().max(64).nullable().optional(), priceCents: z.coerce.number().int().min(0).max(100000000).nullable().optional(), stock: z.coerce.number().int().min(0).max(1000000).nullable().optional(), attributes: z.record(z.string(), z.unknown()).default({}) })).max(50).default([]),
  relatedProductIds: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  physical: z.object({ weightGrams: z.coerce.number().int().min(0).max(1000000).nullable().optional(), lengthCm: z.coerce.number().min(0).max(1000).nullable().optional(), widthCm: z.coerce.number().min(0).max(1000).nullable().optional(), heightCm: z.coerce.number().min(0).max(1000).nullable().optional() }).strict().optional(),
  seo: seoSchema.optional(),
}).strict().superRefine((data, ctx) => {
  const policy = data.attributes?.digitalPolicy;
  if (policy === undefined) return;
  const parsed = digitalPolicySchema.safeParse(policy);
  if (!parsed.success) {
    ctx.addIssue({
      code: "custom",
      path: ["attributes", "digitalPolicy"],
      message: `Política digital inválida: ${parsed.error.issues.map((issue) => issue.message).join("; ")} (vacío = ilimitado/sin vencimiento; 0 = sin descargas/acceso inmediatamente vencido; N = límite)`,
    });
  }
});

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: slugSchema,
  description: z.string().trim().max(2000).default(""),
  imageMediaId: mediaId,
  parentId: z.string().trim().min(1).max(64).nullable().optional(),
  order: z.coerce.number().int().min(0).max(9999).default(0),
  visible: z.boolean().default(true),
  seo: seoSchema.optional(),
}).strict();

export const productQuerySchema = z.object({
  siteId: z.string().optional(), tenantId: z.string().optional(),
  search: z.string().trim().max(120).optional(),
  type: productTypeEnum.optional(),
  categoryId: z.string().trim().max(64).optional(),
  status: productStatusEnum.optional(),
  availability: availabilityEnum.optional(),
  sort: z.enum(["recent", "name", "price_asc", "price_desc", "order"]).default("order"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const cartAddSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  variantId: z.string().trim().min(1).max(64).nullable().optional(),
  quantity: z.coerce.number().int().min(1).max(99).default(1),
}).strict();

export const cartUpdateSchema = z.object({ quantity: z.coerce.number().int().min(1).max(99) }).strict();

export const checkoutSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().max(40).optional().default(""),
  country: z.string().trim().max(80).optional().default(""),
  idType: z.string().trim().max(40).optional().default(""),
  idNumber: z.string().trim().max(40).optional().default(""),
  billing: z.record(z.string(), z.unknown()).optional(),
  marketingOptIn: z.boolean().default(false),
  acceptedTerms: z.literal(true),
  termsVersion: z.string().trim().min(1).max(60),
  expectedTotalCents: z.coerce.number().int().min(0),
  expectedCurrency: z.string().trim().length(3),
  idempotencyKey: z.string().trim().min(8).max(128),
}).strict();

export const customerRegisterSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(200),
  phone: z.string().trim().max(40).optional().default(""),
  marketingOptIn: z.boolean().default(false),
}).strict();
export const customerLoginSchema = z.object({ email: z.string().trim().email().max(160), password: z.string().min(1).max(200) }).strict();
export const adminListQuerySchema = z.object({
  siteId: z.string().optional(), tenantId: z.string().optional(),
  search: z.string().trim().max(120).optional(),
  status: z.string().trim().max(40).optional(),
  paymentStatus: z.string().trim().max(40).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  sort: z.enum(["recent", "total_desc", "total_asc", "name"]).default("recent"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

