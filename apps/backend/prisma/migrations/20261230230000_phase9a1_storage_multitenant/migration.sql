-- Fase 9A.1: configuración de almacenamiento por tenant/sitio y referencias a objetos remotos.
CREATE TABLE "StorageConfiguration" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'local',
  "privateProvider" TEXT,
  "projectId" TEXT,
  "projectName" TEXT,
  "credentialsCiphertext" TEXT,
  "lastCheckedAt" TIMESTAMP(3),
  "lastCheckStatus" TEXT,
  "lastCheckMessage" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StorageConfiguration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StorageConfiguration_siteId_key" ON "StorageConfiguration"("siteId");
CREATE INDEX "StorageConfiguration_tenantId_siteId_idx" ON "StorageConfiguration"("tenantId", "siteId");
ALTER TABLE "StorageConfiguration" ADD CONSTRAINT "StorageConfiguration_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StorageConfiguration" ADD CONSTRAINT "StorageConfiguration_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "StorageObject" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "visibility" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "remoteId" TEXT,
  "originalName" TEXT,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "checksum" TEXT NOT NULL,
  "sourceProvider" TEXT,
  "migrationBatchId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StorageObject_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StorageObject_tenantId_siteId_visibility_key_key" ON "StorageObject"("tenantId", "siteId", "visibility", "key");
CREATE INDEX "StorageObject_tenantId_siteId_provider_visibility_idx" ON "StorageObject"("tenantId", "siteId", "provider", "visibility");
CREATE INDEX "StorageObject_migrationBatchId_idx" ON "StorageObject"("migrationBatchId");
ALTER TABLE "StorageObject" ADD CONSTRAINT "StorageObject_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StorageObject" ADD CONSTRAINT "StorageObject_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
