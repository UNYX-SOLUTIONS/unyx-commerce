-- Phase 9B: aprovisionamiento multitenant, módulos por sitio, administradores y credenciales Storefront
-- Requiere respaldo previo en VPS. Conserva datos existentes y añade defaults compatibles.

-- AlterEnum
ALTER TYPE "SiteStatus" ADD VALUE 'SUSPENDED';

-- AlterTable
ALTER TABLE "AdminAuditLog" ADD COLUMN "actorUserId" TEXT,
ADD COLUMN "siteId" TEXT,
ADD COLUMN "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Site" ADD COLUMN "allowedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD',
ADD COLUMN "environment" TEXT NOT NULL DEFAULT 'STAGING';

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN "contactPhone" TEXT,
ADD COLUMN "country" TEXT NOT NULL DEFAULT 'EC',
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD',
ADD COLUMN "legalName" TEXT,
ADD COLUMN "taxId" TEXT,
ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'America/Guayaquil';

-- CreateTable
CREATE TABLE "AdminAccessToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdminAccessToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteModuleConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "profile" TEXT NOT NULL DEFAULT 'INFORMATIONAL',
    "cmsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "catalogEnabled" BOOLEAN NOT NULL DEFAULT false,
    "digitalProductsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "physicalProductsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "servicesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "bookingsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "paymentsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "notificationsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "buyerManagementEnabled" BOOLEAN NOT NULL DEFAULT false,
    "digitalDeliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteModuleConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorefrontCredential" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyPrefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "allowedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StorefrontCredential_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminAccessToken_tokenHash_key" ON "AdminAccessToken"("tokenHash");
CREATE INDEX "AdminAccessToken_userId_purpose_createdAt_idx" ON "AdminAccessToken"("userId", "purpose", "createdAt");
CREATE INDEX "AdminAccessToken_expiresAt_idx" ON "AdminAccessToken"("expiresAt");
CREATE UNIQUE INDEX "SiteModuleConfig_siteId_key" ON "SiteModuleConfig"("siteId");
CREATE INDEX "SiteModuleConfig_tenantId_siteId_idx" ON "SiteModuleConfig"("tenantId", "siteId");
CREATE UNIQUE INDEX "StorefrontCredential_keyHash_key" ON "StorefrontCredential"("keyHash");
CREATE INDEX "StorefrontCredential_tenantId_siteId_status_idx" ON "StorefrontCredential"("tenantId", "siteId", "status");
CREATE INDEX "StorefrontCredential_keyPrefix_idx" ON "StorefrontCredential"("keyPrefix");
CREATE INDEX "AdminAuditLog_tenantId_createdAt_idx" ON "AdminAuditLog"("tenantId", "createdAt");
CREATE INDEX "AdminAuditLog_siteId_createdAt_idx" ON "AdminAuditLog"("siteId", "createdAt");
CREATE UNIQUE INDEX "Site_domain_key" ON "Site"("domain");

-- AddForeignKey
ALTER TABLE "AdminAccessToken" ADD CONSTRAINT "AdminAccessToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SiteModuleConfig" ADD CONSTRAINT "SiteModuleConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SiteModuleConfig" ADD CONSTRAINT "SiteModuleConfig_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StorefrontCredential" ADD CONSTRAINT "StorefrontCredential_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StorefrontCredential" ADD CONSTRAINT "StorefrontCredential_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
