import { api } from "@/config/api";
export interface PaymentScope { tenantId: string; siteId: string }
const p = (s: PaymentScope) => ({ siteId: s.siteId, tenantId: s.tenantId });
export interface PaymentAttemptDto { id: string; attemptNumber: number; status: string; errorCode: string | null; errorMessage: string | null; externalReference?: string | null }
export interface PaymentEventDto { id: string; type: string; result: string | null; normalizedStatus: string | null; createdAt: string }
export interface PaymentHistoryDto { id: string; fromStatus: string | null; toStatus: string; note: string | null; createdAt: string }
export interface PaymentReconciliationDto { id: string; status: string; issueType: string; notes: string | null; createdAt: string }
export interface PaymentSummary {
  id: string; orderId?: string | null; orderNumber?: string | null; orderStatus?: string | null; orderPaymentStatus?: string | null; checkoutSessionId?: string | null; checkoutSessionStatus?: string | null;
  provider: string; providerConfigId: string; environment: string; status: string;
  amountCents: number; confirmedAmountCents: number | null; currency: string;
  externalReference: string | null; createdAt: string; updatedAt: string;
  buyer?: { email?: string; firstName?: string; lastName?: string };
  attempts?: PaymentAttemptDto[]; events?: PaymentEventDto[]; history?: PaymentHistoryDto[]; reconciliations?: PaymentReconciliationDto[];
  orderFulfillmentStatus?: string | null; metadata?: unknown; failureCode?: string | null; failureMessage?: string | null; idempotencyKey?: string;
}
export interface ProviderConfig { id: string; provider: string; displayName: string; environment: string; enabled: boolean; currencies: string[]; accountReference: string | null; priority: number; capabilities: unknown; validatedAt: string | null; lastConfiguredAt: string; credentials: { configured: boolean; fields: string[] } }
export interface ProvidersResponse { providers: Array<{ id: string; displayName: string; capabilities: unknown }>; configs: ProviderConfig[]; sandboxEnabled: boolean }
export interface PaymentListItem extends PaymentSummary { buyer: { email?: string; firstName?: string; lastName?: string } }
export interface CurrencyIndicators { pendingCents: number; authorizedCents: number; capturedCents: number; refundedCents: number; reconciliationCents: number }
export interface PaymentListResponse { data: PaymentListItem[]; total: number; page: number; pageSize: number; indicators: { sandbox: Record<string, CurrencyIndicators>; production: Record<string, CurrencyIndicators> } }
export async function listPaymentProviders(scope: PaymentScope) { const { data } = await api.get("/v1/admin/payments/providers", { params: p(scope) }); return data as ProvidersResponse; }
export async function savePaymentConfig(scope: PaymentScope, input: Record<string, unknown>, id?: string) { const { data } = await api[id ? "put" : "post"](id ? `/v1/admin/payments/configs/${id}` : "/v1/admin/payments/configs", input, { params: p(scope) }); return data as ProviderConfig; }
export async function testPaymentConfig(scope: PaymentScope, id: string) { const { data } = await api.post(`/v1/admin/payments/configs/${id}/test`, {}, { params: p(scope) }); return data as { ok: boolean; message: string; config: ProviderConfig }; }
export async function listPaymentConfigHistory(scope: PaymentScope, id: string) { const { data } = await api.get(`/v1/admin/payments/configs/${id}/history`, { params: p(scope) }); return data.data as Array<{ id: string; action: string; changes: Record<string, unknown>; createdAt: string }>; }
export async function listPayments(scope: PaymentScope, query: Record<string, unknown> = {}) { const merged = { ...p(scope), ...query }; const clean = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== "" && v != null)); const { data } = await api.get("/v1/admin/payments", { params: clean }); return data as PaymentListResponse; }
export async function getPayment(scope: PaymentScope, id: string) { const { data } = await api.get(`/v1/admin/payments/${id}`, { params: p(scope) }); return data as PaymentSummary & { buyer: Record<string, unknown>; customer: { id: string; email: string; firstName: string; lastName: string } | null; billing: unknown;   orderFulfillmentStatus: string | null }; }
export async function reconcilePayment(scope: PaymentScope, id: string) { const { data } = await api.post(`/v1/admin/payments/${id}/reconcile`, {}, { params: p(scope) }); return data as { reconciled: boolean; result?: string; payment: PaymentSummary }; }
export async function getReconciliation(scope: PaymentScope) { const { data } = await api.get("/v1/admin/payments/reconciliation", { params: p(scope) }); return data as { payments: PaymentSummary[]; reconciliations: Array<{ id: string; paymentId: string; orderNumber: string | null; status: string; issueType: string; notes: string | null; expectedAmountCents: number | null; confirmedAmountCents: number | null; expectedCurrency: string | null; confirmedCurrency: string | null; createdAt: string }>; failedWebhooks: Array<{ id: string; provider: string; environment: string; status: string; error: string | null; receivedAt: string }> }; }
