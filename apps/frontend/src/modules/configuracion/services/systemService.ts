import { api } from "@/config/api";

export interface WorkerDiagnostics {
  generatedAt: string;
  leaseTimeoutSeconds: number;
  outbox: {
    counts: Record<string, number>;
    failed: Array<{ id: string; type: string; aggregateType: string; aggregateId: string; attempts: number; maxAttempts: number; lastError: string | null; createdAt: string; updatedAt: string }>;
    staleLeases: Array<{ id: string; type: string; attempts: number; lockedAt: string | null; lockedBy: string | null }>;
  };
  notifications: {
    counts: Record<string, number>;
    failed: Array<{ id: string; event: string; status: string; attempts: number; maxAttempts: number; lastError: string | null; recipientEmailMasked: string; createdAt: string; updatedAt: string }>;
    staleLeases: Array<{ id: string; event: string; attempts: number; lockedAt: string | null; lockedBy: string | null }>;
  };
  reminders: { counts: Record<string, number>; overduePending: number };
  financialIncidents: { count: number; items: Array<{ id: string; paymentId: string; issueType: string; status: string; notes: string | null; createdAt: string }> };
  digitalFulfillment: { counts: Record<string, number> };
}

export async function getWorkerDiagnostics(scope: { tenantId: string; siteId: string }) {
  const { data } = await api.get("/v1/admin/system/worker-diagnostics", { params: { siteId: scope.siteId, tenantId: scope.tenantId } });
  return data as WorkerDiagnostics;
}

export async function retryFailedWork(scope: { tenantId: string; siteId: string }, input: { outboxIds?: string[]; notificationJobIds?: string[] }) {
  const { data } = await api.post("/v1/admin/system/worker/retry", input, { params: { siteId: scope.siteId, tenantId: scope.tenantId } });
  return data as { outboxRetried: number; notificationJobsRetried: number };
}

export interface SystemAlert {
  code: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  title: string;
  detail: string;
  count: number;
}

export interface SuperAdminOverview {
  generatedAt: string;
  environment: {
    appEnv: string;
    nodeEnv: string;
    version: string;
    timezone: string;
    uptimeSeconds: number;
    domains: { adminConfigured: boolean; apiDomain: string | null; storefrontDomain: string | null; storefrontAllowedOriginsCount: number };
    integrations: { paymentsSandboxEnabled: boolean; notificationsSandboxEnabled: boolean; storageProvider: string };
  };
  database: { status: string; latencyMs: number };
  storage: { ok: boolean; provider: string; detail?: string; [key: string]: unknown };
  worker: { status: string; lastSeenAt: string | null; ageSeconds: number | null; staleAfterSeconds: number; instance: string | null; startedAt: string | null; lastCycle: unknown };
  totals: { tenants: number; sites: number };
  queues: {
    outbox: { counts: Record<string, number>; staleLeases: Array<{ id: string; tenantName: string; siteName: string; type: string; attempts: number; lockedAt: string | null }>; failed: Array<{ id: string; tenantName: string; siteName: string; type: string; aggregateType: string; aggregateId: string; attempts: number; maxAttempts: number; lastError: string | null; createdAt: string }> };
    notifications: { counts: Record<string, number>; staleLeases: Array<{ id: string; tenantName: string; siteName: string; event: string; attempts: number; lockedAt: string | null }>; failed: Array<{ id: string; tenantName: string; siteName: string; event: string; status: string; attempts: number; maxAttempts: number; lastError: string | null; recipientEmailMasked: string; createdAt: string; updatedAt: string }> };
    reminders: { counts: Record<string, number>; overduePending: number };
    digitalFulfillment: { counts: Record<string, number>; errors: Array<{ id: string; tenantName: string; siteName: string; orderId: string; orderItemId: string; error: string | null; updatedAt: string }> };
    paymentIncidents: { count: number; items: Array<{ id: string; tenantName: string; siteName: string; paymentId: string; issueType: string; status: string; notes: string | null; createdAt: string }> };
    bookingsPendingResolution: { count: number; items: Array<{ id: string; tenantName: string; siteName: string; bookingNumber: string; incidentReason: string | null; startsAt: string; updatedAt: string }> };
  };
  alerts: SystemAlert[];
}

export async function getSuperAdminOverview() {
  const { data } = await api.get("/v1/admin/system/overview");
  return data as SuperAdminOverview;
}

export async function retryFailedWorkGlobal(input: { outboxIds?: string[]; notificationJobIds?: string[] }) {
  const { data } = await api.post("/v1/admin/system/worker/retry-global", input);
  return data as { outboxRetried: number; notificationJobsRetried: number; affectedScopes: number };
}
