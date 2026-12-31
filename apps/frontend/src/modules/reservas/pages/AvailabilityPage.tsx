import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarOff, Clock, Pencil, Plus, RefreshCw, Trash2, UserRound } from "lucide-react";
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
import {
  createAvailabilityException,
  createAvailabilitySchedule,
  createBookingResource,
  deleteAvailabilityException,
  deleteAvailabilitySchedule,
  deleteBookingResource,
  listAvailabilityExceptions,
  listAvailabilitySchedules,
  listBookingResources,
  listBookingServices,
  updateAvailabilityException,
  updateAvailabilitySchedule,
  updateBookingResource,
  type AvailabilityExceptionDto,
  type AvailabilityRuleDto,
  type AvailabilityScheduleDto,
  type BookingResourceDto,
  type BookingServiceDto,
  type ExceptionInput,
  type ResourceInput,
  type ScheduleInput,
} from "../services/bookingsService";
import { DAY_LABELS, EXCEPTION_TYPE_LABELS, RESOURCE_TYPE_LABELS, fieldClass, labelClass, minutesToTime, timeToMinutes } from "../utils";

const TIMEZONES = ["America/Guayaquil", "America/New_York", "America/Los_Angeles", "America/Chicago", "America/Mexico_City", "America/Bogota", "America/Lima", "America/Santiago", "America/Sao_Paulo", "Europe/Madrid", "Europe/London", "UTC"];

function defaultResource(): ResourceInput {
  return { name: "", type: "PERSON", description: "", email: "", timezone: "America/Guayaquil", capacity: 1, active: true, isTestData: false, availabilityScheduleId: null };
}
function defaultSchedule(): ScheduleInput {
  const rules: AvailabilityRuleDto[] = [1, 2, 3, 4, 5].flatMap((dayOfWeek) => [
    { dayOfWeek, startMinute: 9 * 60, endMinute: 12 * 60, label: "Mañana" },
    { dayOfWeek, startMinute: 14 * 60, endMinute: 17 * 60, label: "Tarde" },
  ]);
  return { name: "", description: "", timezone: "America/Guayaquil", active: true, isTestData: false, rules };
}
function defaultException(scheduleId = ""): ExceptionInput {
  const today = new Date().toISOString().slice(0, 10);
  return { scheduleId, type: "UNAVAILABLE", startDate: today, endDate: today, startMinute: null, endMinute: null, resourceId: null, serviceId: null, reason: "", isTestData: false };
}

type Tab = "resources" | "schedules" | "exceptions";

