import { api } from "@/config/api";
export interface Scope { tenantId: string; siteId: string }
const p = (s: Scope) => ({ siteId: s.siteId, tenantId: s.tenantId });

export interface CustomerRow { id: string; firstName: string; lastName: string; email: string; phone: string | null; accountStatus: string; marketingOptIn: boolean; createdAt: string; lastActivityAt: string | null; ordersCount: number; totalPaidCents: number }
export interface CustomerListResponse { data: CustomerRow[]; total: number; page: number; pageSize: number; stats: { total: number; newCustomers: number; withOrders: number; recurring: number } }
export interface CustomerDetail { id: string; firstName: string; lastName: string; email: string; phone: string | null; country: string | null; accountStatus: string; marketingOptIn: boolean; createdAt: string; lastActivityAt: string | null; totalPaidCents: number; orders: OrderPublic[]; activity: Array<{ orderNumber: string; toStatus: string; note: string | null; createdAt: string }> }
export interface OrderPublic { id: string; orderNumber: string; status: string; paymentStatus: string; fulfillmentStatus: string; currency: string; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number; buyer: { firstName: string; lastName: string; email: string }; createdAt: string; items: Array<{ id: string; productName: string; sku: string | null; productType: string; quantity: number; unitPriceCents: number; totalCents: number }> }
export interface OrderRow { id: string; orderNumber: string; createdAt: string; customer: { email: string; name: string }; itemCount: number; totalCents: number; currency: string; status: string; paymentStatus: string; fulfillmentStatus: string }
export interface OrderListResponse { data: OrderRow[]; total: number; page: number; pageSize: number; stats: { total: number; PENDING_PAYMENT: number; CONFIRMED: number; PROCESSING: number; COMPLETED: number; CANCELLED: number; totalPaidCents: number } }
export interface OrderDetail extends Omit<OrderPublic, "items"> { buyer: Record<string, unknown> & { firstName: string; lastName: string; email: string; phone?: string }; billing: unknown; marketingOptIn: boolean; termsVersion: string; termsAcceptedAt: string; adminNotes: string | null; paymentProvider: string | null; paymentReference: string | null; cancelledAt: string | null; customer: { id: string; email: string; firstName: string; lastName: string; phone: string | null } | null; items: Array<{ id: string; productId: string; variantId: string | null; productName: string; sku: string | null; productType: string; imageUrl: string | null; quantity: number; unitPriceCents: number; subtotalCents: number; taxCents: number; totalCents: number; currency: string; digitalAssetId: string | null; digitalAssetVersion: number | null }>; history: Array<{ id: string; fromStatus: string | null; toStatus: string | null; paymentFrom: string | null; paymentTo: string | null; note: string | null; createdAt: string }>; events: Array<{ id: string; type: string; payload: unknown; createdAt: string }> }

export async function listCustomers(scope: Scope, query: Record<string, unknown> = {}) {
  const merged = { ...p(scope), ...query };
  const clean = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== "" && v !== null && v !== undefined));
  const { data } = await api.get("/v1/admin/commerce/customers", { params: clean });
  return data as CustomerListResponse;
}
export async function getCustomer(scope: Scope, id: string) {
  const { data } = await api.get(`/v1/admin/commerce/customers/${id}`, { params: p(scope) });
  return data as CustomerDetail;
}
export async function listOrders(scope: Scope, query: Record<string, unknown> = {}) {
  const merged = { ...p(scope), ...query };
  const clean = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== "" && v !== null && v !== undefined));
  const { data } = await api.get("/v1/admin/commerce/orders", { params: clean });
  return data as OrderListResponse;
}
export async function getOrder(scope: Scope, id: string) {
  const { data } = await api.get(`/v1/admin/commerce/orders/${id}`, { params: p(scope) });
  return data as OrderDetail;
}
export interface DigitalFulfillmentRow { orderItemId: string; productName: string; assetVersion: number | null; fulfillmentStatus: string; emailStatus: string; enabledAt: string | null; accessExpiresAt: string | null; grantStatus: string; environment: string; maxDownloads: number | null; downloadsUsed: number; lastDownloadAt: string | null; activeTokens: number; error: string | null; grantId: string | null; logs: Array<{ id: string; status: string; reason: string | null; bytes: number | null; createdAt: string }> }
export async function getOrderFulfillment(scope: Scope, orderId: string) { const { data } = await api.get(`/v1/admin/commerce/orders/${orderId}/fulfillment`, { params: p(scope) }); return data.data as DigitalFulfillmentRow[]; }
export async function resendFulfillment(scope: Scope, orderId: string, grantId: string, generateNewLinks: boolean) { const { data } = await api.post(`/v1/admin/commerce/orders/${orderId}/fulfillment/${grantId}/resend`, { generateNewLinks }, { params: p(scope) }); return data as { ok: boolean; message: string }; }
export async function revokeFulfillment(scope: Scope, orderId: string, grantId: string, reason: string) { const { data } = await api.post(`/v1/admin/commerce/orders/${orderId}/fulfillment/${grantId}/revoke`, { reason }, { params: p(scope) }); return data as { ok: boolean }; }
export async function cancelOrder(scope: Scope, id: string, note?: string) {
  const { data } = await api.post(`/v1/admin/commerce/orders/${id}/cancel`, { note }, { params: p(scope) });
  return data as { id: string; status: string };
}
