# Reservas — Disponibilidad, zonas horarias y concurrencia

## 1. Horarios y excepciones

`AvailabilitySchedule` define zona horaria IANA y reglas semanales (`AvailabilityRule`). Varios intervalos por día representan pausas (por ejemplo 09:00–12:00 y 14:00–17:00). Un horario puede asociarse a un servicio (`BookingService.availabilityScheduleId`) o a un recurso (`BookingResource.availabilityScheduleId`); si el servicio no define horario, se usa el del recurso.

`AvailabilityException` permite:

- `UNAVAILABLE`: día completo o intervalo bloqueado.
- `VACATION`: rango de días completos.
- `BLOCKED`: fecha/rango completo o pausa parcial con `startMinute`/`endMinute`.
- `CUSTOM_HOURS`: una fecha con uno o varios intervalos personalizados.

Las excepciones pueden aplicar al horario completo o limitarse a un recurso y/o servicio. Se almacenan fechas `DATE` y minutos locales; el cálculo las interpreta en la zona horaria del horario.

## 2. Motor de horarios disponibles

`generateDaySlots` es una función pura (sin DB) que recibe fecha local, zona horaria, duración, buffers, rejilla, reglas, excepciones aplicables, intervalos ocupados, `now`, anticipación mínima y horizonte máximo. Considera:

1. Fecha local actual y horizonte máximo en la zona del horario.
2. Excepciones: bloqueo total, vacaciones, intervalos bloqueados y horario personalizado.
3. Intervalos base del día de la semana (o personalizados).
4. Candidatos en la rejilla `slotIntervalMinutes`.
5. **Ocupación efectiva** = inicio - `bufferBefore` a fin + `bufferAfter`. No se genera un horario si la ocupación efectiva sobresale del intervalo disponible.
6. Anticipación mínima (`minNoticeMinutes`) y rechazo de horarios pasados.
7. Solapamiento con reservas activas (`PENDING_PAYMENT`, `CONFIRMED`, `RESCHEDULED`) y holds `ACTIVE` vigentes.
8. Conversión de hora local a UTC (`zonedToUtc`) y deduplicación.

No se confía en disponibilidad calculada por el navegador: al crear hold o reprogramar, el servidor vuelve a validar el slot exacto en la base real.

## 3. Zonas horarias y horario de verano

- Todas las reservas/holds almacenan `startsAt`, `endsAt`, `occupancyStartAt`, `occupancyEndAt` en UTC y guardan `timezone` IANA.
- El comprador puede solicitar `?timezone=Europe/Madrid` u otra zona; la API devuelve `displayTime`/`displayDate` sin modificar `startsAt` UTC real. La UI muestra la zona horaria utilizada.
- La conversión local→UTC detecta horarios inexistentes por salto de horario de verano (devuelve `null` y se omite el slot) y conserva el instante real en cambios de offset.
- Pruebas unitarias cubren: `America/Guayaquil`, `America/New_York` (spring forward / fall back), `Asia/Tokyo` cruzando fecha UTC, `Europe/Madrid` mostrando el día siguiente y generación de slots en el día de salto DST sin solapamientos.

## 4. Bloqueo temporal (BookingHold)

- Se crea al seleccionar fecha/hora y continuar con datos del comprador.
- Campos: servicio, recurso, inicio/fin, ocupación efectiva, cliente/sesión, hash de token, expiración, estado, pedido cuando se consume.
- **Duración configurable** vía `BOOKING_HOLD_TTL_MINUTES`; valor inicial de desarrollo: **15 minutos** (no es política definitiva de Pao).
- La UI muestra el tiempo restante. El hold se libera al expirar, al liberarlo el comprador o al convertirse en reserva.
- El worker ejecuta mantenimiento periódico (`processBookingMaintenance`): libera holds vencidos, expira reservas `PENDING_PAYMENT` con `holdExpiresAt <= now` y registra historial/evento/outbox.
- La expiración y la duración de la sesión de pago se coordinan así: el checkout copia `hold.expiresAt` a `Booking.holdExpiresAt`. Si el pago no se confirma antes de ese instante, la reserva expira y libera el slot. Si el pago llega tarde, no se confirma automáticamente: pasa a `PENDING_RESOLUTION` (ver documento de pagos).

## 5. Prevención de reservas duplicadas en PostgreSQL

Además de la validación transaccional `Serializable`, la migración `20261230195026_phase8_bookings` crea `btree_gist` y dos restricciones de exclusión:

```sql
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_resource_no_overlap"
  EXCLUDE USING gist (
    "resourceId" WITH =,
    tsrange("occupancyStartAt", "occupancyEndAt", '[)') WITH &&
  )
  WHERE ("status" IN ('PENDING_PAYMENT', 'CONFIRMED', 'RESCHEDULED'));

ALTER TABLE "BookingHold"
  ADD CONSTRAINT "BookingHold_resource_no_overlap"
  EXCLUDE USING gist (
    "resourceId" WITH =,
    tsrange("occupancyStartAt", "occupancyEndAt", '[)') WITH &&
  )
  WHERE ("status" = 'ACTIVE');
```

Consecuencias:

- Dos compradores simultáneos en el mismo recurso/horario: solo una inserción gana; la otra recibe `409 SLOT_UNAVAILABLE`.
- Solapamientos parciales (ej. 10:00–11:00 y 10:30–11:15) son incompatibles por `&&` de rangos `[inicio, fin)`.
- Los buffers forman parte del rango, por lo que también bloquean solapamientos.
- Capacidad mayor a 1 está declarada como no soportada en esta fase para no simular concurrencia incorrecta.
- Las reprogramaciones son un único `UPDATE` transaccional: si el nuevo rango colisiona, la restricción falla y el horario original permanece intacto. No se libera el horario original antes de garantizar el nuevo.
- Las reservas administrativas y públicas usan exactamente las mismas restricciones y el mismo motor.

## 6. Reprogramación y cancelación

- Reprogramar exige estado `CONFIRMED`/`RESCHEDULED` (admin también `PENDING_RESOLUTION`), autorización, política, anticipación mínima y límite de cambios para el comprador. El admin autorizado puede resolver incidencias.
- Se registra `previousStartsAt`, `originalStartsAt`, `rescheduleCount`, historial, evento, cambio de recordatorios y `rescheduleHistory` en el snapshot del pedido sin tocar importes/estado financiero.
- Cancelar libera la ocupación al cambiar estado (la restricción de exclusión deja de aplicar). Si estaba pagada, `refundRequired=true` y nota de revisión; no se ejecuta reembolso automático. Cancelación y reembolso son operaciones separadas.
- El historial y los eventos se conservan siempre.

## 7. Pruebas de concurrencia y límites

Se ejecutaron pruebas contra PostgreSQL real local (no mocks) en `tests/bookings.integration.test.ts`: holds simultáneos, solapamiento parcial con buffers, reprogramaciones concurrentes, expiración/liberación, pago tardío con recurso ocupado, recordatorios únicos y aislamiento por tenant. Evidencia funcional adicional en `docs/VALIDACION_RESERVAS_PAO.md` y `docs/evidence/phase8-validation.json`.
