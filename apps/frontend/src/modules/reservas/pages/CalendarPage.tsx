import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, Plus, RefreshCw, XCircle, CheckCircle2, Video, History, UserX } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import ActionButton from "@/components/common/ActionButton";
import Modal from "@/components/common/Modal";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import EmptyState from "@/components/common/EmptyState";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { listCustomers, type CustomerRow } from "@/modules/commerce/services/salesService";
import {
  cancelAdminBooking,
  completeAdminBooking,
  createAdminBooking,
  getAdminBooking,
  getAdminCalendar,
  getAdminServiceAvailability,
  listAdminBookings,
  listBookingResources,
  listBookingServices,
  noShowAdminBooking,
  rescheduleAdminBooking,
  resolveAdminBooking,
  setAdminBookingMeetingLink,
  updateAdminBookingNotes,
  type AdminCalendarResponse,
  type BookingDetailDto,
  type BookingServiceDto,
  type BookingSummaryDto,
  type BookingResourceDto,
} from "../services/bookingsService";
import {
  BOOKING_MODALITY_LABELS,
  BOOKING_STATUS_LABELS,
  BOOKING_STATUS_TONES,
  PAYMENT_STATUS_LABELS,
  addDaysInput,
  fieldClass,
  formatBookingDateTime,
  formatDateInZone,
  formatMoneyCents,
  formatTimeInZone,
  fromDateInput,
  labelClass,
  serviceColor,
  toDateInput,
} from "../utils";

type ViewMode = "month" | "week" | "day" | "agenda";

function localDateKey(iso: string, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch { return iso.slice(0, 10); }
}
function localMinutes(iso: string, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return get("hour") * 60 + get("minute");
  } catch { return 0; }
}
function monthBounds(anchor: Date): { from: string; to: string; gridStart: string; gridEnd: string } {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const offset = (first.getDay() + 6) % 7;
  const gridStart = addDaysInput(first, -offset);
  const gridEnd = addDaysInput(gridStart, 41);
  return { from: toDateInput(first), to: toDateInput(last), gridStart: toDateInput(gridStart), gridEnd: toDateInput(gridEnd) };
}
function weekBounds(anchor: Date): { from: string; to: string; days: Date[] } {
  const offset = (anchor.getDay() + 6) % 7;
  const start = addDaysInput(anchor, -offset);
  const days = Array.from({ length: 7 }, (_, index) => addDaysInput(start, index));
  return { from: toDateInput(start), to: toDateInput(days[6]!), days };
}

function BookingChip({ booking, onClick }: { booking: BookingSummaryDto; onClick: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onClick(booking.id)} className={`w-full truncate rounded border-l-4 px-1.5 py-1 text-left text-[11px] font-semibold transition-opacity hover:opacity-80 ${serviceColor(booking.serviceId)}`}>
      <span className="block truncate">{formatTimeInZone(booking.startsAt, booking.timezone)} · {booking.serviceName}</span>
      <span className="block truncate text-[10px] font-normal opacity-80">{booking.buyerName} · {BOOKING_STATUS_LABELS[booking.status] ?? booking.status}</span>
    </button>
  );
}

