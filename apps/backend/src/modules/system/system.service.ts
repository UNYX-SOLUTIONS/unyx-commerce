import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";
import { getStorageProvider } from "../../storage/storage.provider.js";
import type { SiteScope } from "../cms/scope.js";

function redact(value: string | null | undefined): string | null {
  if (!value) return null;
  return value
    .replace(/authorization\s*[:=]\s*(?:bearer\s+)?[^\s,;]+/gi, "authorization=[REDACTED]")
    .replace(/\/\/[^:@/\s]+:[^@/\s]+@/g, "//[REDACTED]@")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/(password|passwd|secret|token|api[_-]?key|webhook[_-]?secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .slice(0, 300);
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return `${(local ?? "").slice(0, 1)}***@${domain}`;
}

export async function getWorkerDiagnostics(scope: SiteScope) {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 5 * 60_000);
  const [outboxGroups, jobGroups, reminderGroups, outboxFailed, outboxStale, jobsFailed, jobsStale, remindersDue, incidents, fulfillmentGroups] = await Promise.all([
    prisma.outboxEvent.groupBy({ by: ["status"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true } }),
    prisma.notificationJob.groupBy({ by: ["status"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true } }),
    prisma.bookingReminder.groupBy({ by: ["status"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true } }),
    prisma.outboxEvent.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "FAILED" }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, type: true, aggregateType: true, aggregateId: true, attempts: true, maxAttempts: true, lastError: true, createdAt: true } }),
    prisma.outboxEvent.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "PROCESSING", lockedAt: { lt: staleBefore } }, orderBy: { lockedAt: "asc" }, take: 20, select: { id: true, type: true, attempts: true, lockedAt: true, lockedBy: true } }),
    prisma.notificationJob.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: { in: ["FAILED", "UNCERTAIN"] } }, orderBy: { updatedAt: "desc" }, take: 20, select: { id: true, event: true, status: true, attempts: true, maxAttempts: true, lastError: true, recipientEmail: true, createdAt: true, updatedAt: true } }),
    prisma.notificationJob.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "PROCESSING", lockedAt: { lt: staleBefore } }, orderBy: { lockedAt: "asc" }, take: 20, select: { id: true, event: true, attempts: true, lockedAt: true } }),
    prisma.bookingReminder.count({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "PENDING", dueAt: { lte: now } } }),
    prisma.paymentReconciliation.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, status: "INCIDENT" }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, paymentId: true, issueType: true, status: true, notes: true, createdAt: true } }),
    prisma.digitalFulfillment.groupBy({ by: ["status"], where: { tenantId: scope.tenantId, siteId: scope.siteId }, _count: { _all: true } }),
  ]);

  const toCount = (groups: Array<{ status: string; _count: { _all: number } }>) => Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
  const staleLeaseSeconds = 5 * 60;

  return {
    generatedAt: now.toISOString(),
    leaseTimeoutSeconds: staleLeaseSeconds,
    outbox: {
      counts: toCount(outboxGroups),
      failed: outboxFailed.map((row) => ({ id: row.id, type: row.type, aggregateType: row.aggregateType, aggregateId: row.aggregateId, attempts: row.attempts, maxAttempts: row.maxAttempts, lastError: redact(row.lastError), createdAt: row.createdAt.toISOString(), updatedAt: row.createdAt.toISOString() })),
      staleLeases: outboxStale.map((row) => ({ id: row.id, type: row.type, attempts: row.attempts, lockedAt: row.lockedAt?.toISOString() ?? null, lockedBy: row.lockedBy ? redact(row.lockedBy) : null })),
    },
    notifications: {
      counts: toCount(jobGroups),
      failed: jobsFailed.map((row) => ({ id: row.id, event: row.event, status: row.status, attempts: row.attempts, maxAttempts: row.maxAttempts, lastError: redact(row.lastError), recipientEmailMasked: maskEmail(row.recipientEmail), createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() })),
      staleLeases: jobsStale.map((row) => ({ id: row.id, event: row.event, attempts: row.attempts, lockedAt: row.lockedAt?.toISOString() ?? null, lockedBy: null })),
    },
    reminders: {
      counts: toCount(reminderGroups),
      overduePending: remindersDue,
    },
    financialIncidents: {
      count: incidents.length,
      items: incidents.map((row) => ({ id: row.id, paymentId: row.paymentId, issueType: row.issueType, status: row.status, notes: redact(row.notes), createdAt: row.createdAt.toISOString() })),
    },
    digitalFulfillment: {
      counts: toCount(fulfillmentGroups),
    },
  };
}

