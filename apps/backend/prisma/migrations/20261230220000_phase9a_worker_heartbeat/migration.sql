-- Fase 9A: latido del worker para monitoreo superadmin.
CREATE TABLE "WorkerHeartbeat" (
  "id" TEXT NOT NULL,
  "instance" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL,
  "metadata" JSONB,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WorkerHeartbeat_pkey" PRIMARY KEY ("id")
);
