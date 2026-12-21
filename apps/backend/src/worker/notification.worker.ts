import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { logger } from "../utils/logger.js";
import { processNotificationJobs, processOutboxEvents } from "../modules/notifications/notifications.service.js";

let stopping = false;
let timer: NodeJS.Timeout | null = null;
async function tick() {
  if (stopping) return;
  try {
    const events = await processOutboxEvents(10);
    const notifications = await processNotificationJobs(10);
    if (events || notifications) logger.info({ events, notifications }, "worker: eventos/notificaciones procesados");
  } catch (error) {
    logger.error({ err: error }, "worker: error en ciclo");
  }
  if (!stopping) timer = setTimeout(() => void tick(), env.WORKER_POLL_MS);
}
export async function runWorkerOnce() { await processOutboxEvents(25); await processNotificationJobs(25); }
if (process.argv[1] && /notification\.worker/.test(process.argv[1])) {
  logger.info({ pollMs: env.WORKER_POLL_MS, sandbox: env.NOTIFICATIONS_SANDBOX_ENABLED }, "worker de eventos y notificaciones iniciado");
  void tick();
  void prisma.$queryRaw`SELECT 1`.catch(() => undefined);
  const shutdown = async () => { stopping = true; if (timer) clearTimeout(timer); await prisma.$disconnect(); process.exit(0); };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}