export default function CalendarPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showError, showSuccess } = useToast();
  const [view, setView] = useState<ViewMode>("month");
  const [anchor, setAnchor] = useState<Date>(new Date());
  const [data, setData] = useState<AdminCalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<BookingServiceDto[]>([]);
  const [resources, setResources] = useState<BookingResourceDto[]>([]);
  const [filters, setFilters] = useState({ serviceId: "", resourceId: "", status: "", modality: "" });
  const [agendaRows, setAgendaRows] = useState<BookingSummaryDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<BookingDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleSlots, setRescheduleSlots] = useState<Array<{ startsAt: string; date: string; localTime: string }>>([]);
  const [rescheduleStartsAt, setRescheduleStartsAt] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [meetingProvider, setMeetingProvider] = useState("MANUAL");
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ customerId: "", serviceId: "", startsAt: "", resourceId: "", firstName: "", lastName: "", email: "", phone: "", notes: "" });
  const [createAnswers, setCreateAnswers] = useState<Record<string, unknown>>({});
  const [createSlots, setCreateSlots] = useState<Array<{ startsAt: string; date: string; localTime: string; resourceId?: string }>>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [createSaving, setCreateSaving] = useState(false);

  const displayedTimezone = data?.timezone ?? "America/Guayaquil";

  const range = useMemo(() => {
    if (view === "month" || view === "agenda") {
      const bounds = monthBounds(anchor);
      return { from: bounds.gridStart, to: bounds.gridEnd, monthFrom: bounds.from, monthTo: bounds.to };
    }
    if (view === "week") {
      const bounds = weekBounds(anchor);
      return { from: bounds.from, to: bounds.to, monthFrom: bounds.from, monthTo: bounds.to };
    }
    const day = toDateInput(anchor);
    return { from: day, to: day, monthFrom: day, monthTo: day };
  }, [anchor, view]);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      const query: Record<string, unknown> = { from: range.from, to: range.to };
      if (filters.serviceId) query.serviceId = filters.serviceId;
      if (filters.resourceId) query.resourceId = filters.resourceId;
      if (filters.status) query.status = filters.status;
      if (filters.modality) query.modality = filters.modality;
      const [calendar, agenda] = await Promise.all([
        getAdminCalendar(scope, query),
        view === "agenda" ? listAdminBookings(scope, { ...query, from: range.monthFrom, to: range.monthTo, pageSize: 100, sort: "starts_asc" }) : Promise.resolve(null),
      ]);
      setData(calendar);
      if (agenda) setAgendaRows(agenda.data);
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible cargar el calendario."));
    } finally { setLoading(false); }
  }, [ready, scope, range, filters, view, showError]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!ready) return;
    void Promise.all([listBookingServices(scope), listBookingResources(scope)]).then(([servicesRes, resourcesRes]) => {
      setServices(servicesRes.data);
      setResources(resourcesRes);
    }).catch(() => undefined);
  }, [ready, scope]);

  const openDetail = useCallback(async (id: string) => {
    setSelectedId(id);
    setDetail(null);
    setDetailLoading(true);
    setRescheduleOpen(false);
    setRescheduleSlots([]);
    setRescheduleStartsAt("");
    setRescheduleReason("");
    setCancelReason("");
    setMeetingUrl("");
    try {
      const row = await getAdminBooking(scope, id);
      setDetail(row);
      setNotesDraft(row.adminNotes ?? "");
      setMeetingUrl(row.meeting.url ?? "");
      setMeetingProvider(row.meeting.provider ?? "MANUAL");
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible cargar la reserva."));
      setSelectedId(null);
    } finally { setDetailLoading(false); }
  }, [scope, showError]);

  const refreshAfterAction = async () => {
    await load();
    if (selectedId) await openDetail(selectedId);
  };

  const openReschedule = async () => {
    if (!detail) return;
    setRescheduleOpen(true);
    try {
      const from = toDateInput(new Date());
      const to = toDateInput(addDaysInput(new Date(), 30));
      const availability = await getAdminServiceAvailability(scope, detail.serviceIds.serviceId, { from, to, timezone: displayedTimezone });
      const slots = availability.days.flatMap((day) => day.slots.map((slot) => ({ startsAt: slot.startsAt, date: day.date, localTime: slot.localTime, resourceId: slot.resourceId }))).filter((slot) => slot.startsAt !== detail.startsAt);
      setRescheduleSlots(slots);
      setRescheduleStartsAt(slots[0]?.startsAt ?? "");
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible consultar disponibilidad.")); }
  };

  const doReschedule = async () => {
    if (!detail || !rescheduleStartsAt) return;
    setActionBusy(true);
    try {
      await rescheduleAdminBooking(scope, detail.id, { startsAt: rescheduleStartsAt, reason: rescheduleReason || undefined });
      showSuccess("Reserva reprogramada y notificación encolada.");
      setRescheduleOpen(false);
      await refreshAfterAction();
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible reprogramar la reserva.")); } finally { setActionBusy(false); }
  };

  const doCancel = async () => {
    if (!detail) return;
    setActionBusy(true);
    try {
      await cancelAdminBooking(scope, detail.id, cancelReason || undefined);
      showSuccess("Reserva cancelada; el horario fue liberado.");
      setCancelConfirmOpen(false);
      await refreshAfterAction();
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible cancelar la reserva.")); } finally { setActionBusy(false); }
  };

  const doComplete = async () => {
    if (!detail) return;
    setActionBusy(true);
    try { await completeAdminBooking(scope, detail.id); showSuccess("Reserva completada y pedido actualizado."); await refreshAfterAction(); } catch (error) { showError(getApiErrorMessage(error, "No fue posible completar la reserva.")); } finally { setActionBusy(false); }
  };

  const doNoShow = async () => {
    if (!detail) return;
    setActionBusy(true);
    try { await noShowAdminBooking(scope, detail.id); showSuccess("Reserva marcada como no asistida."); await refreshAfterAction(); } catch (error) { showError(getApiErrorMessage(error, "No fue posible registrar la inasistencia.")); } finally { setActionBusy(false); }
  };

  const doResolve = async (action: "CONFIRM" | "CANCEL") => {
    if (!detail) return;
    setActionBusy(true);
    try { await resolveAdminBooking(scope, detail.id, { action, reason: cancelReason || undefined }); showSuccess(action === "CONFIRM" ? "Incidencia resuelta: reserva confirmada." : "Incidencia resuelta: reserva cancelada."); await refreshAfterAction(); } catch (error) { showError(getApiErrorMessage(error, "No fue posible resolver la incidencia.")); } finally { setActionBusy(false); }
  };

  const saveNotes = async () => {
    if (!detail) return;
    setActionBusy(true);
    try { await updateAdminBookingNotes(scope, detail.id, notesDraft); showSuccess("Notas guardadas."); await refreshAfterAction(); } catch (error) { showError(getApiErrorMessage(error, "No fue posible guardar las notas.")); } finally { setActionBusy(false); }
  };

  const saveMeetingLink = async () => {
    if (!detail || !meetingUrl.trim()) return;
    setActionBusy(true);
    try { await setAdminBookingMeetingLink(scope, detail.id, { url: meetingUrl.trim(), provider: meetingProvider }); showSuccess("Enlace autorizado guardado; notificación encolada."); await refreshAfterAction(); } catch (error) { showError(getApiErrorMessage(error, "No fue posible guardar el enlace de reunión.")); } finally { setActionBusy(false); }
  };

  const openCreate = async () => {
    setCreateForm({ customerId: "", serviceId: "", startsAt: "", resourceId: "", firstName: "", lastName: "", email: "", phone: "", notes: "" });
    setCreateAnswers({});
    setCreateSlots([]);
    setCreateOpen(true);
    try {
      const res = await listCustomers(scope, { pageSize: 100 });
      setCustomers(res.data);
    } catch { setCustomers([]); }
  };

  const createService = services.find((s) => s.id === createForm.serviceId);
  const loadCreateSlots = async (serviceId: string, timezone: string, resourceId?: string) => {
    if (!serviceId) { setCreateSlots([]); return; }
    try {
      const from = toDateInput(new Date());
      const to = toDateInput(addDaysInput(new Date(), 30));
      const availability = await getAdminServiceAvailability(scope, serviceId, { from, to, timezone });
      setCreateSlots(availability.days.flatMap((day) => day.slots.map((slot) => ({ startsAt: slot.startsAt, date: day.date, localTime: slot.localTime, resourceId: slot.resourceId }))).filter((slot) => !resourceId || !slot.resourceId || slot.resourceId === resourceId));
    } catch { setCreateSlots([]); }
  };

  const submitCreate = async () => {
    if (!createService) return;
    setCreateSaving(true);
    try {
      const answers = createService.questions.map((q) => ({ questionId: q.id!, value: createAnswers[q.id!] })).filter((a) => a.value !== undefined && a.value !== "");
      const result = await createAdminBooking(scope, {
        customerId: createForm.customerId || undefined,
        serviceId: createForm.serviceId,
        startsAt: createForm.startsAt,
        resourceId: createForm.resourceId || undefined,
        firstName: createForm.firstName,
        lastName: createForm.lastName,
        email: createForm.email || undefined,
        phone: createForm.phone,
        answers,
        adminNotes: createForm.notes || null,
      });
      showSuccess(result.order?.status === "PENDING_PAYMENT" ? `Reserva ${result.booking.bookingNumber} creada con pedido ${result.order.orderNumber} pendiente de pago.` : `Reserva ${result.booking.bookingNumber} creada.`);
      setCreateOpen(false);
      await load();
      if (result.booking?.id) await openDetail(result.booking.id);
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible crear la reserva administrativa.")); } finally { setCreateSaving(false); }
  };

  const moveDate = (direction: -1 | 1) => {
    setAnchor((prev) => {
      if (view === "month" || view === "agenda") return new Date(prev.getFullYear(), prev.getMonth() + direction, 1);
      if (view === "week") return addDaysInput(prev, direction * 7);
      return addDaysInput(prev, direction);
    });
  };

  const bookingsByDate = useMemo(() => {
    const map = new Map<string, BookingSummaryDto[]>();
    for (const booking of data?.bookings ?? []) {
      const key = localDateKey(booking.startsAt, data?.timezone ?? displayedTimezone);
      map.set(key, [...(map.get(key) ?? []), booking]);
    }
    return map;
  }, [data, displayedTimezone]);
  const holdsByDate = useMemo(() => {
    const map = new Map<string, AdminCalendarResponse["holds"]>();
    for (const hold of data?.holds ?? []) {
      const key = localDateKey(hold.startsAt, data?.timezone ?? displayedTimezone);
      map.set(key, [...(map.get(key) ?? []), hold]);
    }
    return map;
  }, [data, displayedTimezone]);

  const month = monthBounds(anchor);
  const gridDates = Array.from({ length: 42 }, (_, index) => addDaysInput(fromDateInput(month.gridStart), index));
  const week = weekBounds(anchor);
  const hourHeight = 52;
  const dayStartHour = 7;
  const dayEndHour = 21;

  const renderTimeGrid = (days: Date[]) => (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="grid" style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div />
          {days.map((day) => (
            <div key={toDateInput(day)} className="border-b border-l border-slate-200 px-2 py-2 text-center text-xs font-semibold text-slate-600 dark:border-slate-800 dark:text-slate-300">
              <p className="uppercase">{new Intl.DateTimeFormat("es-EC", { weekday: "short" }).format(day)}</p>
              <p className={`mt-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 ${toDateInput(day) === toDateInput(new Date()) ? "bg-[#390c0e] text-white dark:bg-amber-300 dark:text-slate-900" : ""}`}>{day.getDate()}</p>
            </div>
          ))}
        </div>
        <div className="relative grid" style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div className="relative" style={{ height: (dayEndHour - dayStartHour) * hourHeight }}>
            {Array.from({ length: dayEndHour - dayStartHour + 1 }, (_, index) => (
              <div key={index} className="absolute right-2 -translate-y-2 text-[10px] text-slate-400" style={{ top: index * hourHeight }}>{String(dayStartHour + index).padStart(2, "0")}:00</div>
            ))}
          </div>
          {days.map((day) => {
            const key = toDateInput(day);
            const dayBookings = bookingsByDate.get(key) ?? [];
            const dayHolds = holdsByDate.get(key) ?? [];
            return (
              <div key={key} className="relative border-l border-slate-200 dark:border-slate-800" style={{ height: (dayEndHour - dayStartHour) * hourHeight }}>
                {Array.from({ length: dayEndHour - dayStartHour }, (_, index) => (
                  <div key={index} className="absolute inset-x-0 border-b border-slate-100 dark:border-slate-800/60" style={{ top: index * hourHeight, height: hourHeight }} />
                ))}
                {dayBookings.map((booking) => {
                  const startMin = localMinutes(booking.startsAt, displayedTimezone);
                  const endMin = startMin + booking.durationMinutes;
                  const top = Math.max(0, (startMin - dayStartHour * 60) / 60 * hourHeight);
                  const height = Math.max(24, booking.durationMinutes / 60 * hourHeight);
                  if (endMin <= dayStartHour * 60 || startMin >= dayEndHour * 60) return null;
                  return (
                    <button key={booking.id} type="button" onClick={() => void openDetail(booking.id)} className={`absolute left-1 right-1 z-10 overflow-hidden rounded border-l-4 px-1.5 py-1 text-left text-[11px] shadow-sm ${serviceColor(booking.serviceId)}`} style={{ top, height }} title={`${booking.serviceName} · ${booking.buyerName}`}>
                      <span className="block truncate font-bold">{formatTimeInZone(booking.startsAt, displayedTimezone)} {booking.serviceName}</span>
                      <span className="block truncate text-[10px]">{booking.buyerName}</span>
                      <span className="block truncate text-[10px] opacity-80">{BOOKING_STATUS_LABELS[booking.status]}</span>
                    </button>
                  );
                })}
                {dayHolds.map((hold) => {
                  const startMin = localMinutes(hold.startsAt, displayedTimezone);
                  const top = Math.max(0, (startMin - dayStartHour * 60) / 60 * hourHeight);
                  return (
                    <div key={hold.id} className="absolute left-1 right-1 z-0 rounded border border-dashed border-amber-400 bg-amber-100/60 px-1.5 py-1 text-[10px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200" style={{ top, height: 24 }}>
                      Bloqueo temporal · {hold.serviceName}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Calendario de reservas"
        subtitle={`Vista administrativa en ${displayedTimezone}. Los bloqueos temporales y períodos no disponibles se muestran separados de las reservas confirmadas.`}
        action={<div className="flex gap-2"><ActionButton variant="secondary" onClick={() => void load()}><RefreshCw className="h-4 w-4" />Actualizar</ActionButton><ActionButton onClick={() => void openCreate()}><Plus className="h-4 w-4" />Nueva reserva</ActionButton></div>}
      />

      <Card hover={false} className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
            {(["month", "week", "day", "agenda"] as ViewMode[]).map((mode) => (
              <button key={mode} type="button" onClick={() => setView(mode)} className={`px-3 py-2 text-xs font-semibold capitalize transition-colors ${view === mode ? "bg-[#390c0e] text-white dark:bg-amber-300 dark:text-slate-900" : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
                {{ month: "Mensual", week: "Semanal", day: "Diaria", agenda: "Agenda" }[mode]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <ActionButton size="sm" variant="secondary" onClick={() => moveDate(-1)} aria-label="Anterior"><ChevronLeft className="h-4 w-4" /></ActionButton>
            <ActionButton size="sm" variant="secondary" onClick={() => setAnchor(new Date())}>Hoy</ActionButton>
            <ActionButton size="sm" variant="secondary" onClick={() => moveDate(1)} aria-label="Siguiente"><ChevronRight className="h-4 w-4" /></ActionButton>
          </div>
          <input type="date" value={toDateInput(anchor)} onChange={(e) => e.target.value && setAnchor(fromDateInput(e.target.value))} className={`${fieldClass()} w-auto`} aria-label="Ir a fecha" />
          <span className="ml-1 font-display text-sm font-bold capitalize text-slate-700 dark:text-slate-200">
            {view === "week" ? `${formatDateInZone(new Date(`${week.from}T12:00:00`).toISOString(), displayedTimezone)} – ${formatDateInZone(new Date(`${week.to}T12:00:00`).toISOString(), displayedTimezone)}` : new Intl.DateTimeFormat("es-EC", { month: "long", year: "numeric", timeZone: "UTC" }).format(anchor)}
          </span>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <select aria-label="Filtrar servicio" value={filters.serviceId} onChange={(e) => setFilters({ ...filters, serviceId: e.target.value })} className={fieldClass()}><option value="">Todos los servicios</option>{services.map((s) => <option key={s.id} value={s.id}>{s.commercial.name}</option>)}</select>
          <select aria-label="Filtrar profesional" value={filters.resourceId} onChange={(e) => setFilters({ ...filters, resourceId: e.target.value })} className={fieldClass()}><option value="">Todos los profesionales/recursos</option>{resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <select aria-label="Filtrar estado" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className={fieldClass()}><option value="">Todos los estados</option>{Object.entries(BOOKING_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          <select aria-label="Filtrar modalidad" value={filters.modality} onChange={(e) => setFilters({ ...filters, modality: e.target.value })} className={fieldClass()}><option value="">Todas las modalidades</option>{Object.entries(BOOKING_MODALITY_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        </div>
      </Card>

      {loading ? <SkeletonLoader count={5} /> : !data ? <EmptyState title="Sin datos de calendario" description="Selecciona un rango o vuelve a intentar." /> : (
        <Card hover={false} className="overflow-hidden p-0">
          {view === "month" && (
            <div className="overflow-x-auto">
              <div className="min-w-[860px]">
                <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((day) => <div key={day} className="px-2 py-2">{day}</div>)}
                </div>
                <div className="grid grid-cols-7">
                  {gridDates.map((date) => {
                    const key = toDateInput(date);
                    const inMonth = date.getMonth() === anchor.getMonth();
                    const isToday = key === toDateInput(new Date());
                    const dayBookings = bookingsByDate.get(key) ?? [];
                    const dayHolds = holdsByDate.get(key) ?? [];
                    const dayExceptions = data.exceptions.filter((e) => e.startDate <= key && e.endDate >= key);
                    return (
                      <div key={key} className={`min-h-[118px] border-b border-r border-slate-100 p-1.5 dark:border-slate-800 ${inMonth ? "bg-white dark:bg-slate-900" : "bg-slate-50/60 dark:bg-slate-950/40"}`}>
                        <button type="button" onClick={() => { setAnchor(fromDateInput(key)); setView("day"); }} className={`mb-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold ${isToday ? "bg-[#390c0e] text-white dark:bg-amber-300 dark:text-slate-900" : inMonth ? "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800" : "text-slate-400"}`}>{date.getDate()}</button>
                        {dayExceptions.length > 0 && <div className="mb-1 truncate rounded bg-slate-200 px-1 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">{dayExceptions[0]!.type === "CUSTOM_HOURS" ? "Horario especial" : "No disponible"}</div>}
                        <div className="space-y-1">
                          {dayBookings.slice(0, 4).map((booking) => <BookingChip key={booking.id} booking={booking} onClick={(id) => void openDetail(id)} />)}
                          {dayBookings.length > 4 && <p className="text-[10px] text-slate-500">+{dayBookings.length - 4} más</p>}
                          {dayHolds.map((hold) => <div key={hold.id} className="truncate rounded border border-dashed border-amber-400 bg-amber-50 px-1 py-0.5 text-[10px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">Bloqueo · {hold.serviceName}</div>)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          {view === "week" && renderTimeGrid(week.days)}
          {view === "day" && renderTimeGrid([anchor])}
          {view === "agenda" && (
            <div className="p-4">
              {agendaRows.length === 0 ? <EmptyState title="Sin reservas en el período" description="Ajusta los filtros o navega a otro mes." /> : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {agendaRows.map((booking) => (
                    <button key={booking.id} type="button" onClick={() => void openDetail(booking.id)} className="flex w-full flex-wrap items-center justify-between gap-3 px-2 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-500">{booking.bookingNumber}</span>
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${BOOKING_STATUS_TONES[booking.status] ?? ""}`}>{BOOKING_STATUS_LABELS[booking.status] ?? booking.status}</span>
                          <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400">{PAYMENT_STATUS_LABELS[booking.order?.paymentStatus ?? "PENDING"] ?? booking.order?.paymentStatus}</span>
                        </div>
                        <p className="mt-1 font-semibold text-slate-800 dark:text-slate-100">{booking.serviceName} · {booking.buyerName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{formatBookingDateTime(booking.startsAt, booking.timezone)} · {booking.durationMinutes} min · {booking.resource.name} · {BOOKING_MODALITY_LABELS[booking.modality]}</p>
                      </div>
                      <div className="text-right text-xs"><p className="font-semibold text-slate-800 dark:text-slate-100">{formatMoneyCents(booking.totalCents, booking.currency)}</p><p className="text-slate-500">{booking.buyerEmail}</p></div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Modal detalle */}
      <Modal open={Boolean(selectedId)} onClose={() => { setSelectedId(null); setDetail(null); }} title={detail ? `Reserva ${detail.bookingNumber}` : "Detalle de reserva"} size="screen">
        {detailLoading || !detail ? <SkeletonLoader count={6} /> : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">{detail.productName}</h3>
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase ${BOOKING_STATUS_TONES[detail.status] ?? ""}`}>{BOOKING_STATUS_LABELS[detail.status] ?? detail.status}</span>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">{BOOKING_MODALITY_LABELS[detail.modality] ?? detail.modality}</span>
                  {detail.refundRequired && <span className="rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Reembolso pendiente de revisión</span>}
                  {detail.service.isTestData && <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">Datos de desarrollo</span>}
                </div>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{formatBookingDateTime(detail.startsAt, detail.timezone)} · {detail.durationMinutes} min · {detail.timezone} · origen {detail.origin}</p>
                {detail.incidentReason && <p className="mt-2 rounded-lg border border-fuchsia-300 bg-fuchsia-50 p-2 text-xs text-fuchsia-800 dark:border-fuchsia-500/30 dark:bg-fuchsia-500/10 dark:text-fuchsia-200">Incidencia: {detail.incidentReason}</p>}
              </div>
              <div className="text-right"><p className="text-xs text-slate-500">Total reserva</p><p className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{formatMoneyCents(detail.totalCents, detail.currency)}</p></div>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-800">
                <h4 className="mb-2 font-display font-bold text-slate-900 dark:text-slate-100">Cliente y contacto</h4>
                <p className="font-semibold text-slate-800 dark:text-slate-100">{detail.buyerName}</p>
                <p className="text-slate-500 dark:text-slate-400">{detail.buyerEmail}</p>
                <p className="text-slate-500 dark:text-slate-400">{String((detail.buyer as Record<string, unknown>).phone ?? "") || "Sin teléfono"}</p>
                {detail.customer && <p className="mt-2 text-xs text-slate-500">Cuenta: {detail.customer.accountStatus}</p>}
                <h4 className="mb-1 mt-4 font-display font-bold text-slate-900 dark:text-slate-100">Servicio / profesional</h4>
                <p className="text-slate-600 dark:text-slate-300">{detail.service.name}</p>
                <p className="text-slate-500 dark:text-slate-400">{detail.resource.name} · {detail.resource.timezone}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-800">
                <h4 className="mb-2 font-display font-bold text-slate-900 dark:text-slate-100">Pedido y estado financiero</h4>
                {detail.order ? (
                  <dl className="space-y-1 text-slate-600 dark:text-slate-300">
                    <div className="flex justify-between gap-2"><dt>Pedido</dt><dd className="font-mono font-semibold">{detail.order.orderNumber}</dd></div>
                    <div className="flex justify-between gap-2"><dt>Estado pedido</dt><dd>{detail.order.status}</dd></div>
                    <div className="flex justify-between gap-2"><dt>Estado pago</dt><dd>{PAYMENT_STATUS_LABELS[detail.order.paymentStatus] ?? detail.order.paymentStatus}</dd></div>
                    <div className="flex justify-between gap-2"><dt>Cumplimiento</dt><dd>{detail.order.fulfillmentStatus}</dd></div>
                    {detail.order.payments.map((payment) => (
                      <div key={payment.id} className="mt-2 rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-800/60">
                        <p className="font-semibold">{payment.providerName} · {payment.environment}</p>
                        <p>{PAYMENT_STATUS_LABELS[payment.status] ?? payment.status} · {formatMoneyCents(payment.confirmedAmountCents ?? payment.amountCents, payment.currency)}</p>
                        {payment.reconciliations.map((r) => <p key={r.id} className="text-amber-700 dark:text-amber-300">Incidencia: {r.issueType} ({r.status})</p>)}
                      </div>
                    ))}
                    <p className="mt-2 text-[11px] text-slate-400">El importe de una reserva pagada no es editable desde este panel.</p>
                  </dl>
                ) : <p className="text-slate-500">Sin pedido asociado.</p>}
              </div>
              <div className="rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-800">
                <h4 className="mb-2 font-display font-bold text-slate-900 dark:text-slate-100">Respuestas del formulario</h4>
                {detail.answers.length === 0 ? <p className="text-slate-500">Sin respuestas.</p> : (
                  <dl className="space-y-2">
                    {detail.answers.map((answer) => (
                      <div key={answer.id}><dt className="text-xs font-semibold text-slate-500 dark:text-slate-400">{answer.label}</dt><dd className="text-slate-700 dark:text-slate-200">{Array.isArray(answer.value) ? answer.value.join(", ") : typeof answer.value === "boolean" ? (answer.value ? "Sí" : "No") : String(answer.value ?? "—")}</dd></div>
                    ))}
                  </dl>
                )}
                <h4 className="mb-1 mt-4 font-display font-bold text-slate-900 dark:text-slate-100">Enlace de reunión</h4>
                {detail.meeting.url ? <a href={detail.meeting.url} target="_blank" rel="noreferrer" className="break-all text-xs font-semibold text-blue-600 underline dark:text-blue-400">{detail.meeting.url}</a> : <p className="text-xs text-slate-500">Sin enlace autorizado. No se generan enlaces ficticios.</p>}
                {detail.allowedActions.canAddMeetingLink && (
                  <div className="mt-2 space-y-2">
                    <input value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} placeholder="https://… enlace autorizado" className={fieldClass()} />
                    <div className="flex gap-2"><select value={meetingProvider} onChange={(e) => setMeetingProvider(e.target.value)} className={fieldClass()}><option value="MANUAL">Manual autorizado</option></select><ActionButton size="sm" onClick={() => void saveMeetingLink()} disabled={actionBusy}><Video className="h-3.5 w-3.5" />Guardar</ActionButton></div>
                  </div>
                )}
              </div>
            </div>

            {(detail.allowedActions.canReschedule || detail.allowedActions.canCancel || detail.allowedActions.canComplete || detail.allowedActions.canMarkNoShow || detail.allowedActions.canResolve) && (
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h4 className="mb-3 font-display font-bold text-slate-900 dark:text-slate-100">Acciones autorizadas</h4>
                <div className="flex flex-wrap items-center gap-2">
                  {detail.allowedActions.canReschedule && <ActionButton size="sm" variant="secondary" onClick={() => void openReschedule()}><Clock className="h-3.5 w-3.5" />Reprogramar</ActionButton>}
                  {detail.allowedActions.canComplete && <ActionButton size="sm" variant="success" onClick={() => void doComplete()} disabled={actionBusy}><CheckCircle2 className="h-3.5 w-3.5" />Marcar completada</ActionButton>}
                  {detail.allowedActions.canMarkNoShow && <ActionButton size="sm" variant="secondary" onClick={() => void doNoShow()} disabled={actionBusy}><UserX className="h-3.5 w-3.5" />No asistió</ActionButton>}
                  {detail.allowedActions.canResolve && <><ActionButton size="sm" variant="success" onClick={() => void doResolve("CONFIRM")} disabled={actionBusy}>Resolver: confirmar</ActionButton><ActionButton size="sm" variant="danger" onClick={() => void doResolve("CANCEL")} disabled={actionBusy}>Resolver: cancelar</ActionButton></>}
                  {detail.allowedActions.canCancel && (
                    <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                      <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Motivo de cancelación (opcional)" className={`${fieldClass()} max-w-sm`} />
                      <ActionButton size="sm" variant="danger" onClick={() => setCancelConfirmOpen(true)} disabled={actionBusy}><XCircle className="h-3.5 w-3.5" />Cancelar reserva</ActionButton>
                    </div>
                  )}
                </div>
                {rescheduleOpen && (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                    <p className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Nuevo horario (se valida disponibilidad y concurrencia en PostgreSQL)</p>
                    <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                      {rescheduleSlots.length === 0 && <p className="text-xs text-slate-500">Sin horarios disponibles en los próximos 30 días.</p>}
                      {rescheduleSlots.slice(0, 60).map((slot) => (
                        <label key={slot.startsAt} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200"><input type="radio" name="reschedule-slot" checked={rescheduleStartsAt === slot.startsAt} onChange={() => setRescheduleStartsAt(slot.startsAt)} />{slot.date} · {slot.localTime}</label>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2"><input value={rescheduleReason} onChange={(e) => setRescheduleReason(e.target.value)} placeholder="Motivo de reprogramación" className={`${fieldClass()} max-w-md`} /><ActionButton size="sm" onClick={() => void doReschedule()} disabled={actionBusy || !rescheduleStartsAt}>Confirmar reprogramación</ActionButton><ActionButton size="sm" variant="secondary" onClick={() => setRescheduleOpen(false)}>Cerrar</ActionButton></div>
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h4 className="mb-2 font-display font-bold text-slate-900 dark:text-slate-100">Notas administrativas</h4>
                <textarea rows={3} value={notesDraft} onChange={(e) => setNotesDraft(e.target.value)} className={fieldClass()} />
                <div className="mt-2 flex justify-end"><ActionButton size="sm" onClick={() => void saveNotes()} disabled={actionBusy}>Guardar notas</ActionButton></div>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h4 className="mb-2 flex items-center gap-1.5 font-display font-bold text-slate-900 dark:text-slate-100"><History className="h-4 w-4" />Historial de cambios</h4>
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1 text-xs">
                  {detail.statusHistory.map((row) => (
                    <div key={row.id} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                      <p className="font-semibold text-slate-700 dark:text-slate-200">{row.fromStatus ? `${BOOKING_STATUS_LABELS[row.fromStatus] ?? row.fromStatus} → ` : ""}{BOOKING_STATUS_LABELS[row.toStatus] ?? row.toStatus}</p>
                      {row.note && <p className="text-slate-500 dark:text-slate-400">{row.note}</p>}
                      <p className="text-[10px] text-slate-400">{new Date(row.createdAt).toLocaleString("es-EC")} · {row.changedByType}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {detail.reminders.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                <h4 className="mb-2 font-display text-sm font-bold text-slate-900 dark:text-slate-100">Recordatorios y seguimiento</h4>
                <div className="flex flex-wrap gap-2">{detail.reminders.map((r) => <span key={r.id} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800">{r.type === "FOLLOW_UP" ? "Seguimiento" : `Recordatorio ${r.offsetMinutes} min antes`} · {r.status} · {new Date(r.dueAt).toLocaleString("es-EC")}</span>)}</div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Modal crear reserva administrativa */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nueva reserva administrativa" size="4xl">
        <div className="space-y-4">
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">La reserva administrativa aplica las mismas reglas de disponibilidad y concurrencia. Si el servicio tiene precio, se genera un pedido PENDING_PAYMENT; el administrador no puede marcar el pago como exitoso manualmente.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass()}>Cliente existente (opcional)</label>
              <select value={createForm.customerId} onChange={(e) => { const customer = customers.find((c) => c.id === e.target.value); setCreateForm({ ...createForm, customerId: e.target.value, firstName: customer?.firstName ?? "", lastName: customer?.lastName ?? "", email: customer?.email ?? "", phone: customer?.phone ?? "" }); }} className={fieldClass()}>
                <option value="">Nuevo comprador / completar datos</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.firstName} {c.lastName} · {c.email}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass()}>Servicio</label>
              <select value={createForm.serviceId} onChange={(e) => { const service = services.find((s) => s.id === e.target.value); setCreateForm({ ...createForm, serviceId: e.target.value, startsAt: "" }); setCreateAnswers({}); void loadCreateSlots(e.target.value, displayedTimezone, createForm.resourceId || undefined); void service; }} className={fieldClass()}>
                <option value="">Selecciona un servicio…</option>
                {services.map((s) => <option key={s.id} value={s.id} disabled={!s.completeness.complete}>{s.commercial.name}{s.completeness.complete ? "" : " (incompleto)"}</option>)}
              </select>
            </div>
            {!createForm.customerId && (
              <>
                <div><label className={labelClass()}>Nombres</label><input value={createForm.firstName} onChange={(e) => setCreateForm({ ...createForm, firstName: e.target.value })} className={fieldClass()} /></div>
                <div><label className={labelClass()}>Apellidos</label><input value={createForm.lastName} onChange={(e) => setCreateForm({ ...createForm, lastName: e.target.value })} className={fieldClass()} /></div>
                <div><label className={labelClass()}>Correo</label><input type="email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} className={fieldClass()} /></div>
                <div><label className={labelClass()}>Teléfono</label><input value={createForm.phone} onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })} className={fieldClass()} /></div>
              </>
            )}
            <div><label className={labelClass()}>Profesional / recurso (opcional)</label><select value={createForm.resourceId} onChange={(e) => { setCreateForm({ ...createForm, resourceId: e.target.value, startsAt: "" }); if (createForm.serviceId) void loadCreateSlots(createForm.serviceId, displayedTimezone, e.target.value || undefined); }} className={fieldClass()}><option value="">Cualquiera disponible</option>{resources.filter((r) => !createService || createService.resourceIds.includes(r.id)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
            <div>
              <label className={labelClass()}>Horario disponible ({displayedTimezone})</label>
              <select value={createForm.startsAt} onChange={(e) => { const slot = createSlots.find((s) => s.startsAt === e.target.value); setCreateForm({ ...createForm, startsAt: e.target.value, resourceId: slot?.resourceId ?? createForm.resourceId }); }} className={fieldClass()}>
                <option value="">{createForm.serviceId ? (createSlots.length ? "Selecciona fecha y hora…" : "Sin horarios disponibles") : "Selecciona primero un servicio"}</option>
                {createSlots.slice(0, 200).map((slot) => <option key={slot.startsAt} value={slot.startsAt}>{slot.date} · {slot.localTime}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2"><label className={labelClass()}>Notas administrativas</label><input value={createForm.notes} onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })} className={fieldClass()} /></div>
          </div>
          {createService && createService.questions.length > 0 && (
            <div>
              <h4 className="mb-2 font-display text-base font-bold text-slate-900 dark:text-slate-100">Preguntas del servicio</h4>
              <div className="space-y-3">
                {createService.questions.filter((q) => q.active).map((q) => (
                  <div key={q.id}>
                    <label className={labelClass()}>{q.label}{q.required ? " *" : ""}</label>
                    {q.type === "LONG_TEXT" ? <textarea rows={2} value={String(createAnswers[q.id!] ?? "")} onChange={(e) => setCreateAnswers({ ...createAnswers, [q.id!]: e.target.value })} className={fieldClass()} />
                      : q.type === "SINGLE_SELECT" ? <select value={String(createAnswers[q.id!] ?? "")} onChange={(e) => setCreateAnswers({ ...createAnswers, [q.id!]: e.target.value })} className={fieldClass()}><option value="">Selecciona…</option>{(q.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}</select>
                      : q.type === "MULTI_SELECT" ? <div className="flex flex-wrap gap-3">{(q.options ?? []).map((o) => <label key={o} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={Array.isArray(createAnswers[q.id!]) && (createAnswers[q.id!] as string[]).includes(o)} onChange={(e) => { const current = Array.isArray(createAnswers[q.id!]) ? (createAnswers[q.id!] as string[]) : []; setCreateAnswers({ ...createAnswers, [q.id!]: e.target.checked ? [...current, o] : current.filter((x) => x !== o) }); }} />{o}</label>)}</div>
                      : q.type === "CHECKBOX" ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(createAnswers[q.id!])} onChange={(e) => setCreateAnswers({ ...createAnswers, [q.id!]: e.target.checked })} />Sí, confirmo</label>
                      : <input value={String(createAnswers[q.id!] ?? "")} onChange={(e) => setCreateAnswers({ ...createAnswers, [q.id!]: e.target.value })} className={fieldClass()} />}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800"><ActionButton variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</ActionButton><ActionButton onClick={() => void submitCreate()} disabled={createSaving || !createForm.serviceId || !createForm.startsAt}>{createSaving ? "Creando…" : "Crear reserva"}</ActionButton></div>
        </div>
      </Modal>

      <ConfirmDialog
        open={cancelConfirmOpen}
        title="Cancelar reserva"
        message={<>¿Cancelar esta reserva? Si estaba pagada quedará marcada para revisión de reembolso, sin devolución automática. El horario será liberado.</>}
        confirmLabel="Cancelar reserva"
        cancelLabel="Volver"
        busy={actionBusy}
        onClose={() => setCancelConfirmOpen(false)}
        onConfirm={doCancel}
      />
    </div>
  );
}
