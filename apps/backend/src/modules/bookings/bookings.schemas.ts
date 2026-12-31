import { z } from "zod";

const nullableTrimmed = z.string().trim().max(4000).nullable().optional();
const timeString = z.string().regex(/^\d{2}:\d{2}$/, "Usa formato HH:MM");

export const policySchema = z.object({
  allowCustomerCancellation: z.boolean().optional(),
  allowCustomerReschedule: z.boolean().optional(),
  minNoticeMinutes: z.number().int().min(0).max(525600).optional(),
  maxReschedules: z.number().int().min(0).max(20).optional(),
  requiresRefundReview: z.boolean().optional(),
  isTestPolicy: z.boolean().optional(),
  text: z.string().trim().max(2000).optional(),
}).passthrough();

export const questionInputSchema = z.object({
  id: z.string().optional(),
  key: z.string().trim().max(80).nullable().optional(),
  label: z.string().trim().min(1).max(240),
  helpText: z.string().trim().max(500).nullable().optional(),
  type: z.enum(["SHORT_TEXT", "LONG_TEXT", "SINGLE_SELECT", "MULTI_SELECT", "CHECKBOX"]),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(160)).max(40).nullable().optional(),
  maxLength: z.number().int().min(1).max(2000).nullable().optional(),
  active: z.boolean().default(true),
});

export const serviceInputSchema = z.object({
  productId: z.string().min(1),
  durationMinutes: z.number().int().min(0).max(1440),
  bufferBeforeMinutes: z.number().int().min(0).max(240).default(0),
  bufferAfterMinutes: z.number().int().min(0).max(240).default(0),
  modality: z.enum(["VIRTUAL", "IN_PERSON", "HYBRID"]).default("VIRTUAL"),
  capacity: z.number().int().min(1).max(100).default(1),
  availabilityScheduleId: z.string().nullable().optional(),
  minNoticeMinutes: z.number().int().min(0).max(525600).default(0),
  maxHorizonDays: z.number().int().min(1).max(730).default(90),
  slotIntervalMinutes: z.number().int().min(5).max(240).default(30),
  cancellationPolicy: policySchema.nullable().optional(),
  reschedulePolicy: policySchema.nullable().optional(),
  confirmationRequirements: z.object({
    autoConfirmOnPayment: z.boolean().optional(),
    requiresManualApproval: z.boolean().optional(),
    requiresPayment: z.boolean().optional(),
  }).passthrough().nullable().optional(),
  reminderOffsetsMinutes: z.array(z.number().int().min(0).max(43200)).max(10).nullable().optional(),
  followUpDelayMinutes: z.number().int().min(0).max(43200).nullable().optional(),
  meetingProvider: z.enum(["MANUAL", "GOOGLE_MEET", "MICROSOFT_TEAMS", "ZOOM"]).default("MANUAL"),
  active: z.boolean().default(true),
  isTestData: z.boolean().default(false),
  internalNotes: nullableTrimmed,
  resourceIds: z.array(z.string().min(1)).max(20).optional(),
  questions: z.array(questionInputSchema).max(30).optional(),
});

export const resourceInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  type: z.enum(["PERSON", "ROOM", "SPACE", "EQUIPMENT", "OTHER"]).default("PERSON"),
  description: z.string().trim().max(600).nullable().optional(),
  email: z.string().trim().email().max(200).nullable().optional(),
  timezone: z.string().trim().min(1).max(80).default("America/Guayaquil"),
  capacity: z.number().int().min(1).max(100).default(1),
  active: z.boolean().default(true),
  isTestData: z.boolean().default(false),
  availabilityScheduleId: z.string().nullable().optional(),
});

export const ruleInputSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
  label: z.string().trim().max(80).nullable().optional(),
});

export const scheduleInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(600).nullable().optional(),
  timezone: z.string().trim().min(1).max(80),
  active: z.boolean().default(true),
  isTestData: z.boolean().default(false),
  rules: z.array(ruleInputSchema).max(100),
});

