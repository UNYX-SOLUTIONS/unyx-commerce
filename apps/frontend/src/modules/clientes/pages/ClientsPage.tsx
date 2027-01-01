import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Building2, Plus, RefreshCw, Search } from "lucide-react";
import type { ModuleProfile, TenantStatus, TenantSummary } from "@unyx-commerce/shared-types";

import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import ActionButton from "@/components/common/ActionButton";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import EmptyState from "@/components/common/EmptyState";
import InputField from "@/components/common/InputField";
import Modal from "@/components/common/Modal";
import SlugField from "@/components/common/SlugField";
import TenantsTable from "@/modules/clientes/components/TenantsTable";
import { useTenant } from "@/hooks/useTenant";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { createTenant, updateTenant, updateTenantStatus, type TenantFormInput } from "@/modules/clientes/services/tenantService";

const TIMEZONES = ["America/Guayaquil", "America/Bogota", "America/Lima", "America/Mexico_City", "America/New_York", "UTC", "Europe/Madrid"];
const CURRENCIES = ["USD", "EUR", "COP", "PEN", "MXN", "CLP", "ARS"];
const MODULE_PROFILES: Array<{ id: ModuleProfile; label: string }> = [
  { id: "INFORMATIONAL", label: "Sitio informativo" },
  { id: "DIGITAL_STORE", label: "Tienda digital" },
  { id: "PHYSICAL_STORE", label: "Tienda física" },
  { id: "SERVICES", label: "Servicios" },
  { id: "BOOKINGS", label: "Reservas" },
  { id: "MIXED", label: "Modelo mixto" },
];

const emptyForm: TenantFormInput = {
  name: "",
  legalName: "",
  taxId: "",
  slug: "",
  contactEmail: "",
  contactPhone: "",
  country: "EC",
  currency: "USD",
  timezone: "America/Guayaquil",
  status: "ACTIVE",
};

