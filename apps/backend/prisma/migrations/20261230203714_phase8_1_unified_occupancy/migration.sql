-- CreateTable
CREATE TABLE "BookingOccupancy" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "bookingId" TEXT,
    "holdId" TEXT,
    "occupancyStartAt" TIMESTAMP(3) NOT NULL,
    "occupancyEndAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingOccupancy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingOccupancy_bookingId_key" ON "BookingOccupancy"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingOccupancy_holdId_key" ON "BookingOccupancy"("holdId");

-- CreateIndex
CREATE INDEX "BookingOccupancy_tenantId_siteId_idx" ON "BookingOccupancy"("tenantId", "siteId");

-- CreateIndex
CREATE INDEX "BookingOccupancy_resourceId_occupancyStartAt_occupancyEndAt_idx" ON "BookingOccupancy"("resourceId", "occupancyStartAt", "occupancyEndAt");

-- AddForeignKey
ALTER TABLE "BookingOccupancy" ADD CONSTRAINT "BookingOccupancy_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "BookingResource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingOccupancy" ADD CONSTRAINT "BookingOccupancy_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingOccupancy" ADD CONSTRAINT "BookingOccupancy_holdId_fkey" FOREIGN KEY ("holdId") REFERENCES "BookingHold"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Fase 8.1: ocupación efectiva unificada entre Booking y BookingHold.
-- Backfill de reservas activas y holds activos vigentes (sin solapamientos existentes).
INSERT INTO "BookingOccupancy" ("id", "tenantId", "siteId", "resourceId", "bookingId", "occupancyStartAt", "occupancyEndAt", "createdAt", "updatedAt")
SELECT 'occ_b_' || "id", "tenantId", "siteId", "resourceId", "id", "occupancyStartAt", "occupancyEndAt", NOW(), NOW()
FROM "Booking"
WHERE "status" IN ('PENDING_PAYMENT', 'CONFIRMED', 'RESCHEDULED');

INSERT INTO "BookingOccupancy" ("id", "tenantId", "siteId", "resourceId", "holdId", "occupancyStartAt", "occupancyEndAt", "createdAt", "updatedAt")
SELECT 'occ_h_' || "id", "tenantId", "siteId", "resourceId", "id", "occupancyStartAt", "occupancyEndAt", NOW(), NOW()
FROM "BookingHold"
WHERE "status" = 'ACTIVE' AND "expiresAt" > NOW();

ALTER TABLE "BookingOccupancy"
  ADD CONSTRAINT "BookingOccupancy_exactly_one_owner"
  CHECK (((CASE WHEN "bookingId" IS NOT NULL THEN 1 ELSE 0 END) + (CASE WHEN "holdId" IS NOT NULL THEN 1 ELSE 0 END)) = 1);

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "BookingOccupancy"
  ADD CONSTRAINT "BookingOccupancy_resource_no_overlap"
  EXCLUDE USING gist (
    "resourceId" WITH =,
    tsrange("occupancyStartAt", "occupancyEndAt", '[)') WITH &&
  );

-- Triggers que mantienen la ocupación unificada ante cualquier alta/cambio de estado
-- de Booking o BookingHold, incluso si otra ruta de código intentara saltarse el servicio.
CREATE OR REPLACE FUNCTION sync_booking_occupancy() RETURNS trigger AS $$
DECLARE
  is_active boolean;
  moved boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "BookingOccupancy" WHERE "bookingId" = OLD."id";
    RETURN OLD;
  END IF;

  is_active := NEW."status" IN ('PENDING_PAYMENT', 'CONFIRMED', 'RESCHEDULED');
  IF NOT is_active THEN
    DELETE FROM "BookingOccupancy" WHERE "bookingId" = NEW."id";
    RETURN NEW;
  END IF;

  UPDATE "BookingOccupancy"
    SET "resourceId" = NEW."resourceId",
        "occupancyStartAt" = NEW."occupancyStartAt",
        "occupancyEndAt" = NEW."occupancyEndAt",
        "updatedAt" = NOW()
    WHERE "bookingId" = NEW."id";
  IF FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW."holdId" IS NOT NULL THEN
    UPDATE "BookingOccupancy"
      SET "holdId" = NULL,
          "bookingId" = NEW."id",
          "resourceId" = NEW."resourceId",
          "occupancyStartAt" = NEW."occupancyStartAt",
          "occupancyEndAt" = NEW."occupancyEndAt",
          "updatedAt" = NOW()
      WHERE "holdId" = NEW."holdId";
    moved := FOUND;
    IF moved THEN
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO "BookingOccupancy" ("id", "tenantId", "siteId", "resourceId", "bookingId", "occupancyStartAt", "occupancyEndAt", "createdAt", "updatedAt")
  VALUES ('occ_b_' || NEW."id", NEW."tenantId", NEW."siteId", NEW."resourceId", NEW."id", NEW."occupancyStartAt", NEW."occupancyEndAt", NOW(), NOW());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sync_hold_occupancy() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "BookingOccupancy" WHERE "holdId" = OLD."id";
    RETURN OLD;
  END IF;

  IF NEW."status" <> 'ACTIVE' THEN
    DELETE FROM "BookingOccupancy" WHERE "holdId" = NEW."id";
    RETURN NEW;
  END IF;

  UPDATE "BookingOccupancy"
    SET "resourceId" = NEW."resourceId",
        "occupancyStartAt" = NEW."occupancyStartAt",
        "occupancyEndAt" = NEW."occupancyEndAt",
        "updatedAt" = NOW()
    WHERE "holdId" = NEW."id";
  IF FOUND THEN
    RETURN NEW;
  END IF;

  INSERT INTO "BookingOccupancy" ("id", "tenantId", "siteId", "resourceId", "holdId", "occupancyStartAt", "occupancyEndAt", "createdAt", "updatedAt")
  VALUES ('occ_h_' || NEW."id", NEW."tenantId", NEW."siteId", NEW."resourceId", NEW."id", NEW."occupancyStartAt", NEW."occupancyEndAt", NOW(), NOW());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Booking_sync_occupancy"
  AFTER INSERT OR UPDATE OR DELETE ON "Booking"
  FOR EACH ROW EXECUTE FUNCTION sync_booking_occupancy();

CREATE TRIGGER "BookingHold_sync_occupancy"
  AFTER INSERT OR UPDATE OR DELETE ON "BookingHold"
  FOR EACH ROW EXECUTE FUNCTION sync_hold_occupancy();
