import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, RefreshCw, Trash2, AlertTriangle, CheckCircle2 } from "lucide-react";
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
import { listProducts, type ProductDto } from "@/modules/commerce/services/commerceService";
import {
  createBookingService,
  deleteBookingService,
  listAvailabilitySchedules,
  listBookingResources,
  listBookingServices,
  updateBookingService,
  type AvailabilityScheduleDto,
  type BookingQuestionDto,
  type BookingResourceDto,
  type BookingServiceDto,
  type PolicyDto,
  type ServiceInput,
} from "../services/bookingsService";
import { BOOKING_MODALITY_LABELS, fieldClass, formatMoneyCents, labelClass } from "../utils";

interface FormState extends ServiceInput {
  productId: string;
}

function taxStatusLabel(taxConfig: unknown): string {
  if (!taxConfig || typeof taxConfig !== "object") return "Sin configurar";
  const config = taxConfig as { taxable?: boolean; taxRateBps?: number };
  if (config.taxable === false) return "No gravado";
  return typeof config.taxRateBps === "number" ? "Configurado" : "Incompleto";
}

function defaultForm(productId = ""): FormState {
  return {
    productId,
    durationMinutes: 60,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    modality: "VIRTUAL",
    capacity: 1,
    availabilityScheduleId: null,
    minNoticeMinutes: 60,
    maxHorizonDays: 60,
    slotIntervalMinutes: 30,
    cancellationPolicy: { allowCustomerCancellation: false, allowCustomerReschedule: false, minNoticeMinutes: 240, maxReschedules: 1, isTestPolicy: false, text: "" },
    reschedulePolicy: { allowCustomerReschedule: false, minNoticeMinutes: 240, maxReschedules: 1, isTestPolicy: false, text: "" },
    confirmationRequirements: { requiresPayment: true, autoConfirmOnPayment: true, requiresManualApproval: false },
    reminderOffsetsMinutes: [1440, 60],
    followUpDelayMinutes: null,
    meetingProvider: "MANUAL",
    active: true,
    isTestData: false,
    internalNotes: "",
    resourceIds: [],
    questions: [],
  };
}

function fromService(service: BookingServiceDto): FormState {
  return {
    productId: service.productId,
    durationMinutes: service.durationMinutes,
    bufferBeforeMinutes: service.bufferBeforeMinutes,
    bufferAfterMinutes: service.bufferAfterMinutes,
    modality: service.modality as FormState["modality"],
    capacity: service.capacity,
    availabilityScheduleId: service.availabilityScheduleId,
    minNoticeMinutes: service.minNoticeMinutes,
    maxHorizonDays: service.maxHorizonDays,
    slotIntervalMinutes: service.slotIntervalMinutes,
    cancellationPolicy: (service.cancellationPolicy ?? null) as PolicyDto | null,
    reschedulePolicy: (service.reschedulePolicy ?? null) as PolicyDto | null,
    confirmationRequirements: service.confirmationRequirements ?? null,
    reminderOffsetsMinutes: Array.isArray(service.reminderOffsetsMinutes) ? service.reminderOffsetsMinutes : [],
    followUpDelayMinutes: service.followUpDelayMinutes,
    meetingProvider: service.meetingProvider,
    active: service.active,
    isTestData: service.isTestData,
    internalNotes: service.internalNotes ?? "",
    resourceIds: service.resourceIds,
    questions: service.questions.map((q) => ({ ...q, options: Array.isArray(q.options) ? q.options : [] })),
  };
}