export default function AvailabilityPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showError, showSuccess } = useToast();
  const [tab, setTab] = useState<Tab>("schedules");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resources, setResources] = useState<BookingResourceDto[]>([]);
  const [schedules, setSchedules] = useState<AvailabilityScheduleDto[]>([]);
  const [exceptions, setExceptions] = useState<AvailabilityExceptionDto[]>([]);
  const [services, setServices] = useState<BookingServiceDto[]>([]);

  const [resourceModal, setResourceModal] = useState(false);
  const [editingResource, setEditingResource] = useState<BookingResourceDto | null>(null);
  const [resourceForm, setResourceForm] = useState<ResourceInput>(defaultResource());

  const [scheduleModal, setScheduleModal] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<AvailabilityScheduleDto | null>(null);
  const [scheduleForm, setScheduleForm] = useState<ScheduleInput>(defaultSchedule());

  const [exceptionModal, setExceptionModal] = useState(false);
  const [editingException, setEditingException] = useState<AvailabilityExceptionDto | null>(null);
  const [exceptionForm, setExceptionForm] = useState<ExceptionInput>(defaultException());
  const [partialTime, setPartialTime] = useState(false);
  const [timeDraft, setTimeDraft] = useState({ start: "09:00", end: "12:00" });
  const [pendingDelete, setPendingDelete] = useState<{ kind: "resource" | "schedule" | "exception"; id: string; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      const [resourcesRes, schedulesRes, exceptionsRes, servicesRes] = await Promise.all([
        listBookingResources(scope),
        listAvailabilitySchedules(scope),
        listAvailabilityExceptions(scope),
        listBookingServices(scope),
      ]);
      setResources(resourcesRes);
      setSchedules(schedulesRes);
      setExceptions(exceptionsRes);
      setServices(servicesRes.data);
      setExceptionForm((prev) => (prev.scheduleId ? prev : defaultException(schedulesRes[0]?.id ?? "")));
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible cargar la disponibilidad."));
    } finally {
      setLoading(false);
    }
  }, [ready, scope, showError]);
  useEffect(() => { void load(); }, [load]);

  const serviceName = (id?: string | null) => services.find((s) => s.id === id)?.commercial.name ?? null;
  const resourceName = (id?: string | null) => resources.find((r) => r.id === id)?.name ?? null;
  const scheduleName = (id?: string | null) => schedules.find((s) => s.id === id)?.name ?? null;

  const openResourceCreate = () => { setEditingResource(null); setResourceForm(defaultResource()); setResourceModal(true); };
  const openResourceEdit = (resource: BookingResourceDto) => {
    setEditingResource(resource);
    setResourceForm({ name: resource.name, type: resource.type, description: resource.description ?? "", email: resource.email ?? "", timezone: resource.timezone, capacity: resource.capacity, active: resource.active, isTestData: resource.isTestData, availabilityScheduleId: resource.availabilityScheduleId ?? null });
    setResourceModal(true);
  };
  const saveResource = async () => {
    setSaving(true);
    try {
      if (editingResource) await updateBookingResource(scope, editingResource.id, resourceForm);
      else await createBookingResource(scope, resourceForm);
      showSuccess("Recurso guardado.");
      setResourceModal(false);
      await load();
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible guardar el recurso.")); } finally { setSaving(false); }
  };
  const removeResource = (resource: BookingResourceDto) => setPendingDelete({ kind: "resource", id: resource.id, label: `el recurso "${resource.name}"` });

  const openScheduleCreate = () => { setEditingSchedule(null); setScheduleForm(defaultSchedule()); setScheduleModal(true); };
  const openScheduleEdit = (schedule: AvailabilityScheduleDto) => {
    setEditingSchedule(schedule);
    setScheduleForm({ name: schedule.name, description: schedule.description ?? "", timezone: schedule.timezone, active: schedule.active, isTestData: schedule.isTestData, rules: schedule.rules.map((r) => ({ ...r })) });
    setScheduleModal(true);
  };
  const addRule = (dayOfWeek: number) => setScheduleForm((prev) => ({ ...prev, rules: [...prev.rules, { dayOfWeek, startMinute: 9 * 60, endMinute: 17 * 60, label: "" }] }));
  const updateRule = (index: number, patch: Partial<AvailabilityRuleDto>) => setScheduleForm((prev) => ({ ...prev, rules: prev.rules.map((r, i) => (i === index ? { ...r, ...patch } : r)) }));
  const removeRule = (index: number) => setScheduleForm((prev) => ({ ...prev, rules: prev.rules.filter((_, i) => i !== index) }));
  const saveSchedule = async () => {
    setSaving(true);
    try {
      const payload = { ...scheduleForm, rules: scheduleForm.rules.map(({ dayOfWeek, startMinute, endMinute, label }) => ({ dayOfWeek, startMinute, endMinute, label })) };
      if (editingSchedule) await updateAvailabilitySchedule(scope, editingSchedule.id, payload);
      else await createAvailabilitySchedule(scope, payload);
      showSuccess("Horario guardado.");
      setScheduleModal(false);
      await load();
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible guardar el horario.")); } finally { setSaving(false); }
  };
  const removeSchedule = (schedule: AvailabilityScheduleDto) => setPendingDelete({ kind: "schedule", id: schedule.id, label: `el horario "${schedule.name}"` });

  const openExceptionCreate = () => {
    setEditingException(null);
    setExceptionForm(defaultException(schedules[0]?.id ?? ""));
    setPartialTime(false);
    setTimeDraft({ start: "09:00", end: "12:00" });
    setExceptionModal(true);
  };
  const openExceptionEdit = (exception: AvailabilityExceptionDto) => {
    setEditingException(exception);
    setPartialTime(exception.startMinute != null && exception.endMinute != null);
    setExceptionForm({ scheduleId: exception.scheduleId, resourceId: exception.resourceId ?? null, serviceId: exception.serviceId ?? null, type: exception.type, startDate: exception.startDate, endDate: exception.endDate, startMinute: exception.startMinute ?? null, endMinute: exception.endMinute ?? null, reason: exception.reason ?? "", isTestData: exception.isTestData });
    setTimeDraft({ start: minutesToTime(exception.startMinute ?? 540), end: minutesToTime(exception.endMinute ?? 720) });
    setExceptionModal(true);
  };
  const saveException = async () => {
    setSaving(true);
    try {
      const payload: ExceptionInput = {
        ...exceptionForm,
        startMinute: partialTime || exceptionForm.type === "CUSTOM_HOURS" ? timeToMinutes(timeDraft.start) : null,
        endMinute: partialTime || exceptionForm.type === "CUSTOM_HOURS" ? timeToMinutes(timeDraft.end) : null,
        endDate: exceptionForm.type === "CUSTOM_HOURS" ? exceptionForm.startDate : exceptionForm.endDate,
        reason: exceptionForm.reason?.trim() || null,
      };
      if (editingException) await updateAvailabilityException(scope, editingException.id, payload);
      else await createAvailabilityException(scope, payload);
      showSuccess("Excepción guardada.");
      setExceptionModal(false);
      await load();
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible guardar la excepción.")); } finally { setSaving(false); }
  };
  const removeException = (exception: AvailabilityExceptionDto) => setPendingDelete({ kind: "exception", id: exception.id, label: "esta excepción" });
  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      if (pendingDelete.kind === "resource") { await deleteBookingResource(scope, pendingDelete.id); showSuccess("Recurso eliminado."); }
      else if (pendingDelete.kind === "schedule") { await deleteAvailabilitySchedule(scope, pendingDelete.id); showSuccess("Horario eliminado."); }
      else { await deleteAvailabilityException(scope, pendingDelete.id); showSuccess("Excepción eliminada."); }
      setPendingDelete(null);
      await load();
    } catch (error) { showError(getApiErrorMessage(error, `No fue posible eliminar ${pendingDelete.label}.`)); }
    finally { setDeleting(false); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Disponibilidad"
        subtitle="Profesionales/recursos, horarios por zona horaria IANA y excepciones (pausas, vacaciones, bloqueos y horarios especiales)."
        action={<ActionButton variant="secondary" onClick={() => void load()}><RefreshCw className="h-4 w-4" />Actualizar</ActionButton>}
      />

      <div className="flex flex-wrap gap-2">
        {[
          { id: "schedules" as Tab, label: "Horarios", icon: Clock },
          { id: "resources" as Tab, label: "Profesionales y recursos", icon: UserRound },
          { id: "exceptions" as Tab, label: "Excepciones", icon: CalendarOff },
        ].map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${tab === id ? "border-[#390c0e] bg-[#390c0e] text-white dark:border-amber-300 dark:bg-amber-300 dark:text-slate-900" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>

      {loading ? <SkeletonLoader count={4} /> : tab === "schedules" && (
        <div className="space-y-4">
          <div className="flex justify-end"><ActionButton onClick={openScheduleCreate}><Plus className="h-4 w-4" />Nuevo horario</ActionButton></div>
          {schedules.length === 0 ? <EmptyState title="Sin horarios" description="Crea un horario con días laborales, intervalos y zona horaria." /> : schedules.map((schedule) => (
            <Card key={schedule.id} hover={false} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">{schedule.name}</h3>
                    <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">{schedule.timezone}</span>
                    {!schedule.active && <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-500">Inactivo</span>}
                    {schedule.isTestData && <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">Datos de desarrollo</span>}
                  </div>
                  {schedule.description && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{schedule.description}</p>}
                  <p className="mt-1 text-xs text-slate-500">{schedule.servicesCount} servicio(s) · {schedule.resourcesCount} recurso(s) · {schedule.exceptions.length} excepción(es)</p>
                </div>
                <div className="flex gap-2">
                  <ActionButton size="sm" variant="secondary" onClick={() => openScheduleEdit(schedule)}><Pencil className="h-3.5 w-3.5" />Editar</ActionButton>
                  <ActionButton size="sm" variant="danger" onClick={() => removeSchedule(schedule)}><Trash2 className="h-3.5 w-3.5" />Eliminar</ActionButton>
                </div>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
                {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                  const rules = schedule.rules.filter((r) => r.dayOfWeek === day).sort((a, b) => a.startMinute - b.startMinute);
                  return (
                    <div key={day} className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                      <p className="mb-1 font-semibold text-slate-700 dark:text-slate-200">{DAY_LABELS[day]}</p>
                      {rules.length === 0 ? <p className="text-slate-400">No laborable</p> : rules.map((r, index) => (
                        <p key={index} className="text-slate-600 dark:text-slate-300">{minutesToTime(r.startMinute)}–{minutesToTime(r.endMinute)}{r.label ? ` · ${r.label}` : ""}</p>
                      ))}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}

      {!loading && tab === "resources" && (
        <div className="space-y-4">
          <div className="flex justify-end"><ActionButton onClick={openResourceCreate}><Plus className="h-4 w-4" />Nuevo recurso</ActionButton></div>
          {resources.length === 0 ? <EmptyState title="Sin recursos" description="Crea profesionales, salas, espacios o equipos reservables." /> : (
            <Card hover={false} className="overflow-x-auto p-0">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400"><tr><th className="px-4 py-3">Recurso</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Zona horaria</th><th className="px-4 py-3">Horario</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3 text-right">Acciones</th></tr></thead>
                <tbody>
                  {resources.map((resource) => (
                    <tr key={resource.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <td className="px-4 py-3"><p className="font-semibold text-slate-800 dark:text-slate-100">{resource.name}</p><p className="text-xs text-slate-500">{resource.email || resource.description || "—"}</p></td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{RESOURCE_TYPE_LABELS[resource.type] ?? resource.type}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{resource.timezone}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{resource.scheduleName ?? "Sin horario"}</td>
                      <td className="px-4 py-3 space-x-1">{resource.active ? <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">Activo</span> : <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-500">Inactivo</span>}{resource.isTestData && <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">Dev</span>}</td>
                      <td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><ActionButton size="sm" variant="secondary" onClick={() => openResourceEdit(resource)}><Pencil className="h-3.5 w-3.5" /></ActionButton>                  <ActionButton size="sm" variant="danger" onClick={() => removeResource(resource)}><Trash2 className="h-3.5 w-3.5" /></ActionButton></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}

      {!loading && tab === "exceptions" && (
        <div className="space-y-4">
          <div className="flex justify-end"><ActionButton onClick={openExceptionCreate}><Plus className="h-4 w-4" />Nueva excepción</ActionButton></div>
          {exceptions.length === 0 ? <EmptyState title="Sin excepciones" description="Configura días no laborables, vacaciones, ausencias, pausas o horarios especiales." /> : (
            <Card hover={false} className="overflow-x-auto p-0">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400"><tr><th className="px-4 py-3">Horario</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Fechas</th><th className="px-4 py-3">Hora / Alcance</th><th className="px-4 py-3">Motivo</th><th className="px-4 py-3 text-right">Acciones</th></tr></thead>
                <tbody>
                  {exceptions.map((exception) => (
                    <tr key={exception.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-100">{scheduleName(exception.scheduleId) ?? exception.scheduleId}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{EXCEPTION_TYPE_LABELS[exception.type] ?? exception.type}{exception.isTestData ? " · Dev" : ""}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{exception.startDate}{exception.endDate !== exception.startDate ? ` → ${exception.endDate}` : ""}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{exception.startMinute != null && exception.endMinute != null ? `${minutesToTime(exception.startMinute)}–${minutesToTime(exception.endMinute)}` : "Día completo"}{exception.resourceId ? ` · ${resourceName(exception.resourceId)}` : ""}{exception.serviceId ? ` · ${serviceName(exception.serviceId)}` : ""}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{exception.reason || "—"}</td>
                      <td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><ActionButton size="sm" variant="secondary" onClick={() => openExceptionEdit(exception)}><Pencil className="h-3.5 w-3.5" /></ActionButton>                  <ActionButton size="sm" variant="danger" onClick={() => removeException(exception)}><Trash2 className="h-3.5 w-3.5" /></ActionButton></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}

      <Modal open={resourceModal} onClose={() => setResourceModal(false)} title={editingResource ? "Editar recurso" : "Nuevo recurso"} size="2xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className={labelClass()}>Nombre</label><input value={resourceForm.name} onChange={(e) => setResourceForm({ ...resourceForm, name: e.target.value })} className={fieldClass()} /></div>
          <div><label className={labelClass()}>Tipo</label><select value={resourceForm.type} onChange={(e) => setResourceForm({ ...resourceForm, type: e.target.value as ResourceInput["type"] })} className={fieldClass()}>{Object.entries(RESOURCE_TYPE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          <div><label className={labelClass()}>Correo (opcional)</label><input type="email" value={resourceForm.email ?? ""} onChange={(e) => setResourceForm({ ...resourceForm, email: e.target.value || null })} className={fieldClass()} /></div>
          <div><label className={labelClass()}>Zona horaria IANA</label><input list="resource-timezones" value={resourceForm.timezone} onChange={(e) => setResourceForm({ ...resourceForm, timezone: e.target.value })} className={fieldClass()} /><datalist id="resource-timezones">{TIMEZONES.map((tz) => <option key={tz} value={tz} />)}</datalist></div>
          <div><label className={labelClass()}>Horario de disponibilidad</label><select value={resourceForm.availabilityScheduleId ?? ""} onChange={(e) => setResourceForm({ ...resourceForm, availabilityScheduleId: e.target.value || null })} className={fieldClass()}><option value="">Sin horario asignado</option>{schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label className={labelClass()}>Capacidad</label><input type="number" min={1} value={resourceForm.capacity} onChange={(e) => setResourceForm({ ...resourceForm, capacity: Number(e.target.value) })} className={fieldClass()} /></div>
          <div className="sm:col-span-2"><label className={labelClass()}>Descripción</label><textarea rows={2} value={resourceForm.description ?? ""} onChange={(e) => setResourceForm({ ...resourceForm, description: e.target.value })} className={fieldClass()} /></div>
          <div className="flex gap-5 sm:col-span-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={resourceForm.active} onChange={(e) => setResourceForm({ ...resourceForm, active: e.target.checked })} />Activo</label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={resourceForm.isTestData} onChange={(e) => setResourceForm({ ...resourceForm, isTestData: e.target.checked })} />Datos de desarrollo</label></div>
        </div>
        <div className="mt-5 flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setResourceModal(false)}>Cancelar</ActionButton><ActionButton onClick={() => void saveResource()} disabled={saving}>{saving ? "Guardando…" : "Guardar recurso"}</ActionButton></div>
      </Modal>

      <Modal open={scheduleModal} onClose={() => setScheduleModal(false)} title={editingSchedule ? "Editar horario" : "Nuevo horario"} size="4xl">
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className={labelClass()}>Nombre</label><input value={scheduleForm.name} onChange={(e) => setScheduleForm({ ...scheduleForm, name: e.target.value })} className={fieldClass()} /></div>
            <div><label className={labelClass()}>Zona horaria IANA</label><input list="schedule-timezones" value={scheduleForm.timezone} onChange={(e) => setScheduleForm({ ...scheduleForm, timezone: e.target.value })} className={fieldClass()} /><datalist id="schedule-timezones">{TIMEZONES.map((tz) => <option key={tz} value={tz} />)}</datalist></div>
            <div className="sm:col-span-2"><label className={labelClass()}>Descripción</label><input value={scheduleForm.description ?? ""} onChange={(e) => setScheduleForm({ ...scheduleForm, description: e.target.value })} className={fieldClass()} /></div>
            <div className="flex gap-5 sm:col-span-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={scheduleForm.active} onChange={(e) => setScheduleForm({ ...scheduleForm, active: e.target.checked })} />Horario activo</label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={scheduleForm.isTestData} onChange={(e) => setScheduleForm({ ...scheduleForm, isTestData: e.target.checked })} />Datos de desarrollo</label></div>
          </div>
          <div>
            <h4 className="mb-2 font-display text-base font-bold text-slate-900 dark:text-slate-100">Intervalos por día (múltiples intervalos generan pausas)</h4>
            <div className="space-y-3">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                const indexed = scheduleForm.rules.map((rule, index) => ({ rule, index })).filter(({ rule }) => rule.dayOfWeek === day);
                return (
                  <div key={day} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{DAY_LABELS[day]}</p><ActionButton size="sm" variant="secondary" onClick={() => addRule(day)}><Plus className="h-3.5 w-3.5" />Intervalo</ActionButton></div>
                    {indexed.length === 0 ? <p className="text-xs text-slate-500">No laborable</p> : (
                      <div className="space-y-2">
                        {indexed.map(({ rule, index }) => (
                          <div key={index} className="grid gap-2 sm:grid-cols-12">
                            <input type="time" value={minutesToTime(rule.startMinute)} onChange={(e) => updateRule(index, { startMinute: timeToMinutes(e.target.value) })} className={`${fieldClass()} sm:col-span-3`} />
                            <input type="time" value={minutesToTime(rule.endMinute)} onChange={(e) => updateRule(index, { endMinute: timeToMinutes(e.target.value) })} className={`${fieldClass()} sm:col-span-3`} />
                            <input placeholder="Etiqueta (ej. Mañana)" value={rule.label ?? ""} onChange={(e) => updateRule(index, { label: e.target.value })} className={`${fieldClass()} sm:col-span-5`} />
                            <ActionButton size="sm" variant="danger" onClick={() => removeRule(index)} className="sm:col-span-1"><Trash2 className="h-3.5 w-3.5" /></ActionButton>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setScheduleModal(false)}>Cancelar</ActionButton><ActionButton onClick={() => void saveSchedule()} disabled={saving}>{saving ? "Guardando…" : "Guardar horario"}</ActionButton></div>
      </Modal>

      <Modal open={exceptionModal} onClose={() => setExceptionModal(false)} title={editingException ? "Editar excepción" : "Nueva excepción"} size="2xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className={labelClass()}>Horario</label><select value={exceptionForm.scheduleId} onChange={(e) => setExceptionForm({ ...exceptionForm, scheduleId: e.target.value })} className={fieldClass()}><option value="">Selecciona…</option>{schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label className={labelClass()}>Tipo</label><select value={exceptionForm.type} onChange={(e) => { const type = e.target.value as ExceptionInput["type"]; setExceptionForm({ ...exceptionForm, type, endDate: type === "CUSTOM_HOURS" ? exceptionForm.startDate : exceptionForm.endDate }); setPartialTime(type === "CUSTOM_HOURS" || type === "BLOCKED"); }} className={fieldClass()}>{Object.entries(EXCEPTION_TYPE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          <div><label className={labelClass()}>Fecha inicial</label><input type="date" value={exceptionForm.startDate} onChange={(e) => setExceptionForm({ ...exceptionForm, startDate: e.target.value, endDate: exceptionForm.type === "CUSTOM_HOURS" ? e.target.value : exceptionForm.endDate })} className={fieldClass()} /></div>
          <div><label className={labelClass()}>Fecha final</label><input type="date" value={exceptionForm.endDate} disabled={exceptionForm.type === "CUSTOM_HOURS"} onChange={(e) => setExceptionForm({ ...exceptionForm, endDate: e.target.value })} className={fieldClass()} /></div>
          <div><label className={labelClass()}>Recurso (opcional)</label><select value={exceptionForm.resourceId ?? ""} onChange={(e) => setExceptionForm({ ...exceptionForm, resourceId: e.target.value || null })} className={fieldClass()}><option value="">Todo el horario</option>{resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
          <div><label className={labelClass()}>Servicio (opcional)</label><select value={exceptionForm.serviceId ?? ""} onChange={(e) => setExceptionForm({ ...exceptionForm, serviceId: e.target.value || null })} className={fieldClass()}><option value="">Todos los servicios</option>{services.map((s) => <option key={s.id} value={s.id}>{s.commercial.name}</option>)}</select></div>
          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={partialTime} disabled={exceptionForm.type === "VACATION" || exceptionForm.type === "CUSTOM_HOURS"} onChange={(e) => setPartialTime(e.target.checked)} />Limitar a un intervalo horario (pausa/bloqueo parcial o horario personalizado)</label>
            {(partialTime || exceptionForm.type === "CUSTOM_HOURS") && (
              <div className="mt-2 grid grid-cols-2 gap-3"><div><label className={labelClass()}>Hora inicial</label><input type="time" value={timeDraft.start} onChange={(e) => setTimeDraft({ ...timeDraft, start: e.target.value })} className={fieldClass()} /></div><div><label className={labelClass()}>Hora final</label><input type="time" value={timeDraft.end} onChange={(e) => setTimeDraft({ ...timeDraft, end: e.target.value })} className={fieldClass()} /></div></div>
            )}
          </div>
          <div className="sm:col-span-2"><label className={labelClass()}>Motivo</label><input value={exceptionForm.reason ?? ""} onChange={(e) => setExceptionForm({ ...exceptionForm, reason: e.target.value })} placeholder="Ej. Vacaciones de prueba (desarrollo)" className={fieldClass()} /></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={exceptionForm.isTestData} onChange={(e) => setExceptionForm({ ...exceptionForm, isTestData: e.target.checked })} />Dato de desarrollo</label>
        </div>
        <div className="mt-5 flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setExceptionModal(false)}>Cancelar</ActionButton><ActionButton onClick={() => void saveException()} disabled={saving}>{saving ? "Guardando…" : "Guardar excepción"}</ActionButton></div>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Confirmar eliminación"
        message={pendingDelete ? <>¿Eliminar {pendingDelete.label}? Esta acción no se puede deshacer.</> : ""}
        confirmLabel="Eliminar"
        busy={deleting}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
