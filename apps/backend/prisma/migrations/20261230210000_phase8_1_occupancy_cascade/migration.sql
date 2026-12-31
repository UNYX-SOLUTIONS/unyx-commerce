-- Permite eliminar un tenant/recurso limpiamente sin dejar ocupaciones huérfanas.
ALTER TABLE "BookingOccupancy" DROP CONSTRAINT "BookingOccupancy_resourceId_fkey";
ALTER TABLE "BookingOccupancy"
  ADD CONSTRAINT "BookingOccupancy_resourceId_fkey"
  FOREIGN KEY ("resourceId") REFERENCES "BookingResource"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