export async function retryFailedWork(scope: SiteScope, actorId: string, input: { outboxIds?: string[]; notificationJobIds?: string[] }) {
  const outboxIds = [...new Set(input.outboxIds ?? [])].slice(0, 50);
  const jobIds = [...new Set(input.notificationJobIds ?? [])].slice(0, 50);
  if (outboxIds.length === 0 && jobIds.length === 0) throw new AppError(400, "RETRY_SELECTION_REQUIRED", "Selecciona al menos un trabajo fallido para reintentar");
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const outbox = outboxIds.length
      ? await tx.outboxEvent.updateMany({ where: { id: { in: outboxIds }, tenantId: scope.tenantId, siteId: scope.siteId, status: "FAILED" }, data: { status: "PENDING", attempts: 0, lockedAt: null, lockedBy: null, lastError: null, availableAt: now, processedAt: null } })
      : { count: 0 };
    // No se reintentan jobs UNCERTAIN para evitar correos duplicados; solo FAILED explícitos.
    const jobs = jobIds.length
      ? await tx.notificationJob.updateMany({ where: { id: { in: jobIds }, tenantId: scope.tenantId, siteId: scope.siteId, status: "FAILED" }, data: { status: "PENDING", attempts: 0, lockedAt: null, lastError: null, availableAt: now } })
      : { count: 0 };
    await tx.notificationEvent.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, type: "WORKER_RETRY_REQUESTED", aggregateId: actorId, payload: { actorId, outboxRetried: outbox.count, notificationJobsRetried: jobs.count } as Prisma.InputJsonValue } });
    return { outboxRetried: outbox.count, notificationJobsRetried: jobs.count };
  });
  return result;
}

export interface SystemAlert {
  code: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  title: string;
  detail: string;
  count: number;
}

function statusCounts(rows: Array<{ status: string; _count: { _all: number } }>) {
  return Object.fromEntries(rows.map((row) => [row.status, row._count._all]));
}

