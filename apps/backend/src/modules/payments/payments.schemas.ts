import { z } from "zod";

export const providerConfigSchema = z.object({
  provider: z.string().trim().min(1).max(60),
  displayName: z.string().trim().min(1).max(120),
  environment: z.enum(["SANDBOX", "PRODUCTION"]).default("SANDBOX"),
  enabled: z.boolean().default(false),
  currencies: z.array(z.string().trim().regex(/^[A-Za-z]{3}$/)).min(1).max(10),
  accountReference: z.string().trim().max(160).nullable().optional().default(null),
  credentials: z.record(z.string(), z.unknown()).optional(),
  priority: z.coerce.number().int().min(0).max(999).default(0),
}).strict();

export const createPaymentSchema = z.object({
  providerConfigId: z.string().trim().min(1).max(64).optional(),
  idempotencyKey: z.string().trim().min(8).max(128),
  metadata: z.record(z.string(), z.unknown()).optional().default({}),
}).strict();

export const paymentListQuerySchema = z.object({
  siteId: z.string().optional(), tenantId: z.string().optional(),
  search: z.string().trim().max(120).optional(),
  status: z.string().trim().max(40).optional(),
  environment: z.enum(["SANDBOX", "PRODUCTION"]).optional(),
  provider: z.string().trim().max(60).optional(),
  orderNumber: z.string().trim().max(40).optional(),
  sort: z.enum(["recent", "amount_desc", "amount_asc"]).default("recent"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
