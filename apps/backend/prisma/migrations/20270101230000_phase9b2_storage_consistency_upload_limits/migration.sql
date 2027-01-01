-- Fase 9B.2: límites de carga por sitio y operaciones de eliminación recuperables de Storage.
ALTER TABLE "StorageConfiguration" ADD COLUMN "mediaMaxUploadMb" INTEGER;
ALTER TABLE "StorageConfiguration" ADD COLUMN "digitalMaxUploadMb" INTEGER;

CREATE TABLE "StorageDeletionJob" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "visibility" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "remoteId" TEXT,
  "state" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "lastErrorCode" TEXT,
  "correlationId" TEXT,
  "requestedById" TEXT,
  "metadata" JSONB,
  "remoteDeletedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StorageDeletionJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StorageDeletionJob_tenantId_siteId_state_idx" ON "StorageDeletionJob"("tenantId", "siteId", "state");
CREATE INDEX "StorageDeletionJob_tenantId_siteId_entityType_entityId_idx" ON "StorageDeletionJob"("tenantId", "siteId", "entityType", "entityId");
CREATE INDEX "StorageDeletionJob_tenantId_siteId_objectKey_idx" ON "StorageDeletionJob"("tenantId", "siteId", "objectKey");