export async function getSuperAdminOverview() {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 5 * 60_000);
  const dbStarted = Date.now();
  let databaseOk = true;
  let databaseError: string | null = null;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    databaseOk = false;
    databaseError = "Base de datos no responde";
  }
  const databaseLatencyMs = Date.now() - dbStarted;
  let storageHealth: { ok: boolean; provider: string; detail?: string } = { ok: false, provider: getStorageProvider().name, detail: "No verificado" };
  try { storageHealth = await getStorageProvider().healthCheck(); } catch { storageHealth = { ok: false, provider: getStorageProvider().name, detail: "Error verificando almacenamiento" }; }

  const [
    heartbeat, tenantsCount, sitesCount, siteRows,
    outboxGroups, jobGroups, reminderGroups, fulfillmentGroups,
    outboxFailed, outboxStale, jobsFailed, jobsStale,
    overdueReminders, paymentIncidents, digitalErrors, pendingResolution,
  ] = await Promise.all([
    prisma.workerHeartbeat.findUnique({ where: { id: "worker" } }),
    prisma.tenant.count(),
    prisma.site.count(),
    prisma.site.findMany({ select: { id: true, name: true, domain: true, tenantId: true } }),
    prisma.outboxEvent.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.notificationJob.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.bookingReminder.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.digitalFulfillment.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.outboxEvent.findMany({ where: { status: "FAILED" }, orderBy: { createdAt: "desc" }, take: 25, select: { id: true, tenantId: true, siteId: true, type: true, aggregateType: true, aggregateId: true, attempts: true, maxAttempts: true, lastError: true, createdAt: true } }),
    prisma.outboxEvent.findMany({ where: { status: "PROCESSING", lockedAt: { lt: staleBefore } }, orderBy: { lockedAt: "asc" }, take: 25, select: { id: true, tenantId: true, siteId: true, type: true, attempts: true, lockedAt: true } }),
    prisma.notificationJob.findMany({ where: { status: { in: ["FAILED", "UNCERTAIN"] } }, orderBy: { updatedAt: "desc" }, take: 25, select: { id: true, tenantId: true, siteId: true, event: true, status: true, attempts: true, maxAttempts: true, lastError: true, recipientEmail: true, createdAt: true, updatedAt: true } }),
    prisma.notificationJob.findMany({ where: { status: "PROCESSING", lockedAt: { lt: staleBefore } }, orderBy: { lockedAt: "asc" }, take: 25, select: { id: true, tenantId: true, siteId: true, event: true, attempts: true, lockedAt: true } }),
    prisma.bookingReminder.count({ where: { status: "PENDING", dueAt: { lte: now } } }),
    prisma.paymentReconciliation.findMany({ where: { status: "INCIDENT" }, orderBy: { createdAt: "desc" }, take: 25, select: { id: true, tenantId: true, siteId: true, paymentId: true, issueType: true, status: true, notes: true, createdAt: true } }),
    prisma.digitalFulfillment.findMany({ where: { status: "ERROR" }, orderBy: { updatedAt: "desc" }, take: 25, select: { id: true, tenantId: true, siteId: true, orderId: true, orderItemId: true, error: true, updatedAt: true } }),
    prisma.booking.findMany({ where: { status: "PENDING_RESOLUTION" }, orderBy: { updatedAt: "desc" }, take: 25, select: { id: true, tenantId: true, siteId: true, bookingNumber: true, incidentReason: true, startsAt: true, updatedAt: true } }),
  ]);
  const siteLabels = new Map(siteRows.map((site) => [site.id, { name: site.name, domain: site.domain, tenantId: site.tenantId }]));
  const siteLabel = (siteId: string) => siteLabels.get(siteId)?.name ?? siteId;
  const tenantLabel = (tenantId: string) => siteRows.find((s) => s.tenantId === tenantId)?.name ?? tenantId;

  const workerAgeSeconds = heartbeat ? Math.max(0, Math.floor((now.getTime() - heartbeat.lastSeenAt.getTime()) / 1000)) : null;
  const workerStaleAfterSeconds = Math.max(30, Math.ceil((env.WORKER_POLL_MS * 4) / 1000));
  const workerStatus = !heartbeat ? "DOWN" : workerAgeSeconds !== null && workerAgeSeconds > workerStaleAfterSeconds ? "STALE" : "UP";
  const outboxCounts = statusCounts(outboxGroups);
  const jobCounts = statusCounts(jobGroups);
  const reminderCounts = statusCounts(reminderGroups);
  const fulfillmentCounts = statusCounts(fulfillmentGroups);
  const alerts: SystemAlert[] = [];
  if (!databaseOk) alerts.push({ code: "DATABASE_DOWN", severity: "CRITICAL", title: "Base de datos sin respuesta", detail: databaseError ?? "Healthcheck de base de datos falló", count: 1 });
  if (!storageHealth.ok) alerts.push({ code: "STORAGE_DOWN", severity: "CRITICAL", title: "Almacenamiento no disponible", detail: storageHealth.detail ?? "Proveedor de almacenamiento degradado", count: 1 });
  if (workerStatus === "DOWN") alerts.push({ code: "WORKER_DOWN", severity: "CRITICAL", title: "Worker sin latido", detail: "No existe heartbeat registrado para el worker", count: 1 });
  else if (workerStatus === "STALE") alerts.push({ code: "WORKER_STALE", severity: "WARNING", title: "Worker con latido vencido", detail: `Último latido hace ${workerAgeSeconds}s (umbral ${workerStaleAfterSeconds}s)`, count: 1 });
  if ((outboxCounts.FAILED ?? 0) > 0) alerts.push({ code: "OUTBOX_FAILED", severity: "WARNING", title: "Trabajos de outbox fallidos", detail: "Revisa la cola y reintenta trabajos FAILED propios", count: outboxCounts.FAILED ?? 0 });
  if (outboxStale.length > 0) alerts.push({ code: "OUTBOX_STALE_LEASE", severity: "WARNING", title: "Leases de outbox vencidos", detail: "Eventos bloqueados en PROCESSING más allá del umbral", count: outboxStale.length });
  const failedJobCount = (jobCounts.FAILED ?? 0) + (jobCounts.UNCERTAIN ?? 0);
  if (failedJobCount > 0) alerts.push({ code: "NOTIFICATIONS_FAILED", severity: "WARNING", title: "Notificaciones fallidas o inciertas", detail: "Los envíos UNCERTAIN no se reintentan automáticamente para evitar duplicados", count: failedJobCount });
  if (jobsStale.length > 0) alerts.push({ code: "NOTIFICATION_STALE_LEASE", severity: "WARNING", title: "Leases de notificaciones vencidos", detail: "Jobs bloqueados en PROCESSING más allá del umbral", count: jobsStale.length });
  if (overdueReminders > 0) alerts.push({ code: "REMINDERS_OVERDUE", severity: "WARNING", title: "Recordatorios vencidos pendientes", detail: "Recordatorios con vencimiento anterior al momento actual", count: overdueReminders });
  if (paymentIncidents.length > 0) alerts.push({ code: "PAYMENT_INCIDENTS", severity: "CRITICAL", title: "Incidencias de pago abiertas", detail: "Pagos con conciliación en estado INCIDENT requieren revisión", count: paymentIncidents.length });
  if ((fulfillmentCounts.ERROR ?? 0) > 0 || digitalErrors.length > 0) alerts.push({ code: "DIGITAL_FULFILLMENT_ERRORS", severity: "WARNING", title: "Errores de entrega digital", detail: "Pedidos digitales con fulfillment en ERROR", count: Math.max(fulfillmentCounts.ERROR ?? 0, digitalErrors.length) });
  if (pendingResolution.length > 0) alerts.push({ code: "BOOKINGS_PENDING_RESOLUTION", severity: "WARNING", title: "Reservas pendientes de resolución", detail: "Reservas con pagos tardíos/conflictos requieren acción administrativa", count: pendingResolution.length });

  return {
    generatedAt: now.toISOString(),
    environment: {
      appEnv: env.APP_ENV,
      nodeEnv: env.NODE_ENV,
      version: process.env.APP_VERSION ?? "0.1.0",
      timezone: env.TZ ?? process.env.TZ ?? "UTC",
      uptimeSeconds: Math.floor(process.uptime()),
      domains: {
        adminConfigured: Boolean(env.ADMIN_DOMAIN),
        apiDomain: env.API_DOMAIN || null,
        storefrontDomain: env.STOREFRONT_DOMAIN || null,
        storefrontAllowedOriginsCount: env.STOREFRONT_ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean).length,
      },
      integrations: {
        paymentsSandboxEnabled: env.PAYMENTS_SANDBOX_ENABLED,
        notificationsSandboxEnabled: env.NOTIFICATIONS_SANDBOX_ENABLED,
        storageProvider: env.STORAGE_PROVIDER,
      },
    },
    database: { status: databaseOk ? "up" : "down", latencyMs: databaseLatencyMs },
    storage: { ...storageHealth, ...getStorageProvider().describe() },
    worker: {
      status: workerStatus,
      lastSeenAt: heartbeat?.lastSeenAt.toISOString() ?? null,
      ageSeconds: workerAgeSeconds,
      staleAfterSeconds: workerStaleAfterSeconds,
      instance: heartbeat?.instance ?? null,
      startedAt: heartbeat?.startedAt.toISOString() ?? null,
      lastCycle: (heartbeat?.metadata as { lastCycle?: unknown } | null)?.lastCycle ?? null,
    },
    totals: { tenants: tenantsCount, sites: sitesCount },
    queues: {
      outbox: { counts: outboxCounts, staleLeases: outboxStale.map((row) => ({ id: row.id, tenantId: row.tenantId, siteName: siteLabel(row.siteId), tenantName: tenantLabel(row.tenantId), type: row.type, attempts: row.attempts, lockedAt: row.lockedAt?.toISOString() ?? null })), failed: outboxFailed.map((row) => ({ id: row.id, tenantId: row.tenantId, siteName: siteLabel(row.siteId), tenantName: tenantLabel(row.tenantId), type: row.type, aggregateType: row.aggregateType, aggregateId: row.aggregateId, attempts: row.attempts, maxAttempts: row.maxAttempts, lastError: redact(row.lastError), createdAt: row.createdAt.toISOString() })) },
      notifications: { counts: jobCounts, staleLeases: jobsStale.map((row) => ({ id: row.id, tenantId: row.tenantId, siteName: siteLabel(row.siteId), tenantName: tenantLabel(row.tenantId), event: row.event, attempts: row.attempts, lockedAt: row.lockedAt?.toISOString() ?? null })), failed: jobsFailed.map((row) => ({ id: row.id, tenantId: row.tenantId, siteName: siteLabel(row.siteId), tenantName: tenantLabel(row.tenantId), event: row.event, status: row.status, attempts: row.attempts, maxAttempts: row.maxAttempts, lastError: redact(row.lastError), recipientEmailMasked: maskEmail(row.recipientEmail), createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() })) },
      reminders: { counts: reminderCounts, overduePending: overdueReminders },
      digitalFulfillment: { counts: fulfillmentCounts, errors: digitalErrors.map((row) => ({ id: row.id, tenantId: row.tenantId, siteName: siteLabel(row.siteId), tenantName: tenantLabel(row.tenantId), orderId: row.orderId, orderItemId: row.orderItemId, error: redact(row.error), updatedAt: row.updatedAt.toISOString() })) },
      paymentIncidents: { count: paymentIncidents.length, items: paymentIncidents.map((row) => ({ id: row.id, tenantId: row.tenantId, siteName: siteLabel(row.siteId), tenantName: tenantLabel(row.tenantId), paymentId: row.paymentId, issueType: row.issueType, status: row.status, notes: redact(row.notes), createdAt: row.createdAt.toISOString() })) },
      bookingsPendingResolution: { count: pendingResolution.length, items: pendingResolution.map((row) => ({ id: row.id, tenantId: row.tenantId, siteName: siteLabel(row.siteId), tenantName: tenantLabel(row.tenantId), bookingNumber: row.bookingNumber, incidentReason: redact(row.incidentReason), startsAt: row.startsAt.toISOString(), updatedAt: row.updatedAt.toISOString() })) },
    },
    alerts,
  };
}

