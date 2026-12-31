import { api } from "@/config/api";

export interface BookingScope { tenantId: string; siteId: string }
const scopeParams = (scope: BookingScope) => ({ siteId: scope.siteId, tenantId: scope.tenantId });

export interface ServiceIssueDto { code: string; message: string; severity: "BLOCKING" | "WARNING" }
export interface BookingQuestionDto {
  id?: string;
  key?: string | null;
  label: string;
  helpText?: string | null;
  type: "SHORT_TEXT" | "LONG_TEXT" | "SINGLE_SELECT" | "MULTI_SELECT" | "CHECKBOX";
  required: boolean;
  options?: string[] | null;
  maxLength?: number | null;
  position?: number;
  active: boolean;
}
export interface BookingResourceDto {
  id: string;
  name: string;
  type: "PERSON" | "ROOM" | "SPACE" | "EQUIPMENT" | "OTHER";
  description?: string | null;
  email?: string | null;
  timezone: string;
  capacity: number;
  active: boolean;
  isTestData: boolean;
  availabilityScheduleId?: string | null;
  scheduleName?: string | null;
  assignmentsCount?: number;
  createdAt?: string;
  updatedAt?: string;
}
export interface AvailabilityRuleDto { id?: string; dayOfWeek: number; startMinute: number; endMinute: number; label?: string | null }
export interface AvailabilityExceptionDto {
  id: string;
  scheduleId: string;
  resourceId?: string | null;
  serviceId?: string | null;
  type: "UNAVAILABLE" | "VACATION" | "BLOCKED" | "CUSTOM_HOURS";
  startDate: string;
  endDate: string;
  startMinute?: number | null;
  endMinute?: number | null;
  reason?: string | null;
  isTestData: boolean;
}
export interface AvailabilityScheduleDto {
  id: string;
  name: string;
  description?: string | null;
  timezone: string;
  active: boolean;
  isTestData: boolean;
  rules: AvailabilityRuleDto[];
  exceptions: AvailabilityExceptionDto[];
  servicesCount: number;
  resourcesCount: number;
  createdAt?: string;
  updatedAt?: string;
}
export interface PolicyDto {
  allowCustomerCancellation?: boolean;
  allowCustomerReschedule?: boolean;
  minNoticeMinutes?: number;
  maxReschedules?: number;
  requiresRefundReview?: boolean;
  isTestPolicy?: boolean;
  text?: string;
}
export interface BookingServiceDto {
  id: string;
  productId: string;
  product: { id: string; name: string; slug: string; sku: string | null; type: string; status: string; visible: boolean; availability: string; priceCents: number | null; currency: string; primaryImageId: string | null };
  commercial: { name: string; slug: string; priceCents: number | null; currency: string; shortDescription: string; description: string; taxConfig: unknown; pricePending: boolean; taxCents: number; totalCents: number; totalCentsLabel?: string; durationMinutes: number; modality: string; attributes: Record<string, unknown> };
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  modality: string;
  capacity: number;
  availabilityScheduleId: string | null;
  availabilitySchedule: { id: string; name: string; timezone: string; active: boolean; isTestData: boolean; rules: AvailabilityRuleDto[] } | null;
  minNoticeMinutes: number;
  maxHorizonDays: number;
  slotIntervalMinutes: number;
  cancellationPolicy: PolicyDto | null;
  reschedulePolicy: PolicyDto | null;
  confirmationRequirements: { requiresPayment?: boolean; autoConfirmOnPayment?: boolean; requiresManualApproval?: boolean } | null;
  reminderOffsetsMinutes: number[] | null;
  followUpDelayMinutes: number | null;
  meetingProvider: string;
  active: boolean;
  isTestData: boolean;
  internalNotes: string | null;
  resources: Array<{ id: string; name: string; type: string; timezone: string; active: boolean; capacity: number; isTestData: boolean; priority: number; availabilityScheduleId?: string | null }>;
  resourceIds: string[];
  questions: BookingQuestionDto[];
  completeness: { complete: boolean; issues: ServiceIssueDto[]; blockingIssues: ServiceIssueDto[]; warnings: ServiceIssueDto[] };
  createdAt: string;
  updatedAt: string;
}
export interface ServiceInput {
  productId: string;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  modality: "VIRTUAL" | "IN_PERSON" | "HYBRID";
  capacity: number;
  availabilityScheduleId: string | null;
  minNoticeMinutes: number;
  maxHorizonDays: number;
  slotIntervalMinutes: number;
  cancellationPolicy: PolicyDto | null;
  reschedulePolicy: PolicyDto | null;
  confirmationRequirements: { requiresPayment?: boolean; autoConfirmOnPayment?: boolean; requiresManualApproval?: boolean } | null;
  reminderOffsetsMinutes: number[] | null;
  followUpDelayMinutes: number | null;
  meetingProvider: string;
  active: boolean;
  isTestData: boolean;
  internalNotes: string | null;
  resourceIds: string[];
  questions: BookingQuestionDto[];
}
export interface ResourceInput {
  name: string;
  type: "PERSON" | "ROOM" | "SPACE" | "EQUIPMENT" | "OTHER";
  description?: string | null;
  email?: string | null;
  timezone: string;
  capacity: number;
  active: boolean;
  isTestData: boolean;
  availabilityScheduleId: string | null;
}
export interface ScheduleInput {
  name: string;
  description?: string | null;
  timezone: string;
  active: boolean;
  isTestData: boolean;
  rules: AvailabilityRuleDto[];
}
export interface ExceptionInput {
  scheduleId: string;
  resourceId?: string | null;
  serviceId?: string | null;
  type: "UNAVAILABLE" | "VACATION" | "BLOCKED" | "CUSTOM_HOURS";
  startDate: string;
  endDate: string;
  startMinute?: number | null;
  endMinute?: number | null;
  reason?: string | null;
  isTestData: boolean;
}

