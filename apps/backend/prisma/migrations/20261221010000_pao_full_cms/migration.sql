-- Fase CMS completo Pao: SEO por página, identidad visual ampliada y contenidos globales versionados
ALTER TABLE "Page" ADD COLUMN "seo" JSONB;

ALTER TABLE "Theme" ADD COLUMN "backgroundColor" TEXT NOT NULL DEFAULT '#f6f2eb';
ALTER TABLE "Theme" ADD COLUMN "textColor" TEXT NOT NULL DEFAULT '#282322';
ALTER TABLE "Theme" ADD COLUMN "mutedTextColor" TEXT NOT NULL DEFAULT '#524342';
ALTER TABLE "Theme" ADD COLUMN "draftData" JSONB;
ALTER TABLE "Theme" ALTER COLUMN "secondaryColor" SET DEFAULT '#F5ECC7';

CREATE TABLE "ThemeRevision" (
  "id" TEXT NOT NULL,
  "themeId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "data" JSONB NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ThemeRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ThemeRevision_themeId_version_key" ON "ThemeRevision"("themeId", "version");
CREATE INDEX "ThemeRevision_tenantId_siteId_idx" ON "ThemeRevision"("tenantId", "siteId");
ALTER TABLE "ThemeRevision" ADD CONSTRAINT "ThemeRevision_themeId_fkey" FOREIGN KEY ("themeId") REFERENCES "Theme"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ThemeRevision" ADD CONSTRAINT "ThemeRevision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ThemeRevision" ADD CONSTRAINT "ThemeRevision_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ThemeRevision" ADD CONSTRAINT "ThemeRevision_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "GlobalContent" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "draftRevisionId" TEXT,
  "publishedRevisionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GlobalContent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GlobalContent_draftRevisionId_key" ON "GlobalContent"("draftRevisionId");
CREATE UNIQUE INDEX "GlobalContent_publishedRevisionId_key" ON "GlobalContent"("publishedRevisionId");
CREATE UNIQUE INDEX "GlobalContent_siteId_key_key" ON "GlobalContent"("siteId", "key");
CREATE INDEX "GlobalContent_tenantId_siteId_idx" ON "GlobalContent"("tenantId", "siteId");
ALTER TABLE "GlobalContent" ADD CONSTRAINT "GlobalContent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GlobalContent" ADD CONSTRAINT "GlobalContent_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GlobalContentRevision" (
  "id" TEXT NOT NULL,
  "globalContentId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "data" JSONB NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GlobalContentRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GlobalContentRevision_globalContentId_version_key" ON "GlobalContentRevision"("globalContentId", "version");
CREATE INDEX "GlobalContentRevision_tenantId_siteId_idx" ON "GlobalContentRevision"("tenantId", "siteId");
ALTER TABLE "GlobalContentRevision" ADD CONSTRAINT "GlobalContentRevision_globalContentId_fkey" FOREIGN KEY ("globalContentId") REFERENCES "GlobalContent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GlobalContentRevision" ADD CONSTRAINT "GlobalContentRevision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GlobalContentRevision" ADD CONSTRAINT "GlobalContentRevision_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GlobalContentRevision" ADD CONSTRAINT "GlobalContentRevision_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "GlobalContent" ADD CONSTRAINT "GlobalContent_draftRevisionId_fkey" FOREIGN KEY ("draftRevisionId") REFERENCES "GlobalContentRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "GlobalContent" ADD CONSTRAINT "GlobalContent_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "GlobalContentRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;
