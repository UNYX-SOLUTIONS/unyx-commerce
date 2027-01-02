-- Fase 10D: sesiones de checkout previas al pedido y soporte Datafast.
-- Migración aditiva/compatible: no elimina ni modifica datos históricos de pagos/pedidos.

CREATE TYPE "CheckoutSessionStatus" AS ENUM (
  'PAYMENT_PENDING',
  'PROCESSING',
  'APPROVED',
  'REJECTED',
  'FAILED',
  'EXPIRED',
  'ABANDONED',
  'NEEDS_RECONCILIATION'
);

CREATE TABLE "CheckoutSession" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "status" "CheckoutSessionStatus" NOT NULL DEFAULT 'PAYMENT_PENDING',
  "provider" TEXT NOT NULL,
  "environment" "PaymentEnvironment" NOT NULL,
  "providerConfigId" TEXT,
  "publicTokenHash" TEXT NOT NULL,
  "cartId" TEXT,
  "customerId" TEXT,
  "buyer" JSONB NOT NULL,
  "billing" JSONB NOT NULL,
  "termsVersion" TEXT NOT NULL,
  "termsAcceptedAt" TIMESTAMP(3) NOT NULL,
  "currency" TEXT NOT NULL,
  "subtotalCents" INTEGER NOT NULL,
  "discountCents" INTEGER NOT NULL DEFAULT 0,
  "taxCents" INTEGER NOT NULL,
  "base0Cents" INTEGER NOT NULL,
  "baseImpCents" INTEGER NOT NULL,
  "ivaCents" INTEGER NOT NULL,
  "totalCents" INTEGER NOT NULL,
  "itemCount" INTEGER NOT NULL,
  "items" JSONB NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "orderId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CheckoutSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CheckoutSessionHistory" (
  "id" TEXT NOT NULL,
  "checkoutSessionId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "siteId" TEXT NOT NULL,
  "fromStatus" "CheckoutSessionStatus",
  "toStatus" "CheckoutSessionStatus" NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CheckoutSessionHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CheckoutSession_publicTokenHash_key" ON "CheckoutSession"("publicTokenHash");
CREATE UNIQUE INDEX "CheckoutSession_orderId_key" ON "CheckoutSession"("orderId");
CREATE UNIQUE INDEX "CheckoutSession_siteId_idempotencyKey_key" ON "CheckoutSession"("siteId", "idempotencyKey");
CREATE INDEX "CheckoutSession_tenantId_siteId_status_idx" ON "CheckoutSession"("tenantId", "siteId", "status");
CREATE INDEX "CheckoutSession_tenantId_siteId_createdAt_idx" ON "CheckoutSession"("tenantId", "siteId", "createdAt");
CREATE INDEX "CheckoutSessionHistory_checkoutSessionId_idx" ON "CheckoutSessionHistory"("checkoutSessionId");

ALTER TABLE "CheckoutSessionHistory" ADD CONSTRAINT "CheckoutSessionHistory_checkoutSessionId_fkey"
  FOREIGN KEY ("checkoutSessionId") REFERENCES "CheckoutSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Pagos y eventos previos al pedido: orderId pasa a opcional (históricos conservan su orderId).
ALTER TABLE "Payment" ADD COLUMN "checkoutSessionId" TEXT;
ALTER TABLE "Payment" ALTER COLUMN "orderId" DROP NOT NULL;
ALTER TABLE "PaymentEvent" ALTER COLUMN "orderId" DROP NOT NULL;

CREATE INDEX "Payment_checkoutSessionId_idx" ON "Payment"("checkoutSessionId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_checkoutSessionId_fkey"
  FOREIGN KEY ("checkoutSessionId") REFERENCES "CheckoutSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
