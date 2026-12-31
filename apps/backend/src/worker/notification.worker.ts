import { hostname } from "node:os";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { logger } from "../utils/logger.js";
import { processNotificationJobs, processOutboxEvents } from "../modules/notifications/notifications.service.js";
import { processBookingMaintenance } from "../modules/bookings/bookings.workflow.service.js";

let stopping = false;
let timer: NodeJS.Timeout | null = null;
const startedAt = new Date();
const instance = `${hostname()}:${process.pid}`;

async function writeHeartbeat(metadata: Record<string, unknown> = {}) {
  try {
    await prisma.workerHeartbeat.upsert({
      where: { id: "worker" },
      update: { instance, lastSeenAt: new Date(), metadata: { environment: env.APP_ENV, pollMs: env.WORKER_POLL_MS, ...metadata } as object },
      create: { id: "worker", instance, startedAt, lastSeenAt: new Date(), metadata: { environment: env.APP_ENV, pollMs: env.WORKER_POLL_MS, ...metadata } as object },
    });
  } catch (error) {
    logger.warn({ err: error }, "worker: no fue posible actualizar heartbeat");
  }
}

async function tick() {
  if (stopping) return;
  try {
    const bookings = await processBookingMaintenance();
    const events = await processOutboxEvents(10);
    const notifications = await processNotificationJobs(10);
    await writeHeartbeat({ lastCycle: { events, notifications, bookings } });
    if (events || notifications || bookings.expiredHolds || bookings.expiredBookings || bookings.remindersQueued) logger.info({ events, notifications, bookings }, "worker: eventos/notificaciones/reservas procesados");
  } catch (error) {
    logger.error({ err: error }, "worker: error en ciclo");
    await writeHeartbeat({ lastErrorAt: new Date().toISOString() });
  }
  if (!stopping) timer = setTimeout(() => void tick(), env.WORKER_POLL_MS);
}
export async function runWorkerOnce() {
  const bookings = await processBookingMaintenance();
  const events = await processOutboxEvents(25);
  const notifications = await processNotificationJobs(25);
  await writeHeartbeat({ lastCycle: { events, notifications, bookings } });
  return bookings;
}
if (process.argv[1] && /notification\.worker/.test(process.argv[1])) {
  logger.info({ pollMs: env.WORKER_POLL_MS, sandbox: env.NOTIFICATIONS_SANDBOX_ENABLED, appEnv: env.APP_ENV }, "worker de eventos y notificaciones iniciado");
  void writeHeartbeat({ state: "STARTING" });
  void tick();
  void prisma.$queryRaw`SELECT 1`.catch(() => undefined);
  const shutdown = async () => { stopping = true; if (timer) clearTimeout(timer); await prisma.$disconnect(); process.exit(0); };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}