export interface BookingSummaryDto {
  id: string;
  bookingNumber: string;
  status: string;
  origin: string;
  startsAt: string;
  endsAt: string;
  occupancyStartAt: string;
  occupancyEndAt: string;
  timezone: string;
  durationMinutes: number;
  modality: string;
  serviceId: string;
  serviceName: string;
  serviceSlug: string;
  productId: string;
  resource: { id: string; name: string; type: string; timezone: string };
  buyerName: string;
  buyerEmail: string;
  priceCents: number;
  currency: string;
  totalCents: number;
  order: { id: string; orderNumber: string; status: string; paymentStatus: string; totalCents: number; currency: string } | null;
  holdExpiresAt: string | null;
  meetingProvider: string | null;
  hasMeetingLink: boolean;
  refundRequired: boolean;
  incidentReason: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface BookingDetailDto {
  id: string;
  bookingNumber: string;
  status: string;
  origin: string;
  startsAt: string;
  endsAt: string;
  occupancyStartAt: string;
  occupancyEndAt: string;
  timezone: string;
  durationMinutes: number;
  modality: string;
  buyer: Record<string, unknown>;
  buyerName: string;
  buyerEmail: string;
  productName: string;
  productSku: string | null;
  priceCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  serviceIds: { serviceId: string; productId: string; resourceId: string };
  service: { id: string; name: string; slug: string; durationMinutes: number; modality: string; active: boolean; isTestData: boolean };
  resource: { id: string; name: string; type: string; timezone: string; email: string | null; isTestData: boolean };
  customer: { id: string; email: string; firstName: string; lastName: string; phone: string | null; accountStatus: string } | null;
  order: {
    id: string; orderNumber: string; status: string; paymentStatus: string; fulfillmentStatus: string; subtotalCents: number; taxCents: number; totalCents: number; currency: string;
    items: Array<{ id: string; productId: string; productName: string; sku: string | null; productType: string; unitPriceCents: number; taxCents: number; totalCents: number; currency: string; metadata: unknown }>;
    payments: Array<{ id: string; provider: string; providerName: string; environment: string; status: string; amountCents: number; confirmedAmountCents: number | null; currency: string; externalReference: string | null; failureCode: string | null; failureMessage: string | null; createdAt: string; reconciliations: Array<{ id: string; status: string; issueType: string; notes: string | null; resolvedAt: string | null }> }>;
    history: Array<{ id: string; fromStatus: string | null; toStatus: string | null; paymentFrom: string | null; paymentTo: string | null; fulfillmentFrom: string | null; fulfillmentTo: string | null; note: string | null; createdAt: string }>;
    events: Array<{ id: string; type: string; payload: unknown; createdAt: string }>;
  } | null;
  hold: { id: string; status: string; expiresAt: string } | null;
  holdExpiresAt: string | null;
  answers: Array<{ id: string; questionId: string; label: string; type: string; value: unknown; key: string | null; position: number }>;
  adminNotes: string | null;
  confirmedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  noShowAt: string | null;
  rescheduleCount: number;
  originalStartsAt: string | null;
  previousStartsAt: string | null;
  refundRequired: boolean;
  refundNote: string | null;
  incidentReason: string | null;
  resolvedAt: string | null;
  meeting: { provider: string | null; url: string | null; addedAt: string | null };
  policySnapshot: unknown;
  serviceSnapshot: unknown;
  reminders: Array<{ id: string; type: string; offsetMinutes: number; dueAt: string; status: string; sentAt: string | null }>;
  statusHistory: Array<{ id: string; fromStatus: string | null; toStatus: string; note: string | null; changedById: string | null; changedByType: string; metadata: unknown; createdAt: string }>;
  events: Array<{ id: string; type: string; payload: unknown; createdAt: string }>;
  allowedActions: { canReschedule: boolean; canCancel: boolean; canComplete: boolean; canMarkNoShow: boolean; canAddMeetingLink: boolean; canResolve: boolean; isPaid: boolean; canEditAmount: boolean };
  createdAt: string;
  updatedAt: string;
}

export async function listBookingServices(scope: BookingScope) {
  const { data } = await api.get("/v1/admin/bookings/services", { params: scopeParams(scope) });
  return data as { data: BookingServiceDto[]; meetingProviders: Array<{ id: string; label: string; implemented: boolean }>; summary: { total: number; complete: number; incomplete: number; active: number } };
}
export async function getBookingService(scope: BookingScope, id: string) {
  const { data } = await api.get(`/v1/admin/bookings/services/${id}`, { params: scopeParams(scope) });
  return data as BookingServiceDto;
}
export async function createBookingService(scope: BookingScope, input: ServiceInput) {
  const { data } = await api.post("/v1/admin/bookings/services", input, { params: scopeParams(scope) });
  return data as BookingServiceDto;
}
export async function updateBookingService(scope: BookingScope, id: string, input: ServiceInput) {
  const { data } = await api.put(`/v1/admin/bookings/services/${id}`, input, { params: scopeParams(scope) });
  return data as BookingServiceDto;
}
export async function deleteBookingService(scope: BookingScope, id: string) {
  const { data } = await api.delete(`/v1/admin/bookings/services/${id}`, { params: scopeParams(scope) });
  return data as { id: string };
}

export async function listBookingResources(scope: BookingScope) {
  const { data } = await api.get("/v1/admin/bookings/resources", { params: scopeParams(scope) });
  return data.data as BookingResourceDto[];
}
export async function createBookingResource(scope: BookingScope, input: ResourceInput) {
  const { data } = await api.post("/v1/admin/bookings/resources", input, { params: scopeParams(scope) });
  return data as BookingResourceDto;
}
export async function updateBookingResource(scope: BookingScope, id: string, input: ResourceInput) {
  const { data } = await api.put(`/v1/admin/bookings/resources/${id}`, input, { params: scopeParams(scope) });
  return data as BookingResourceDto;
}
export async function deleteBookingResource(scope: BookingScope, id: string) {
  const { data } = await api.delete(`/v1/admin/bookings/resources/${id}`, { params: scopeParams(scope) });
  return data as { id: string };
}

export async function listAvailabilitySchedules(scope: BookingScope) {
  const { data } = await api.get("/v1/admin/bookings/schedules", { params: scopeParams(scope) });
  return data.data as AvailabilityScheduleDto[];
}
export async function createAvailabilitySchedule(scope: BookingScope, input: ScheduleInput) {
  const { data } = await api.post("/v1/admin/bookings/schedules", input, { params: scopeParams(scope) });
  return data as AvailabilityScheduleDto;
}
export async function updateAvailabilitySchedule(scope: BookingScope, id: string, input: ScheduleInput) {
  const { data } = await api.put(`/v1/admin/bookings/schedules/${id}`, input, { params: scopeParams(scope) });
  return data as AvailabilityScheduleDto;
}
export async function deleteAvailabilitySchedule(scope: BookingScope, id: string) {
  const { data } = await api.delete(`/v1/admin/bookings/schedules/${id}`, { params: scopeParams(scope) });
  return data as { id: string };
}
export async function listAvailabilityExceptions(scope: BookingScope, query: Record<string, unknown> = {}) {
  const { data } = await api.get("/v1/admin/bookings/exceptions", { params: { ...scopeParams(scope), ...query } });
  return data.data as AvailabilityExceptionDto[];
}
export async function createAvailabilityException(scope: BookingScope, input: ExceptionInput) {
  const { data } = await api.post("/v1/admin/bookings/exceptions", input, { params: scopeParams(scope) });
  return data as AvailabilityExceptionDto;
}
export async function updateAvailabilityException(scope: BookingScope, id: string, input: ExceptionInput) {
  const { data } = await api.put(`/v1/admin/bookings/exceptions/${id}`, input, { params: scopeParams(scope) });
  return data as AvailabilityExceptionDto;
}
export async function deleteAvailabilityException(scope: BookingScope, id: string) {
  const { data } = await api.delete(`/v1/admin/bookings/exceptions/${id}`, { params: scopeParams(scope) });
  return data as { id: string };
}

export interface AdminCalendarResponse {
  from: string; to: string; timezone: string;
  bookings: BookingSummaryDto[];
  holds: Array<{ id: string; serviceId: string; serviceName: string; serviceSlug: string; resource: { id: string; name: string }; startsAt: string; endsAt: string; expiresAt: string; status: string; origin: string }>;
  exceptions: AvailabilityExceptionDto[];
  services: Array<{ id: string; name: string; slug: string; active: boolean; isTestData: boolean }>;
  resources: Array<{ id: string; name: string; type: string; active: boolean }>;
}
export async function getAdminCalendar(scope: BookingScope, query: Record<string, unknown>) {
  const { data } = await api.get("/v1/admin/bookings/calendar", { params: { ...scopeParams(scope), ...query } });
  return data as AdminCalendarResponse;
}
export async function listAdminBookings(scope: BookingScope, query: Record<string, unknown> = {}) {
  const { data } = await api.get("/v1/admin/bookings", { params: { ...scopeParams(scope), ...query } });
  return data as { data: BookingSummaryDto[]; total: number; page: number; pageSize: number; stats: { total: number; today: number; upcoming: number; pendingPayment: number; confirmed: number; rescheduled: number; completed: number; cancelled: number; expired: number; noShow: number; pendingResolution: number } };
}
export async function getAdminBooking(scope: BookingScope, id: string) {
  const { data } = await api.get(`/v1/admin/bookings/${id}`, { params: scopeParams(scope) });
  return data as BookingDetailDto;
}
export async function getAdminServiceAvailability(scope: BookingScope, serviceId: string, query: { from: string; to: string; timezone?: string }) {
  const { data } = await api.get(`/v1/admin/bookings/availability/${serviceId}`, { params: { ...scopeParams(scope), ...query } });
  return data as { timezone: string; displayTimezone: string; days: Array<{ date: string; slots: Array<{ startsAt: string; endsAt: string; localTime: string; resourceId?: string }> }> };
}
export async function createAdminBooking(scope: BookingScope, input: Record<string, unknown>) {
  const { data } = await api.post("/v1/admin/bookings", input, { params: scopeParams(scope) });
  return data as { booking: BookingDetailDto; order: { id: string; orderNumber: string; totalCents: number; currency: string; status: string; paymentStatus: string } | null; accessToken?: string; bookingAccessToken?: string; reused: boolean };
}
export async function rescheduleAdminBooking(scope: BookingScope, id: string, input: { startsAt: string; reason?: string; resourceId?: string }) {
  const { data } = await api.post(`/v1/admin/bookings/${id}/reschedule`, input, { params: scopeParams(scope) });
  return data as { booking: BookingDetailDto };
}
export async function cancelAdminBooking(scope: BookingScope, id: string, reason?: string) {
  const { data } = await api.post(`/v1/admin/bookings/${id}/cancel`, { reason }, { params: scopeParams(scope) });
  return data as { booking: BookingDetailDto };
}
export async function completeAdminBooking(scope: BookingScope, id: string) {
  const { data } = await api.post(`/v1/admin/bookings/${id}/complete`, {}, { params: scopeParams(scope) });
  return data as { booking: BookingDetailDto };
}
export async function noShowAdminBooking(scope: BookingScope, id: string) {
  const { data } = await api.post(`/v1/admin/bookings/${id}/no-show`, {}, { params: scopeParams(scope) });
  return data as { booking: BookingDetailDto };
}
export async function updateAdminBookingNotes(scope: BookingScope, id: string, adminNotes: string | null) {
  const { data } = await api.put(`/v1/admin/bookings/${id}/notes`, { adminNotes }, { params: scopeParams(scope) });
  return data as { booking: BookingDetailDto };
}
export async function setAdminBookingMeetingLink(scope: BookingScope, id: string, input: { url: string; provider: string }) {
  const { data } = await api.post(`/v1/admin/bookings/${id}/meeting-link`, input, { params: scopeParams(scope) });
  return data as { booking: BookingDetailDto };
}
export async function resolveAdminBooking(scope: BookingScope, id: string, input: { action: "CONFIRM" | "CANCEL"; reason?: string }) {
  const { data } = await api.post(`/v1/admin/bookings/${id}/resolve`, input, { params: scopeParams(scope) });
  return data as { booking: BookingDetailDto };
}
