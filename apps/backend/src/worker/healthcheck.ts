import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const maxAgeSeconds = Number(process.env.WORKER_HEALTH_MAX_AGE_SECONDS ?? "45");

async function main() {
  const heartbeat = await prisma.workerHeartbeat.findUnique({ where: { id: "worker" } });
  if (!heartbeat) process.exit(1);
  const ageSeconds = (Date.now() - heartbeat.lastSeenAt.getTime()) / 1000;
  if (!Number.isFinite(ageSeconds) || ageSeconds > maxAgeSeconds) process.exit(1);
  process.exit(0);
}

main().catch(() => process.exit(1)).finally(() => { void prisma.$disconnect(); });