export async function retryFailedWorkGlobal(actorId: string, input: { outboxIds?: string[]; notificationJobIds?: string[] }) {
  const outboxIds = [...new Set(input.outboxIds ?? [])].slice(0, 100);
  const jobIds = [...new Set(input.notificationJobIds ?? [])].slice(0, 100);
  if (outboxIds.length === 0 && jobIds.length === 0) throw new AppError(400, "RETRY_SELECTION_REQUIRED", "Selecciona al menos un trabajo fallido para reintentar");
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const outboxRows = outboxIds.length ? await tx.outboxEvent.findMany({ where: { id: { in: outboxIds }, status: "FAILED" }, select: { id: true, tenantId: true, siteId: true } }) : [];
    const jobRows = jobIds.length ? await tx.notificationJob.findMany({ where: { id: { in: jobIds }, status: "FAILED" }, select: { id: true, tenantId: true, siteId: true } }) : [];
    const outbox = outboxRows.length
      ? await tx.outboxEvent.updateMany({ where: { id: { in: outboxRows.map((r) => r.id) }, status: "FAILED" }, data: { status: "PENDING", attempts: 0, lockedAt: null, lockedBy: null, lastError: null, availableAt: now, processedAt: null } })
      : { count: 0 };
    const jobs = jobRows.length
      ? await tx.notificationJob.updateMany({ where: { id: { in: jobRows.map((r) => r.id) }, status: "FAILED" }, data: { status: "PENDING", attempts: 0, lockedAt: null, lastError: null, availableAt: now } })
      : { count: 0 };
    const scopes = new Map<string, { tenantId: string; siteId: string }>();
    for (const row of [...outboxRows, ...jobRows]) scopes.set(`${row.tenantId}:${row.siteId}`, { tenantId: row.tenantId, siteId: row.siteId });
    for (const scope of scopes.values()) {
      await tx.notificationEvent.create({ data: { tenantId: scope.tenantId, siteId: scope.siteId, type: "WORKER_RETRY_REQUESTED", aggregateId: actorId, payload: { actorId, scope: "GLOBAL", outboxIds: outboxRows.filter((r) => r.tenantId === scope.tenantId && r.siteId === scope.siteId).map((r) => r.id), notificationJobIds: jobRows.filter((r) => r.tenantId === scope.tenantId && r.siteId === scope.siteId).map((r) => r.id) } as Prisma.InputJsonValue } });
    }
    return { outboxRetried: outbox.count, notificationJobsRetried: jobs.count, affectedScopes: scopes.size };
  });
}