export const exceptionInputSchema = z.object({
  scheduleId: z.string().min(1),
  resourceId: z.string().min(1).nullable().optional(),
  serviceId: z.string().min(1).nullable().optional(),
  type: z.enum(["UNAVAILABLE", "VACATION", "BLOCKED", "CUSTOM_HOURS"]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startMinute: z.number().int().min(0).max(1440).nullable().optional(),
  endMinute: z.number().int().min(0).max(1440).nullable().optional(),
  reason: z.string().trim().max(400).nullable().optional(),
  isTestData: z.boolean().default(false),
});

export const availabilityQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  timezone: z.string().trim().max(80).optional(),
  days: z.coerce.number().int().min(1).max(62).optional(),
  includeUnavailableDays: z.coerce.boolean().optional(),
});

export const holdInputSchema = z.object({
  serviceId: z.string().min(1).optional(),
  serviceSlug: z.string().min(1).optional(),
  startsAt: z.string().datetime(),
});

export const answerInputSchema = z.object({
  questionId: z.string().min(1),
  value: z.unknown(),
});

export const bookingCheckoutSchema = z.object({
  holdToken: z.string().min(10).optional(),
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional().default(""),
  country: z.string().trim().max(80).optional().default(""),
  idType: z.string().trim().max(40).optional().default(""),
  idNumber: z.string().trim().max(60).optional().default(""),
  billing: z.record(z.string(), z.unknown()).optional().default({}),
  marketingOptIn: z.boolean().optional().default(false),
  acceptedTerms: z.literal(true),
  termsVersion: z.string().trim().min(1).max(80),
  expectedTotalCents: z.number().int().min(0),
  expectedCurrency: z.string().trim().length(3),
  idempotencyKey: z.string().trim().min(8).max(160),
  answers: z.array(answerInputSchema).max(50).optional().default([]),
});

export const adminBookingCreateSchema = z.object({
  customerId: z.string().min(1).optional(),
  serviceId: z.string().min(1),
  startsAt: z.string().datetime(),
  resourceId: z.string().min(1).optional(),
  modality: z.enum(["VIRTUAL", "IN_PERSON", "HYBRID"]).optional(),
  firstName: z.string().trim().max(120).optional().default(""),
  lastName: z.string().trim().max(120).optional().default(""),
  email: z.string().trim().email().max(200).optional(),
  phone: z.string().trim().max(40).optional().default(""),
  country: z.string().trim().max(80).optional().default(""),
  idType: z.string().trim().max(40).optional().default(""),
  idNumber: z.string().trim().max(60).optional().default(""),
  answers: z.array(answerInputSchema).max(50).optional().default([]),
  adminNotes: z.string().trim().max(2000).nullable().optional(),
  idempotencyKey: z.string().trim().min(8).max(160).optional(),
});

export const rescheduleSchema = z.object({
  startsAt: z.string().datetime(),
  resourceId: z.string().min(1).optional(),
  reason: z.string().trim().max(500).optional(),
});

export const cancelBookingSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const bookingNotesSchema = z.object({
  adminNotes: z.string().trim().max(4000).nullable().optional(),
});

export const meetingLinkSchema = z.object({
  url: z.string().trim().url().max(1000).refine((value) => /^https:\/\//i.test(value), "El enlace de reunión debe usar HTTPS"),
  provider: z.enum(["MANUAL", "GOOGLE_MEET", "MICROSOFT_TEAMS", "ZOOM"]).default("MANUAL"),
});

export const resolveBookingSchema = z.object({
  action: z.enum(["CONFIRM", "CANCEL"]),
  reason: z.string().trim().max(500).optional(),
});

export const adminBookingListQuerySchema = z.object({
  serviceId: z.string().optional(),
  resourceId: z.string().optional(),
  status: z.string().optional(),
  modality: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  sort: z.string().optional(),
});

export const adminCalendarQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  serviceId: z.string().optional(),
  resourceId: z.string().optional(),
  status: z.string().optional(),
  modality: z.string().optional(),
  timezone: z.string().optional(),
});

export const bookingCheckoutResponseSchema = z.object({});

export { timeString };