export default function ClientsPage() {
  const { tenants, loading, error, refreshTenants, activateTenantSite } = useTenant();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showError, showSuccess } = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"ALL" | TenantStatus>("ALL");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TenantSummary | null>(null);
  const [form, setForm] = useState<TenantFormInput>(emptyForm);
  const [createSiteNow, setCreateSiteNow] = useState(false);
  const [siteForm, setSiteForm] = useState({ name: "", slug: "", domain: "", environment: "STAGING", moduleProfile: "INFORMATIONAL" as ModuleProfile });
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ tenant: TenantSummary; next: TenantStatus } | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  const debouncedSearch = useDebouncedValue(search);
  const normalizedSearch = debouncedSearch.trim().toLowerCase();

  useEffect(() => {
    if (searchParams.get("nuevo") === "1") {
      setEditing(null);
      setForm(emptyForm);
      setCreateSiteNow(false);
      setFormOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("nuevo");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const filteredTenants = useMemo(() => {
    return tenants.filter((tenant) => {
      const matchesStatus = status === "ALL" || tenant.status === status;
      if (!matchesStatus) return false;
      if (!normalizedSearch) return true;
      const haystack = [
        tenant.name,
        tenant.legalName || "",
        tenant.slug,
        tenant.taxId || "",
        tenant.contactEmail || "",
        ...tenant.sites.map((site) => `${site.name} ${site.domain || ""} ${site.slug || ""}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedSearch);
    });
  }, [normalizedSearch, status, tenants]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setCreateSiteNow(false);
    setSiteForm({ name: "", slug: "", domain: "", environment: "STAGING", moduleProfile: "INFORMATIONAL" });
    setFormOpen(true);
  };

  const openEdit = (tenant: TenantSummary) => {
    setEditing(tenant);
    setForm({
      name: tenant.name,
      legalName: tenant.legalName || "",
      taxId: tenant.taxId || "",
      slug: tenant.slug,
      contactEmail: tenant.contactEmail || "",
      contactPhone: tenant.contactPhone || "",
      country: tenant.country || "EC",
      currency: tenant.currency || "USD",
      timezone: tenant.timezone || "America/Guayaquil",
      status: tenant.status,
    });
    setCreateSiteNow(false);
    setFormOpen(true);
  };

  const submitForm = async () => {
    if (!form.name.trim() || !form.slug.trim()) {
      showError("Nombre comercial y slug son obligatorios.");
      return;
    }
    if (createSiteNow && (!siteForm.name.trim() || !siteForm.slug.trim())) {
      showError("Completa nombre y slug del sitio inicial o desactiva la creación del sitio.");
      return;
    }
    try {
      setSaving(true);
      if (editing) {
        const updated = await updateTenant(editing.id, form);
        await refreshTenants();
        showSuccess("Cliente actualizado correctamente.");
        setFormOpen(false);
        void updated;
      } else {
        const created = await createTenant({
          ...form,
          ...(createSiteNow ? { site: { name: siteForm.name.trim(), slug: siteForm.slug.trim(), domain: siteForm.domain.trim(), environment: siteForm.environment as "DEVELOPMENT" | "STAGING" | "PRODUCTION", moduleProfile: siteForm.moduleProfile } } : {}),
        });
        await refreshTenants();
        const createdSite = created.sites[0];
        if (createdSite) {
          activateTenantSite(created.id, createdSite.id);
          showSuccess("Cliente y sitio creados. Continuamos con la configuración funcional del sitio.");
          setFormOpen(false);
          navigate("/configuracion-inicial");
        } else {
          activateTenantSite(created.id, null);
          showSuccess("Cliente creado. Ahora puedes crear su primer sitio web.");
          setFormOpen(false);
          navigate(`/clientes/${created.id}/gestion?nuevoSitio=1`);
        }
      }
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible guardar el cliente."));
    } finally {
      setSaving(false);
    }
  };

  const executeStatusChange = async () => {
    if (!confirm) return;
    try {
      setStatusBusy(true);
      await updateTenantStatus(confirm.tenant.id, confirm.next);
      await refreshTenants();
      showSuccess(confirm.next === "SUSPENDED" ? "Cliente suspendido. Se conserva todo su historial." : "Cliente reactivado correctamente.");
      setConfirm(null);
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible cambiar el estado del cliente."));
    } finally {
      setStatusBusy(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Clientes"
        description="Empresas, sitios web y administradores gestionados desde UNYX Commerce"
        action={
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="secondary" size="sm" onClick={() => void refreshTenants()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Actualizar
            </ActionButton>
            <ActionButton size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Nuevo cliente
            </ActionButton>
          </div>
        }
      />

      <InfoBadge variant="info">
        Alta y administración de clientes sin intervención en base de datos. Cada cliente puede tener varios sitios web con módulos, administradores, almacenamiento y credenciales de integración propios.
      </InfoBadge>

      {error && <InfoBadge variant="error">{error}</InfoBadge>}

      <Card hover={false}>
        {!loading && tenants.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-10 w-10 text-slate-300" aria-hidden="true" />}
            title="Aún no hay clientes"
            description="Crea el primer cliente y su sitio web para comenzar a configurar contenidos, comercio o reservas desde cero."
            action={<ActionButton onClick={openCreate}><Plus className="h-4 w-4" />Crear primer cliente</ActionButton>}
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6 dark:border-slate-800 dark:bg-slate-950">
              <label className="relative w-full sm:max-w-sm">
                <span className="sr-only">Buscar cliente</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar por nombre, slug, RUC, sitio o correo..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
                />
              </label>
              <label className="w-full sm:w-48">
                <span className="sr-only">Filtrar por estado</span>
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value as "ALL" | TenantStatus)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
                >
                  <option value="ALL">Todos los estados</option>
                  <option value="ACTIVE">Activo</option>
                  <option value="PENDING">Pendiente</option>
                  <option value="SUSPENDED">Suspendido</option>
                </select>
              </label>
            </div>

            <div className="p-4 sm:p-5">
              {loading && tenants.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10">
                  <LoadingSpinner size="md" />
                  <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Cargando clientes...</p>
                </div>
              ) : (
                <>
                  <TenantsTable
                    tenants={filteredTenants}
                    emptyMessage={tenants.length === 0 ? "Todavía no hay clientes registrados." : "No hay clientes que coincidan con los filtros."}
                    onEdit={openEdit}
                    onManage={(tenant) => {
                      activateTenantSite(tenant.id, tenant.sites[0]?.id ?? null);
                      navigate(`/clientes/${tenant.id}/gestion`);
                    }}
                    onViewDashboard={(tenant) => {
                      activateTenantSite(tenant.id, tenant.sites[0]?.id ?? null);
                      navigate(`/clientes/${tenant.id}`);
                    }}
                    onToggleStatus={(tenant) => setConfirm({ tenant, next: tenant.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" })}
                  />
                  <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Mostrando <span className="font-bold">{filteredTenants.length}</span> de <span className="font-bold">{tenants.length}</span> cliente(s)
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </Card>

      <Modal open={formOpen} onClose={() => { if (!saving) setFormOpen(false); }} title={editing ? `Editar cliente · ${editing.name}` : "Nuevo cliente"} size="3xl">
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <InputField label="Nombre comercial" required value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="Paisajes de Pao" />
            <InputField label="Razón social" value={form.legalName || ""} onChange={(event) => setForm((prev) => ({ ...prev, legalName: event.target.value }))} placeholder="Razón social tributaria" />
            <InputField label="Identificación tributaria" value={form.taxId || ""} onChange={(event) => setForm((prev) => ({ ...prev, taxId: event.target.value }))} placeholder="RUC / NIT / Cédula" />
            <SlugField
              label="Slug único"
              required
              name={form.name}
              value={form.slug}
              onChange={(slug) => setForm((prev) => ({ ...prev, slug }))}
              autoFromName={!editing}
              takenSlugs={tenants.map((item) => item.slug)}
              excludeSlug={editing?.slug}
              placeholder="paisajes-de-pao"
              inputClassName="w-full rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-800 dark:bg-slate-900"
            />
            <InputField label="Correo de contacto" type="email" value={form.contactEmail || ""} onChange={(event) => setForm((prev) => ({ ...prev, contactEmail: event.target.value }))} placeholder="contacto@cliente.com" />
            <InputField label="Teléfono de contacto" value={form.contactPhone || ""} onChange={(event) => setForm((prev) => ({ ...prev, contactPhone: event.target.value }))} placeholder="+593 99 000 0000" />
            <label className="space-y-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              País (ISO 2)
              <input value={form.country} onChange={(event) => setForm((prev) => ({ ...prev, country: event.target.value.toUpperCase().slice(0, 2) }))} className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-800 dark:bg-slate-900" />
            </label>
            <label className="space-y-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Moneda
              <select value={form.currency} onChange={(event) => setForm((prev) => ({ ...prev, currency: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-800 dark:bg-slate-900">
                {CURRENCIES.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
              </select>
            </label>
            <label className="space-y-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Zona horaria
              <select value={form.timezone} onChange={(event) => setForm((prev) => ({ ...prev, timezone: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-800 dark:bg-slate-900">
                {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
              </select>
            </label>
            <label className="space-y-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Estado del cliente
              <select value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value as TenantStatus }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-800 dark:bg-slate-900">
                <option value="ACTIVE">Activo</option>
                <option value="PENDING">Pendiente</option>
                <option value="SUSPENDED">Suspendido</option>
              </select>
            </label>
          </div>

          {!editing && (
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={createSiteNow} onChange={(event) => setCreateSiteNow(event.target.checked)} className="mt-1 h-4 w-4" />
                <span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">Crear también el primer sitio web</span>
                  <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Recomendado: al guardar se seleccionará el sitio y se abrirá el asistente de configuración de 17 controles.</span>
                </span>
              </label>
              {createSiteNow && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <InputField label="Nombre del sitio" required value={siteForm.name} onChange={(event) => setSiteForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="Sitio principal" />
                  <SlugField
                    label="Slug del sitio"
                    required
                    name={siteForm.name}
                    value={siteForm.slug}
                    onChange={(slug) => setSiteForm((prev) => ({ ...prev, slug }))}
                    placeholder="sitio-principal"
                    inputClassName="w-full rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-800 dark:bg-slate-900"
                  />
                  <InputField label="Dominio principal" value={siteForm.domain} onChange={(event) => setSiteForm((prev) => ({ ...prev, domain: event.target.value.toLowerCase().trim() }))} placeholder="www.cliente.com" />
                  <label className="space-y-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Entorno
                    <select value={siteForm.environment} onChange={(event) => setSiteForm((prev) => ({ ...prev, environment: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal dark:border-slate-800 dark:bg-slate-900">
                      <option value="DEVELOPMENT">Desarrollo</option>
                      <option value="STAGING">Staging</option>
                      <option value="PRODUCTION">Producción</option>
                    </select>
                  </label>
                  <label className="space-y-2 text-sm font-semibold text-slate-900 dark:text-slate-100 sm:col-span-2">
                    Perfil modular inicial
                    <select value={siteForm.moduleProfile} onChange={(event) => setSiteForm((prev) => ({ ...prev, moduleProfile: event.target.value as ModuleProfile }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal dark:border-slate-800 dark:bg-slate-900">
                      {MODULE_PROFILES.map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
                    </select>
                  </label>
                </div>
              )}
            </div>
          )}

          {editing && (
            <p className="text-xs text-slate-500 dark:text-slate-400">Fecha de creación: {new Date(editing.createdAt).toLocaleString("es-EC")}. Los sitios, módulos, administradores y credenciales se gestionan desde “Gestionar”.</p>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <ActionButton variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</ActionButton>
            <ActionButton onClick={() => void submitForm()} disabled={saving}>{saving ? "Guardando..." : editing ? "Guardar cambios" : createSiteNow ? "Crear cliente y sitio" : "Crear cliente"}</ActionButton>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.next === "SUSPENDED" ? "Suspender cliente" : "Reactivar cliente"}
        message={
          confirm?.next === "SUSPENDED"
            ? `¿Suspender a ${confirm?.tenant.name}? Se impedirán nuevas operaciones comerciales en todos sus sitios y se invalidarán sesiones de administradores; la información histórica se conserva y podrás reactivarlo.`
            : `¿Reactivar a ${confirm?.tenant.name}? Sus sitios y administradores recuperarán la operación según la configuración existente.`
        }
        confirmLabel={confirm?.next === "SUSPENDED" ? "Suspender" : "Reactivar"}
        tone={confirm?.next === "SUSPENDED" ? "danger" : "primary"}
        busy={statusBusy}
        onConfirm={() => void executeStatusChange()}
        onClose={() => { if (!statusBusy) setConfirm(null); }}
      />
    </div>
  );
}