export default function ServicesPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showError, showSuccess } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [services, setServices] = useState<BookingServiceDto[]>([]);
  const [summary, setSummary] = useState({ total: 0, complete: 0, incomplete: 0, active: 0 });
  const [meetingProviders, setMeetingProviders] = useState<Array<{ id: string; label: string; implemented: boolean }>>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [resources, setResources] = useState<BookingResourceDto[]>([]);
  const [schedules, setSchedules] = useState<AvailabilityScheduleDto[]>([]);
  const [editing, setEditing] = useState<BookingServiceDto | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<FormState>(defaultForm());
  const [questionOptionsDraft, setQuestionOptionsDraft] = useState<Record<number, string>>({});
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<BookingServiceDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      const [servicesRes, productsRes, resourcesRes, schedulesRes] = await Promise.all([
        listBookingServices(scope),
        listProducts(scope, { type: "BOOKABLE_SERVICE", pageSize: 100 }),
        listBookingResources(scope),
        listAvailabilitySchedules(scope),
      ]);
      setServices(servicesRes.data);
      setSummary(servicesRes.summary);
      setMeetingProviders(servicesRes.meetingProviders);
      setProducts(productsRes.data);
      setResources(resourcesRes);
      setSchedules(schedulesRes);
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible cargar los servicios."));
    } finally {
      setLoading(false);
    }
  }, [ready, scope, showError]);

  useEffect(() => { void load(); }, [load]);

  const filtered = services.filter((service) => {
    if (!search.trim()) return true;
    const needle = search.trim().toLowerCase();
    return service.commercial.name.toLowerCase().includes(needle) || service.product.slug.toLowerCase().includes(needle);
  });

  const openCreate = () => {
    setEditing(null);
    const linked = new Set(services.map((s) => s.productId));
    const available = products.find((p) => !linked.has(p.id));
    setForm(defaultForm(available?.id ?? ""));
    setQuestionOptionsDraft({});
    setModalOpen(true);
  };

  const openEdit = (service: BookingServiceDto) => {
    setEditing(service);
    setForm(fromService(service));
    const drafts: Record<number, string> = {};
    service.questions.forEach((q, index) => { drafts[index] = (q.options ?? []).join(", "); });
    setQuestionOptionsDraft(drafts);
    setModalOpen(true);
  };

  const updateQuestion = (index: number, patch: Partial<BookingQuestionDto>) => {
    setForm((prev) => ({ ...prev, questions: prev.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)) }));
  };

  const addQuestion = () => {
    setForm((prev) => ({ ...prev, questions: [...prev.questions, { label: "", type: "SHORT_TEXT", required: false, options: [], maxLength: null, helpText: "", active: true }] }));
  };

  const removeQuestion = (index: number) => {
    setForm((prev) => ({ ...prev, questions: prev.questions.filter((_, i) => i !== index).map((q) => ({ ...q })) }));
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload: ServiceInput = {
        ...form,
        productId: form.productId,
        internalNotes: form.internalNotes?.trim() || null,
        cancellationPolicy: form.cancellationPolicy?.text || form.cancellationPolicy?.allowCustomerCancellation || form.cancellationPolicy?.allowCustomerReschedule ? form.cancellationPolicy : null,
        reschedulePolicy: form.reschedulePolicy?.text || form.reschedulePolicy?.allowCustomerReschedule ? form.reschedulePolicy : null,
        reminderOffsetsMinutes: form.reminderOffsetsMinutes && form.reminderOffsetsMinutes.length ? form.reminderOffsetsMinutes : null,
        questions: form.questions.map((q, index) => ({
          id: q.id,
          key: q.key ?? null,
          label: q.label.trim(),
          helpText: q.helpText?.trim() || null,
          type: q.type,
          required: q.required,
          options: q.type === "SINGLE_SELECT" || q.type === "MULTI_SELECT" ? (questionOptionsDraft[index] ?? (q.options ?? []).join(", ")).split(",").map((s) => s.trim()).filter(Boolean) : null,
          maxLength: q.maxLength ?? null,
          position: index,
          active: q.active,
        })),
      };
      if (!payload.productId) { showError("Selecciona un producto BOOKABLE_SERVICE."); return; }
      if (editing) {
        await updateBookingService(scope, editing.id, payload);
        showSuccess("Servicio actualizado.");
      } else {
        await createBookingService(scope, payload);
        showSuccess("Servicio creado.");
      }
      setModalOpen(false);
      await load();
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible guardar el servicio."));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteBookingService(scope, deleteTarget.id);
      showSuccess("Servicio eliminado.");
      setDeleteTarget(null);
      await load();
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible eliminar el servicio."));
    } finally { setDeleting(false); }
  };

  const selectedProduct = products.find((p) => p.id === form.productId);
  const linkedProductIds = new Set(services.filter((s) => s.id !== editing?.id).map((s) => s.productId));
  const availableProducts = products.filter((p) => !linkedProductIds.has(p.id));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Servicios"
        subtitle="Configuración operativa de servicios reservables. El nombre, descripción y precio comercial se leen siempre desde Productos."
        action={<div className="flex gap-2"><ActionButton variant="secondary" onClick={() => void load()}><RefreshCw className="h-4 w-4" />Actualizar</ActionButton><ActionButton onClick={openCreate}><Plus className="h-4 w-4" />Nuevo servicio</ActionButton></div>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Total", value: summary.total },
          { label: "Completos", value: summary.complete },
          { label: "Incompletos", value: summary.incomplete },
          { label: "Activos", value: summary.active },
        ].map((item) => (
          <Card key={item.label} hover={false} className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{item.label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{item.value}</p>
          </Card>
        ))}
      </div>

      <Card hover={false} className="p-4 sm:p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input aria-label="Buscar servicio" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre o slug…" className={`${fieldClass()} sm:max-w-sm`} />
          <p className="text-xs text-slate-500 dark:text-slate-400">Los servicios incompletos se marcan claramente y no pueden generar reservas comerciales.</p>
        </div>
        {loading ? <SkeletonLoader count={4} /> : filtered.length === 0 ? (
          <EmptyState title="Sin servicios configurados" description="Crea una configuración para un producto de tipo BOOKABLE_SERVICE." />
        ) : (
          <div className="space-y-3">
            {filtered.map((service) => (
              <article key={service.id} className={`rounded-xl border p-4 transition-colors ${service.completeness.complete ? "border-slate-200 dark:border-slate-800" : "border-amber-300 bg-amber-50/40 dark:border-amber-500/40 dark:bg-amber-500/5"}`}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">{service.commercial.name}</h3>
                      {service.completeness.complete ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="h-3 w-3" />Completo</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200"><AlertTriangle className="h-3 w-3" />Incompleto</span>
                      )}
                      {!service.active && <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">Inactivo</span>}
                      {service.isTestData && <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">Datos de desarrollo</span>}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{service.product.slug} · {service.product.status} · {service.product.currency} {formatMoneyCents(service.commercial.priceCents, service.commercial.currency)}</p>
                    <div className="mt-3 grid gap-2 text-xs text-slate-600 dark:text-slate-300 sm:grid-cols-2 lg:grid-cols-4">
                      <div><span className="font-semibold text-slate-500 dark:text-slate-400">Duración:</span> {service.durationMinutes > 0 ? `${service.durationMinutes} min` : "Pendiente"}</div>
                      <div><span className="font-semibold text-slate-500 dark:text-slate-400">Modalidad:</span> {BOOKING_MODALITY_LABELS[service.modality] ?? service.modality}</div>
                      <div><span className="font-semibold text-slate-500 dark:text-slate-400">Recursos:</span> {service.resources.length ? service.resources.map((r) => r.name).join(", ") : "Sin asignar"}</div>
                      <div><span className="font-semibold text-slate-500 dark:text-slate-400">Horario:</span> {service.availabilitySchedule?.name ?? "Sin horario"}</div>
                    </div>
                    {service.completeness.issues.length > 0 && (
                      <ul className="mt-3 space-y-1 text-xs">
                        {service.completeness.blockingIssues.map((issue) => (
                          <li key={issue.code} className="flex items-start gap-1.5 text-amber-800 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />{issue.message}</li>
                        ))}
                        {service.completeness.warnings.map((issue) => (
                          <li key={issue.code} className="text-slate-500 dark:text-slate-400">Aviso: {issue.message}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <ActionButton size="sm" variant="secondary" onClick={() => openEdit(service)}><Pencil className="h-3.5 w-3.5" />Editar</ActionButton>
                    <ActionButton size="sm" variant="danger" onClick={() => setDeleteTarget(service)}><Trash2 className="h-3.5 w-3.5" />Eliminar</ActionButton>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Editar servicio · ${editing.commercial.name}` : "Nuevo servicio"} size="screen">
        <div className="space-y-6">
          <section className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className={labelClass()} htmlFor="service-product">Producto comercial asociado (BOOKABLE_SERVICE)</label>
              <select id="service-product" value={form.productId} disabled={Boolean(editing)} onChange={(e) => setForm({ ...form, productId: e.target.value })} className={fieldClass()}>
                <option value="">Selecciona un producto…</option>
                {(editing ? availableProducts : availableProducts).map((product) => (
                  <option key={product.id} value={product.id}>{product.name} · {product.sku ?? product.slug}</option>
                ))}
              </select>
              {editing && <p className="mt-1 text-xs text-slate-500">El producto comercial asociado no se cambia desde esta edición para preservar reservas históricas.</p>}
            </div>
            {(selectedProduct || editing) && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-800 dark:bg-slate-800/40 md:col-span-2">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Información comercial (solo lectura desde Productos)</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div><span className="text-slate-500">Nombre:</span> <strong>{editing ? editing.commercial.name : selectedProduct?.name}</strong></div>
                  <div><span className="text-slate-500">Precio:</span> <strong>{formatMoneyCents(editing ? editing.commercial.priceCents : selectedProduct?.priceCents, editing ? editing.commercial.currency : selectedProduct?.currency)}</strong></div>
                  <div><span className="text-slate-500">Estado producto:</span> <strong>{editing ? editing.product.status : selectedProduct?.status}</strong></div>
                  <div><span className="text-slate-500">Impuesto:</span> <strong>{taxStatusLabel(editing ? editing.commercial.taxConfig : selectedProduct?.taxConfig)}</strong></div>
                </div>
                {editing && !editing.completeness.complete && (
                  <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                    <p className="font-semibold">Este servicio aún no puede recibir reservas:</p>
                    <ul className="mt-1 list-disc pl-5">{editing.completeness.blockingIssues.map((issue) => <li key={issue.code}>{issue.message}</li>)}</ul>
                  </div>
                )}
              </div>
            )}
            <div>
              <label className={labelClass()} htmlFor="service-duration">Duración (minutos) · 0 = pendiente</label>
              <input id="service-duration" type="number" min={0} max={1440} value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })} className={fieldClass()} />
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-modality">Modalidad</label>
              <select id="service-modality" value={form.modality} onChange={(e) => setForm({ ...form, modality: e.target.value as FormState["modality"] })} className={fieldClass()}>
                {Object.entries(BOOKING_MODALITY_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-buffer-before">Preparación anterior (min)</label>
              <input id="service-buffer-before" type="number" min={0} max={240} value={form.bufferBeforeMinutes} onChange={(e) => setForm({ ...form, bufferBeforeMinutes: Number(e.target.value) })} className={fieldClass()} />
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-buffer-after">Descanso posterior (min)</label>
              <input id="service-buffer-after" type="number" min={0} max={240} value={form.bufferAfterMinutes} onChange={(e) => setForm({ ...form, bufferAfterMinutes: Number(e.target.value) })} className={fieldClass()} />
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-capacity">Capacidad (fase inicial: 1)</label>
              <input id="service-capacity" type="number" min={1} max={100} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} className={fieldClass()} />
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-schedule">Horario de disponibilidad del servicio</label>
              <select id="service-schedule" value={form.availabilityScheduleId ?? ""} onChange={(e) => setForm({ ...form, availabilityScheduleId: e.target.value || null })} className={fieldClass()}>
                <option value="">Usar horario del recurso</option>
                {schedules.map((schedule) => <option key={schedule.id} value={schedule.id}>{schedule.name} · {schedule.timezone}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-min-notice">Anticipación mínima (min)</label>
              <input id="service-min-notice" type="number" min={0} value={form.minNoticeMinutes} onChange={(e) => setForm({ ...form, minNoticeMinutes: Number(e.target.value) })} className={fieldClass()} />
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-horizon">Horizonte máximo (días)</label>
              <input id="service-horizon" type="number" min={1} max={730} value={form.maxHorizonDays} onChange={(e) => setForm({ ...form, maxHorizonDays: Number(e.target.value) })} className={fieldClass()} />
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-interval">Intervalo entre horarios (min)</label>
              <input id="service-interval" type="number" min={5} max={240} value={form.slotIntervalMinutes} onChange={(e) => setForm({ ...form, slotIntervalMinutes: Number(e.target.value) })} className={fieldClass()} />
            </div>
            <div>
              <label className={labelClass()} htmlFor="service-meeting-provider">Proveedor de reunión</label>
              <select id="service-meeting-provider" value={form.meetingProvider} onChange={(e) => setForm({ ...form, meetingProvider: e.target.value })} className={fieldClass()}>
                {meetingProviders.map((provider) => <option key={provider.id} value={provider.id} disabled={!provider.implemented}>{provider.label}{provider.implemented ? "" : " (sin integración)"}</option>)}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-5 pt-5">
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Servicio activo</label>
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300"><input type="checkbox" checked={form.isTestData} onChange={(e) => setForm({ ...form, isTestData: e.target.checked })} /> Datos de desarrollo</label>
            </div>
          </section>

          <section>
            <h3 className="mb-2 font-display text-base font-bold text-slate-900 dark:text-slate-100">Profesionales / recursos responsables</h3>
            {resources.length === 0 ? <p className="text-sm text-amber-700 dark:text-amber-300">No hay recursos configurados. Créalos en Disponibilidad.</p> : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {resources.map((resource) => (
                  <label key={resource.id} className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
                    <input type="checkbox" checked={form.resourceIds.includes(resource.id)} onChange={(e) => setForm({ ...form, resourceIds: e.target.checked ? [...form.resourceIds, resource.id] : form.resourceIds.filter((id) => id !== resource.id) })} />
                    <span><strong className="block text-slate-800 dark:text-slate-100">{resource.name}</strong><span className="text-xs text-slate-500">{resource.type} · {resource.timezone}{resource.active ? "" : " · inactivo"}</span></span>
                  </label>
                ))}
              </div>
            )}
          </section>

          <section className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="mb-3 font-display text-base font-bold text-slate-900 dark:text-slate-100">Política de cancelación</h3>
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form.cancellationPolicy?.allowCustomerCancellation)} onChange={(e) => setForm({ ...form, cancellationPolicy: { ...(form.cancellationPolicy ?? {}), allowCustomerCancellation: e.target.checked } })} /> Permitir cancelación por el comprador</label>
                <div><label className={labelClass()}>Anticipación mínima (min)</label><input type="number" min={0} value={form.cancellationPolicy?.minNoticeMinutes ?? 0} onChange={(e) => setForm({ ...form, cancellationPolicy: { ...(form.cancellationPolicy ?? {}), minNoticeMinutes: Number(e.target.value) } })} className={fieldClass()} /></div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form.cancellationPolicy?.isTestPolicy)} onChange={(e) => setForm({ ...form, cancellationPolicy: { ...(form.cancellationPolicy ?? {}), isTestPolicy: e.target.checked } })} /> Política de prueba (desarrollo)</label>
                <div><label className={labelClass()}>Texto de política</label><textarea rows={2} value={form.cancellationPolicy?.text ?? ""} onChange={(e) => setForm({ ...form, cancellationPolicy: { ...(form.cancellationPolicy ?? {}), text: e.target.value } })} className={fieldClass()} /></div>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="mb-3 font-display text-base font-bold text-slate-900 dark:text-slate-100">Política de reprogramación</h3>
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form.reschedulePolicy?.allowCustomerReschedule)} onChange={(e) => setForm({ ...form, reschedulePolicy: { ...(form.reschedulePolicy ?? {}), allowCustomerReschedule: e.target.checked } })} /> Permitir reprogramación por el comprador</label>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelClass()}>Anticipación mínima (min)</label><input type="number" min={0} value={form.reschedulePolicy?.minNoticeMinutes ?? 0} onChange={(e) => setForm({ ...form, reschedulePolicy: { ...(form.reschedulePolicy ?? {}), minNoticeMinutes: Number(e.target.value) } })} className={fieldClass()} /></div>
                  <div><label className={labelClass()}>Máx. reprogramaciones</label><input type="number" min={0} value={form.reschedulePolicy?.maxReschedules ?? 1} onChange={(e) => setForm({ ...form, reschedulePolicy: { ...(form.reschedulePolicy ?? {}), maxReschedules: Number(e.target.value) } })} className={fieldClass()} /></div>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form.reschedulePolicy?.isTestPolicy)} onChange={(e) => setForm({ ...form, reschedulePolicy: { ...(form.reschedulePolicy ?? {}), isTestPolicy: e.target.checked } })} /> Política de prueba (desarrollo)</label>
                <div><label className={labelClass()}>Texto de política</label><textarea rows={2} value={form.reschedulePolicy?.text ?? ""} onChange={(e) => setForm({ ...form, reschedulePolicy: { ...(form.reschedulePolicy ?? {}), text: e.target.value } })} className={fieldClass()} /></div>
              </div>
            </div>
          </section>

          <section className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="mb-3 font-display text-base font-bold text-slate-900 dark:text-slate-100">Requisitos de confirmación</h3>
              <div className="space-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={form.confirmationRequirements?.requiresPayment !== false} onChange={(e) => setForm({ ...form, confirmationRequirements: { ...(form.confirmationRequirements ?? {}), requiresPayment: e.target.checked } })} /> Requiere pago</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={form.confirmationRequirements?.autoConfirmOnPayment !== false} onChange={(e) => setForm({ ...form, confirmationRequirements: { ...(form.confirmationRequirements ?? {}), autoConfirmOnPayment: e.target.checked } })} /> Confirmar automáticamente tras pago</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(form.confirmationRequirements?.requiresManualApproval)} onChange={(e) => setForm({ ...form, confirmationRequirements: { ...(form.confirmationRequirements ?? {}), requiresManualApproval: e.target.checked } })} /> Aprobación administrativa requerida</label>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="mb-3 font-display text-base font-bold text-slate-900 dark:text-slate-100">Recordatorios</h3>
              <div><label className={labelClass()}>Minutos antes (separados por coma)</label><input value={(form.reminderOffsetsMinutes ?? []).join(", ")} onChange={(e) => setForm({ ...form, reminderOffsetsMinutes: e.target.value.split(",").map((v) => Number(v.trim())).filter((v) => Number.isFinite(v) && v >= 0) })} placeholder="1440, 60" className={fieldClass()} /></div>
              <div className="mt-3"><label className={labelClass()}>Seguimiento posterior (min, opcional)</label><input type="number" min={0} value={form.followUpDelayMinutes ?? ""} onChange={(e) => setForm({ ...form, followUpDelayMinutes: e.target.value === "" ? null : Number(e.target.value) })} className={fieldClass()} /></div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="mb-3 font-display text-base font-bold text-slate-900 dark:text-slate-100">Notas internas</h3>
              <textarea rows={5} value={form.internalNotes ?? ""} onChange={(e) => setForm({ ...form, internalNotes: e.target.value })} className={fieldClass()} placeholder="Solo visibles para administración" />
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">Preguntas adicionales del formulario</h3>
              <ActionButton size="sm" variant="secondary" onClick={addQuestion}><Plus className="h-3.5 w-3.5" />Agregar pregunta</ActionButton>
            </div>
            {form.questions.length === 0 ? <p className="text-sm text-slate-500">Sin preguntas adicionales.</p> : (
              <div className="space-y-3">
                {form.questions.map((question, index) => (
                  <div key={question.id ?? index} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <div className="grid gap-3 md:grid-cols-12">
                      <div className="md:col-span-5"><label className={labelClass()}>Pregunta</label><input value={question.label} onChange={(e) => updateQuestion(index, { label: e.target.value })} className={fieldClass()} /></div>
                      <div className="md:col-span-3"><label className={labelClass()}>Tipo</label><select value={question.type} onChange={(e) => updateQuestion(index, { type: e.target.value as BookingQuestionDto["type"] })} className={fieldClass()}><option value="SHORT_TEXT">Texto corto</option><option value="LONG_TEXT">Texto largo</option><option value="SINGLE_SELECT">Selección individual</option><option value="MULTI_SELECT">Selección múltiple</option><option value="CHECKBOX">Confirmación</option></select></div>
                      <div className="md:col-span-2"><label className={labelClass()}>Máx. caracteres</label><input type="number" min={1} value={question.maxLength ?? ""} onChange={(e) => updateQuestion(index, { maxLength: e.target.value ? Number(e.target.value) : null })} className={fieldClass()} /></div>
                      <div className="flex items-end gap-3 md:col-span-2">
                        <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={question.required} onChange={(e) => updateQuestion(index, { required: e.target.checked })} />Obligatoria</label>
                        <ActionButton size="sm" variant="danger" onClick={() => removeQuestion(index)}><Trash2 className="h-3.5 w-3.5" /></ActionButton>
                      </div>
                      {(question.type === "SINGLE_SELECT" || question.type === "MULTI_SELECT") && (
                        <div className="md:col-span-12"><label className={labelClass()}>Opciones (separadas por coma)</label><input value={questionOptionsDraft[index] ?? (question.options ?? []).join(", ")} onChange={(e) => { setQuestionOptionsDraft({ ...questionOptionsDraft, [index]: e.target.value }); updateQuestion(index, { options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) }); }} className={fieldClass()} /></div>
                      )}
                      <div className="md:col-span-12"><label className={labelClass()}>Texto de ayuda (opcional)</label><input value={question.helpText ?? ""} onChange={(e) => updateQuestion(index, { helpText: e.target.value })} className={fieldClass()} /></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">No solicites números de pasaporte, documentos de identidad, información financiera ni archivos sensibles innecesarios.</p>
          </section>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <ActionButton variant="secondary" onClick={() => setModalOpen(false)}>Cancelar</ActionButton>
            <ActionButton onClick={() => void save()} disabled={saving}>{saving ? "Guardando…" : editing ? "Guardar cambios" : "Crear servicio"}</ActionButton>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar servicio"
        message={deleteTarget ? <>¿Eliminar la configuración de <strong>{deleteTarget.commercial.name}</strong>? Si tiene reservas, desactívalo en su lugar.</> : ""}
        confirmLabel="Eliminar servicio"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={remove}
      />
    </div>
  );
}
