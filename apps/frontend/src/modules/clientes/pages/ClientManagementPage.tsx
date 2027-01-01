import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  HardDrive,
  KeyRound,
  ListChecks,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import type {
  AdminAccessLinkDto,
  ModuleProfile,
  PlatformModuleKey,
  StorefrontCredentialDto,
  StorefrontCredentialIssuedDto,
  TenantAdminDto,
  TenantSite,
  TenantSummary,
} from "@unyx-commerce/shared-types";

import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import ActionButton from "@/components/common/ActionButton";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import EmptyState from "@/components/common/EmptyState";
import InfoBadge from "@/components/common/InfoBadge";
import InputField from "@/components/common/InputField";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import Modal from "@/components/common/Modal";
import SlugField from "@/components/common/SlugField";
import StatusBadge from "@/components/common/StatusBadge";
import { useTenant } from "@/hooks/useTenant";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { SITE_ENVIRONMENT_LABELS, SITE_STATUS_LABELS } from "@/modules/comun/utils/labels";
import {
  createAdminResetLink,
  createSite,
  createStorefrontCredential,
  getModuleProfiles,
  getTenant,
  inviteAdmin,
  listAdmins,
  listStorefrontCredentials,
  revokeStorefrontCredential,
  rotateStorefrontCredential,
  updateAdmin,
  updateSite,
  type SiteFormInput,
} from "@/modules/clientes/services/tenantService";

const MODULE_LABELS: Record<PlatformModuleKey, string> = {
  CMS: "CMS / Sitio web",
  CATALOG: "Catálogo",
  DIGITAL_PRODUCTS: "Productos digitales",
  PHYSICAL_PRODUCTS: "Productos físicos",
  SERVICES: "Servicios",
  BOOKINGS: "Reservas",
  PAYMENTS: "Pagos",
  NOTIFICATIONS: "Notificaciones",
  BUYER_MANAGEMENT: "Gestión de compradores",
  DIGITAL_DELIVERY: "Entrega digital",
};
const MODULE_KEYS = Object.keys(MODULE_LABELS) as PlatformModuleKey[];
const MODULE_DESCRIPTIONS: Record<PlatformModuleKey, string> = {
  CMS: "Páginas, multimedia, menús, globales e identidad visual.",
  CATALOG: "Catálogo y administración comercial.",
  DIGITAL_PRODUCTS: "Productos con archivo digital descargable.",
  PHYSICAL_PRODUCTS: "Productos físicos con inventario/envío.",
  SERVICES: "Servicios vendibles sin agenda o base para reservas.",
  BOOKINGS: "Calendario, disponibilidad, holds y reservas.",
  PAYMENTS: "Pasarelas, pagos, conciliación y webhooks.",
  NOTIFICATIONS: "Plantillas y transporte SMTP.",
  BUYER_MANAGEMENT: "Portal de compradores, cuentas y descargas.",
  DIGITAL_DELIVERY: "Cumplimiento y entrega segura de archivos digitales.",
};
const ENVIRONMENTS = ["DEVELOPMENT", "STAGING", "PRODUCTION"] as const;

function parseOrigins(value: string) {
  return value.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean);
}
function makeSiteForm(site?: TenantSite): SiteFormInput & { originsText: string } {
  const modules = site?.modules?.modules ?? Object.fromEntries(MODULE_KEYS.map((key) => [key, true])) as Record<PlatformModuleKey, boolean>;
  return {
    name: site?.name ?? "",
    slug: site?.slug ?? "",
    domain: site?.domain ?? "",
    allowedOrigins: site?.allowedOrigins ?? [],
    locale: site?.locale ?? "es-EC",
    currency: site?.currency ?? "USD",
    timezone: site?.timezone ?? "America/Guayaquil",
    environment: (site?.environment ?? "STAGING") as "DEVELOPMENT" | "STAGING" | "PRODUCTION",
    status: site?.status ?? "ACTIVE",
    moduleProfile: site?.modules?.profile ?? "INFORMATIONAL",
    modules,
    originsText: (site?.allowedOrigins ?? []).join("\n"),
  };
}

export default function ClientManagementPage() {
  const { tenantId = "" } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { refreshTenants, activateTenantSite } = useTenant();
  const { showError, showSuccess } = useToast();

  const [tenant, setTenant] = useState<TenantSummary | null>(null);
  const [admins, setAdmins] = useState<TenantAdminDto[]>([]);
  const [profiles, setProfiles] = useState<Array<{ id: ModuleProfile; label: string; description: string; modules: Record<PlatformModuleKey, boolean> }>>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>("");
  const [credentials, setCredentials] = useState<StorefrontCredentialDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [siteModal, setSiteModal] = useState<{ open: boolean; site: TenantSite | null; focusModules: boolean }>({ open: false, site: null, focusModules: false });
  const [siteForm, setSiteForm] = useState<SiteFormInput & { originsText: string }>(makeSiteForm());
  const [adminModal, setAdminModal] = useState(false);
  const [adminForm, setAdminForm] = useState({ name: "", email: "" });
  const [linkModal, setLinkModal] = useState<AdminAccessLinkDto | null>(null);
  const [credentialModal, setCredentialModal] = useState(false);
  const [credentialForm, setCredentialForm] = useState({ name: "", originsText: "" });
  const [issuedCredential, setIssuedCredential] = useState<StorefrontCredentialIssuedDto | null>(null);
  const [confirmAction, setConfirmAction] = useState<null | { title: string; message: string; label: string; tone: "danger" | "primary"; run: () => Promise<void> }>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [copied, setCopied] = useState("");

  const selectedSite = useMemo(() => tenant?.sites.find((site) => site.id === selectedSiteId) ?? null, [tenant, selectedSiteId]);

  const load = useCallback(async () => {
    if (!tenantId) return;
    try {
      setLoading(true); setError("");
      const [data, adminRows, profileRows] = await Promise.all([getTenant(tenantId), listAdmins(tenantId), getModuleProfiles()]);
      setTenant(data);
      setAdmins(adminRows);
      setProfiles(profileRows);
      setSelectedSiteId((prev) => (prev && data.sites.some((site) => site.id === prev) ? prev : data.sites[0]?.id ?? ""));
    } catch (loadError) {
      setError(getApiErrorMessage(loadError, "No fue posible cargar la gestión del cliente."));
    } finally { setLoading(false); }
  }, [tenantId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (searchParams.get("nuevoSitio") === "1" && tenant) {
      setSiteModal({ open: true, site: null, focusModules: false });
      setSiteForm(makeSiteForm());
      const next = new URLSearchParams(searchParams);
      next.delete("nuevoSitio");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, tenant]);

  const loadCredentials = useCallback(async () => {
    if (!tenantId || !selectedSiteId) { setCredentials([]); return; }
    try { setCredentials(await listStorefrontCredentials(tenantId, selectedSiteId)); }
    catch { setCredentials([]); }
  }, [tenantId, selectedSiteId]);
  useEffect(() => { void loadCredentials(); }, [loadCredentials]);

  const copyText = async (label: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(label); showSuccess("Copiado al portapapeles."); setTimeout(() => setCopied(""), 2000); }
    catch { showError("No fue posible copiar automáticamente; selecciona el texto y cópialo manualmente."); }
  };

  const openCreateSite = () => { setSiteForm(makeSiteForm()); setSiteModal({ open: true, site: null, focusModules: false }); };
  const openEditSite = (site: TenantSite, focusModules = false) => { setSiteForm(makeSiteForm(site)); setSiteModal({ open: true, site, focusModules }); };

  const applyProfile = (profileId: ModuleProfile) => {
    const profile = profiles.find((item) => item.id === profileId);
    setSiteForm((prev) => ({ ...prev, moduleProfile: profileId, modules: profile ? { ...profile.modules } : prev.modules }));
  };

  const saveSite = async () => {
    if (!tenant) return;
    if (!siteForm.name.trim() || !siteForm.slug.trim()) { showError("Nombre y slug del sitio son obligatorios."); return; }
    try {
      setSaving(true);
      const payload: SiteFormInput = {
        name: siteForm.name.trim(),
        slug: siteForm.slug.trim(),
        domain: siteForm.domain?.trim() || "",
        allowedOrigins: parseOrigins(siteForm.originsText),
        locale: siteForm.locale?.trim() || "es-EC",
        currency: (siteForm.currency || tenant.currency || "USD").toUpperCase(),
        timezone: siteForm.timezone || tenant.timezone,
        environment: siteForm.environment ?? "STAGING",
        status: siteForm.status ?? "ACTIVE",
        moduleProfile: siteForm.moduleProfile ?? "INFORMATIONAL",
        modules: siteForm.modules,
      };
      if (siteModal.site) {
        await updateSite(tenant.id, siteModal.site.id, payload);
        showSuccess("Sitio y módulos actualizados.");
        await load();
        await refreshTenants();
      } else {
        const created = await createSite(tenant.id, payload);
        await refreshTenants();
        activateTenantSite(tenant.id, created.id);
        showSuccess("Sitio creado y seleccionado. Abriendo el asistente de configuración funcional.");
        setSiteModal({ open: false, site: null, focusModules: false });
        navigate("/configuracion-inicial");
        return;
      }
      setSiteModal({ open: false, site: null, focusModules: false });
    } catch (saveError) { showError(getApiErrorMessage(saveError, "No fue posible guardar el sitio.")); }
    finally { setSaving(false); }
  };

  const toggleSiteStatus = (site: TenantSite) => {
    const next = site.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    setConfirmAction({
      title: next === "SUSPENDED" ? `Suspender sitio · ${site.name}` : `Reactivar sitio · ${site.name}`,
      message: next === "SUSPENDED" ? "Se impedirán nuevas operaciones comerciales y el Storefront quedará bloqueado para este sitio. La información histórica se conserva." : "El sitio volverá a operar según sus módulos y configuración actual.",
      label: next === "SUSPENDED" ? "Suspender sitio" : "Reactivar sitio",
      tone: next === "SUSPENDED" ? "danger" : "primary",
      run: async () => {
        await updateSite(tenant!.id, site.id, { status: next });
        showSuccess(next === "SUSPENDED" ? "Sitio suspendido." : "Sitio reactivado.");
        await load(); await refreshTenants();
      },
    });
  };

  const selectSiteFor = (site: TenantSite, action: "manage" | "storage" | "setup" | "credentials") => {
    setSelectedSiteId(site.id);
    activateTenantSite(tenantId, site.id);
    if (action === "storage") navigate("/configuracion/almacenamiento");
    if (action === "setup") navigate("/configuracion-inicial");
    if (action === "credentials") setTimeout(() => document.getElementById("storefront-credentials")?.scrollIntoView({ behavior: "smooth" }), 50);
  };

  const invite = async () => {
    if (!tenant) return;
    if (!adminForm.name.trim() || !adminForm.email.trim()) { showError("Nombre y correo son obligatorios."); return; }
    try {
      setSaving(true);
      const result = await inviteAdmin(tenant.id, adminForm);
      setLinkModal(result);
      setAdminModal(false);
      setAdminForm({ name: "", email: "" });
      await load();
    } catch (inviteError) { showError(getApiErrorMessage(inviteError, "No fue posible invitar al administrador.")); }
    finally { setSaving(false); }
  };

  const toggleAdmin = (admin: TenantAdminDto) => {
    setConfirmAction({
      title: admin.active ? `Desactivar administrador · ${admin.name}` : `Activar administrador · ${admin.name}`,
      message: admin.active ? "Se bloqueará el acceso y se invalidarán sus sesiones activas. La cuenta y su historial se conservan." : "La cuenta podrá iniciar sesión nuevamente con su contraseña actual; si no la recuerda, genera un enlace de restablecimiento.",
      label: admin.active ? "Desactivar" : "Activar",
      tone: admin.active ? "danger" : "primary",
      run: async () => {
        await updateAdmin(tenant!.id, admin.id, { active: !admin.active });
        showSuccess(admin.active ? "Administrador desactivado." : "Administrador activado.");
        await load();
      },
    });
  };

  const resetLink = async (admin: TenantAdminDto) => {
    try {
      setSaving(true);
      const result = await createAdminResetLink(tenant!.id, admin.id);
      setLinkModal(result);
      await load();
    } catch (resetError) { showError(getApiErrorMessage(resetError, "No fue posible generar el enlace de restablecimiento.")); }
    finally { setSaving(false); }
  };

  const createCredential = async () => {
    if (!tenant || !selectedSiteId) return;
    if (!credentialForm.name.trim()) { showError("El nombre de la credencial es obligatorio."); return; }
    try {
      setSaving(true);
      const result = await createStorefrontCredential(tenant.id, selectedSiteId, { name: credentialForm.name.trim(), allowedOrigins: parseOrigins(credentialForm.originsText) });
      setIssuedCredential(result);
      setCredentialModal(false);
      setCredentialForm({ name: "", originsText: "" });
      await loadCredentials();
    } catch (credentialError) { showError(getApiErrorMessage(credentialError, "No fue posible crear la credencial Storefront.")); }
    finally { setSaving(false); }
  };

  const rotateCredential = (credential: StorefrontCredentialDto) => {
    setConfirmAction({
      title: `Rotar credencial · ${credential.name}`,
      message: `La credencial ${credential.keyPrefix} quedará revocada inmediatamente y se emitirá una nueva clave privada que solo se mostrará una vez. Actualiza el backend del sitio externo antes de continuar.`,
      label: "Rotar credencial",
      tone: "danger",
      run: async () => {
        const result = await rotateStorefrontCredential(tenant!.id, selectedSiteId, credential.id, {});
        setIssuedCredential(result);
        await loadCredentials();
      },
    });
  };

  const revokeCredential = (credential: StorefrontCredentialDto) => {
    setConfirmAction({
      title: `Revocar credencial · ${credential.name}`,
      message: `La clave ${credential.keyPrefix} dejará de funcionar de inmediato para el Storefront. Esta acción no se puede deshacer.`,
      label: "Revocar",
      tone: "danger",
      run: async () => {
        await revokeStorefrontCredential(tenant!.id, selectedSiteId, credential.id);
        showSuccess("Credencial revocada.");
        await loadCredentials();
      },
    });
  };

  const runConfirm = async () => {
    if (!confirmAction) return;
    try { setActionBusy(true); await confirmAction.run(); setConfirmAction(null); }
    catch (actionError) { showError(getApiErrorMessage(actionError, "No fue posible completar la acción.")); }
    finally { setActionBusy(false); }
  };

  if (loading && !tenant) return <div className="flex justify-center py-16"><LoadingSpinner size="md" /></div>;
  if (error || !tenant) {
    return (
      <div className="space-y-4">
        <PageHeader title="Gestión de cliente" subtitle="Aprovisionamiento multitenant" />
        <InfoBadge variant="error">{error || "Cliente no encontrado."}</InfoBadge>
        <ActionButton variant="secondary" onClick={() => navigate("/clientes")}><ArrowLeft className="h-4 w-4" />Volver a clientes</ActionButton>
      </div>
    );
  }

  const profileOptions = profiles.length ? profiles : [{ id: "INFORMATIONAL" as ModuleProfile, label: "Sitio informativo", description: "", modules: {} as Record<PlatformModuleKey, boolean> }];

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title={`Gestión · ${tenant.name}`}
        description={`${tenant.slug} · ${tenant.status === "ACTIVE" ? "Activo" : tenant.status === "SUSPENDED" ? "Suspendido" : "Pendiente"} · ${tenant.sites.length} sitio(s)`}
        action={
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="secondary" size="sm" onClick={() => navigate("/clientes")}><ArrowLeft className="h-3.5 w-3.5" />Clientes</ActionButton>
            <ActionButton variant="secondary" size="sm" onClick={() => navigate(`/clientes/${tenant.id}`)}>Dashboard</ActionButton>
            <ActionButton variant="secondary" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Actualizar</ActionButton>
            <ActionButton size="sm" onClick={openCreateSite}><Plus className="h-3.5 w-3.5" />Nuevo sitio</ActionButton>
          </div>
        }
      />

      <InfoBadge variant="info">
        Incorporación de cliente/sitio y configuración funcional: crea sitios, habilita módulos, invita administradores y gestiona credenciales. La configuración de almacenamiento se abre seleccionando el sitio y usando “Almacenamiento”.
      </InfoBadge>

      <Card hover={false} className="p-5">
        <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><p className="text-xs text-slate-500">Razón social</p><p className="font-semibold">{tenant.legalName || "—"}</p></div>
          <div><p className="text-xs text-slate-500">Identificación tributaria</p><p className="font-semibold">{tenant.taxId || "—"}</p></div>
          <div><p className="text-xs text-slate-500">Contacto</p><p className="font-semibold">{tenant.contactEmail || "—"}{tenant.contactPhone ? ` · ${tenant.contactPhone}` : ""}</p></div>
          <div><p className="text-xs text-slate-500">País / moneda / zona</p><p className="font-semibold">{tenant.country} · {tenant.currency} · {tenant.timezone}</p></div>
        </div>
      </Card>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Globe className="h-5 w-5" />Sitios web</h2>
        {tenant.sites.length === 0 ? (
          <Card hover={false}>
            <EmptyState icon={<Globe className="h-10 w-10 text-slate-300" />} title="Este cliente aún no tiene sitios" description="Crea el primer sitio, define su perfil modular y continúa con el asistente de configuración de 17 controles." action={<ActionButton onClick={openCreateSite}><Plus className="h-4 w-4" />Crear primer sitio</ActionButton>} />
          </Card>
        ) : (
          <div className="space-y-3">
            {tenant.sites.map((site) => {
              const active = site.id === selectedSiteId;
              const enabled = site.modules?.modules;
              const enabledCount = enabled ? MODULE_KEYS.filter((key) => enabled[key]).length : MODULE_KEYS.length;
              return (
                <Card key={site.id} hover={false} className={`p-4 ${active ? "ring-2 ring-blue-500/40" : ""}`}>
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <button type="button" className="min-w-0 text-left" onClick={() => setSelectedSiteId(site.id)}>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{site.name}</p>
                        <StatusBadge status={SITE_STATUS_LABELS[site.status]} />
                        <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:border-slate-700">{SITE_ENVIRONMENT_LABELS[site.environment || "STAGING"] || site.environment}</span>
                        {active && <span className="text-[10px] font-semibold uppercase text-blue-600">Seleccionado</span>}
                      </div>
                      <p className="mt-1 break-all text-xs text-slate-500">{site.domain || "Sin dominio principal"} · /{site.slug} · {site.locale} · {site.currency} · {site.timezone}</p>
                      <p className="mt-1 text-xs text-slate-500">Perfil: {site.modules?.profile || "Personalizado"} · {enabledCount}/{MODULE_KEYS.length} módulos habilitados · {site.moduleConfigSource === "legacy" ? "compatibilidad total" : "configuración propia"}</p>
                      {site.allowedOrigins?.length ? <p className="mt-1 truncate text-[11px] text-slate-400">Orígenes: {site.allowedOrigins.join(", ")}</p> : null}
                    </button>
                    <div className="flex flex-wrap gap-1.5">
                      <ActionButton size="sm" variant="secondary" onClick={() => openEditSite(site, true)}><ListChecks className="h-3.5 w-3.5" />Editar / módulos</ActionButton>
                      <ActionButton size="sm" variant="secondary" onClick={() => selectSiteFor(site, "storage")}><HardDrive className="h-3.5 w-3.5" />Almacenamiento</ActionButton>
                      <ActionButton size="sm" variant="secondary" onClick={() => selectSiteFor(site, "credentials")}><KeyRound className="h-3.5 w-3.5" />Credenciales</ActionButton>
                      <ActionButton size="sm" variant="secondary" onClick={() => selectSiteFor(site, "setup")}><ListChecks className="h-3.5 w-3.5" />Asistente</ActionButton>
                      <ActionButton size="sm" variant={site.status === "SUSPENDED" ? "success" : "danger"} onClick={() => toggleSiteStatus(site)}>{site.status === "SUSPENDED" ? "Reactivar" : "Suspender"}</ActionButton>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Users className="h-5 w-5" />Administradores del cliente</h2>
          <ActionButton size="sm" onClick={() => setAdminModal(true)}><UserPlus className="h-3.5 w-3.5" />Invitar administrador</ActionButton>
        </div>
        <Card hover={false} className="p-4">
          {admins.length === 0 ? (
            <EmptyState icon={<Users className="h-10 w-10 text-slate-300" />} title="Sin administradores asignados" description="Invita al primer administrador del cliente. No se generan contraseñas predeterminadas: se entrega un enlace de activación de un solo uso." action={<ActionButton onClick={() => setAdminModal(true)}><UserPlus className="h-4 w-4" />Invitar administrador</ActionButton>} />
          ) : (
            <div className="space-y-2">
              {admins.map((admin) => (
                <div key={admin.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-semibold">{admin.name} <span className="ml-1 text-xs font-normal text-slate-500">{admin.email}</span></p>
                    <p className="text-xs text-slate-500">Administrador de cliente · {admin.active ? "Activo" : "Inactivo"} · creado {new Date(admin.createdAt).toLocaleDateString("es-EC")}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <ActionButton size="sm" variant="secondary" onClick={() => void resetLink(admin)} disabled={saving || !admin.active}><KeyRound className="h-3.5 w-3.5" />Enlace de restablecimiento</ActionButton>
                    <ActionButton size="sm" variant={admin.active ? "danger" : "success"} onClick={() => toggleAdmin(admin)}>{admin.active ? "Desactivar" : "Activar"}</ActionButton>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 text-xs text-slate-500">La entrega de enlaces es manual y explícita: no se simula el envío de correos cuando SMTP no está configurado.</p>
        </Card>
      </section>

      <section id="storefront-credentials" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold"><ShieldCheck className="h-5 w-5" />Credenciales de integración Storefront</h2>
          <div className="flex flex-wrap gap-2">
            <select value={selectedSiteId} onChange={(event) => setSelectedSiteId(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
              {tenant.sites.length === 0 && <option value="">Sin sitios</option>}
              {tenant.sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
            </select>
            <ActionButton size="sm" onClick={() => setCredentialModal(true)} disabled={!selectedSiteId}><Plus className="h-3.5 w-3.5" />Nueva credencial</ActionButton>
          </div>
        </div>
        <Card hover={false} className="p-4">
          {!selectedSite ? (
            <EmptyState title="Selecciona o crea un sitio" description="Las credenciales Storefront pertenecen a un sitio web específico." />
          ) : (
            <>
              <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <p className="font-semibold">Identificador público del sitio: <code>{selectedSite.slug || selectedSite.id}</code> · clave pública: prefijo <code>unyx_sf_…</code></p>
                <p className="mt-1">La clave privada se envía en el header <code>x-storefront-key</code> (o <code>Authorization: Bearer</code>) solo desde el backend del sitio externo. Nunca uses variables <code>VITE_</code> o <code>NEXT_PUBLIC_</code>. Si el sitio no tiene credenciales activas, continúa el modo de compatibilidad por siteKey.</p>
              </div>
              {credentials.length === 0 ? (
                <EmptyState icon={<KeyRound className="h-10 w-10 text-slate-300" />} title="Sin credenciales Storefront" description="Crea una credencial para conectar un sitio externo con autenticación privada por clave." action={<ActionButton onClick={() => setCredentialModal(true)}><Plus className="h-4 w-4" />Crear credencial</ActionButton>} />
              ) : (
                <div className="space-y-2">
                  {credentials.map((credential) => (
                    <div key={credential.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="font-semibold">{credential.name} <StatusBadge status={credential.status === "ACTIVE" ? "Activo" : "Inactivo"} /></p>
                        <p className="text-xs text-slate-500"><code>{credential.keyPrefix}</code> · orígenes: {credential.allowedOrigins.length ? credential.allowedOrigins.join(", ") : "sin restricción de origen"} · último uso: {credential.lastUsedAt ? new Date(credential.lastUsedAt).toLocaleString("es-EC") : "sin uso"}</p>
                      </div>
                      {credential.status === "ACTIVE" && (
                        <div className="flex gap-1.5">
                          <ActionButton size="sm" variant="secondary" onClick={() => rotateCredential(credential)}>Rotar</ActionButton>
                          <ActionButton size="sm" variant="danger" onClick={() => revokeCredential(credential)}>Revocar</ActionButton>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </Card>
      </section>

      {selectedSite && (
        <Card hover={false} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3"><HardDrive className="h-5 w-5 text-sky-600" /><div><p className="font-semibold">Almacenamiento de {selectedSite.name}</p><p className="text-xs text-slate-500">Proveedor local, S3 o proyecto UNYX Storage con API Key cifrada, prueba de conexión y estadísticas.</p></div></div>
          <ActionButton variant="secondary" size="sm" onClick={() => selectSiteFor(selectedSite, "storage")}>Configurar almacenamiento</ActionButton>
        </Card>
      )}

      <Modal open={siteModal.open} onClose={() => { if (!saving) setSiteModal({ open: false, site: null, focusModules: false }); }} title={siteModal.site ? `Editar sitio · ${siteModal.site.name}` : "Nuevo sitio web"} size="3xl">
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <InputField label="Nombre del sitio" required value={siteForm.name} onChange={(event) => setSiteForm((prev) => ({ ...prev, name: event.target.value }))} />
            <SlugField
              label="Slug único"
              required
              name={siteForm.name}
              value={siteForm.slug}
              onChange={(slug) => setSiteForm((prev) => ({ ...prev, slug }))}
              autoFromName={!siteModal.site}
              takenSlugs={tenant.sites.map((item) => item.slug).filter((slug): slug is string => Boolean(slug))}
              excludeSlug={siteModal.site?.slug ?? undefined}
            />
            <InputField label="Dominio principal" value={siteForm.domain || ""} onChange={(event) => setSiteForm((prev) => ({ ...prev, domain: event.target.value.toLowerCase().trim() }))} placeholder="www.cliente.com" />
            <label className="space-y-2 text-sm font-semibold">Entorno
              <select value={siteForm.environment} onChange={(event) => setSiteForm((prev) => ({ ...prev, environment: event.target.value as "DEVELOPMENT" | "STAGING" | "PRODUCTION" }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal dark:border-slate-800 dark:bg-slate-900">
                {ENVIRONMENTS.map((env) => <option key={env} value={env}>{SITE_ENVIRONMENT_LABELS[env]}</option>)}
              </select>
            </label>
            <label className="space-y-2 text-sm font-semibold">Estado del sitio
              <select value={siteForm.status} onChange={(event) => setSiteForm((prev) => ({ ...prev, status: event.target.value as TenantSite["status"] }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal dark:border-slate-800 dark:bg-slate-900">
                <option value="ACTIVE">Activo</option>
                <option value="PENDING">Pendiente</option>
                <option value="SUSPENDED">Suspendido</option>
              </select>
            </label>
            <InputField label="Moneda" value={siteForm.currency || "USD"} onChange={(event) => setSiteForm((prev) => ({ ...prev, currency: event.target.value.toUpperCase().slice(0, 3) }))} />
            <InputField label="Idioma / locale" value={siteForm.locale || "es-EC"} onChange={(event) => setSiteForm((prev) => ({ ...prev, locale: event.target.value }))} />
            <InputField label="Zona horaria" value={siteForm.timezone || "America/Guayaquil"} onChange={(event) => setSiteForm((prev) => ({ ...prev, timezone: event.target.value }))} />
          </div>
          <label className="block space-y-2 text-sm font-semibold">
            Orígenes autorizados (uno por línea, scheme://host[:port], sin ruta)
            <textarea rows={2} value={siteForm.originsText} onChange={(event) => setSiteForm((prev) => ({ ...prev, originsText: event.target.value }))} placeholder={"https://www.cliente.com\nhttps://cliente.com"} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-normal dark:border-slate-800 dark:bg-slate-900" />
          </label>
          <div className={`rounded-xl border p-4 ${siteModal.focusModules ? "border-blue-400 ring-2 ring-blue-500/20" : "border-slate-200"} dark:border-slate-800`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div><p className="font-semibold">Configuración modular</p><p className="text-xs text-slate-500">Los módulos se validan en backend y filtran navegación/acciones en frontend.</p></div>
              <select value={siteForm.moduleProfile || "CUSTOM"} onChange={(event) => applyProfile(event.target.value as ModuleProfile)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                {profileOptions.map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
                <option value="CUSTOM">Personalizado</option>
              </select>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {MODULE_KEYS.map((key) => (
                <label key={key} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                  <input type="checkbox" checked={Boolean(siteForm.modules?.[key])} onChange={(event) => setSiteForm((prev) => ({ ...prev, moduleProfile: "CUSTOM", modules: { ...(prev.modules ?? {}), [key]: event.target.checked } }))} className="mt-0.5 h-4 w-4" />
                  <span><span className="block font-semibold text-slate-800 dark:text-slate-100">{MODULE_LABELS[key]}</span><span className="text-slate-500 dark:text-slate-400">{MODULE_DESCRIPTIONS[key]}</span></span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <ActionButton variant="secondary" onClick={() => setSiteModal({ open: false, site: null, focusModules: false })} disabled={saving}>Cancelar</ActionButton>
            <ActionButton onClick={() => void saveSite()} disabled={saving}>{saving ? "Guardando..." : siteModal.site ? "Guardar sitio" : "Crear sitio y continuar"}</ActionButton>
          </div>
        </div>
      </Modal>

      <Modal open={adminModal} onClose={() => { if (!saving) setAdminModal(false); }} title="Invitar administrador de cliente" size="md">
        <div className="space-y-4">
          <InfoBadge variant="warning">No se crean contraseñas predeterminadas ni se envían correos simulados. Se generará un enlace de activación de un solo uso para entregar manualmente de forma segura.</InfoBadge>
          <InputField label="Nombre completo" required value={adminForm.name} onChange={(event) => setAdminForm((prev) => ({ ...prev, name: event.target.value }))} />
          <InputField label="Correo electrónico" type="email" required value={adminForm.email} onChange={(event) => setAdminForm((prev) => ({ ...prev, email: event.target.value }))} placeholder="admin@cliente.com" />
          <div className="flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setAdminModal(false)} disabled={saving}>Cancelar</ActionButton><ActionButton onClick={() => void invite()} disabled={saving}>{saving ? "Creando..." : "Crear invitación"}</ActionButton></div>
        </div>
      </Modal>

      <Modal open={Boolean(linkModal)} onClose={() => setLinkModal(null)} title={linkModal?.notice.includes("restablecimiento") ? "Enlace de restablecimiento" : "Enlace de activación"} size="lg">
        {linkModal && (
          <div className="space-y-4">
            <InfoBadge variant="warning">{linkModal.notice}</InfoBadge>
            <p className="text-sm text-slate-600 dark:text-slate-300">Administrador: <strong>{linkModal.admin.name}</strong> · {linkModal.admin.email}. Expira: {new Date(linkModal.expiresAt).toLocaleString("es-EC")}.</p>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <p className="break-all font-mono text-xs">{linkModal.activationUrl}</p>
            </div>
            <div className="flex justify-end gap-2">
              <ActionButton variant="secondary" onClick={() => void copyText("link", linkModal.activationUrl)}><Copy className="h-4 w-4" />{copied === "link" ? "Copiado" : "Copiar enlace"}</ActionButton>
              <ActionButton onClick={() => setLinkModal(null)}>Cerrar</ActionButton>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={credentialModal} onClose={() => { if (!saving) setCredentialModal(false); }} title="Nueva credencial Storefront" size="md">
        <div className="space-y-4">
          <InfoBadge variant="warning">La clave privada se mostrará una sola vez y no se almacena en claro. No la uses en variables VITE_/NEXT_PUBLIC_.</InfoBadge>
          <InputField label="Nombre de la credencial" required value={credentialForm.name} onChange={(event) => setCredentialForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="Web Pao producción" />
          <label className="block space-y-2 text-sm font-semibold">Orígenes permitidos (opcional, uno por línea)
            <textarea rows={2} value={credentialForm.originsText} onChange={(event) => setCredentialForm((prev) => ({ ...prev, originsText: event.target.value }))} placeholder="https://www.paobarzallo.com" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-normal dark:border-slate-800 dark:bg-slate-900" />
          </label>
          <div className="flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setCredentialModal(false)} disabled={saving}>Cancelar</ActionButton><ActionButton onClick={() => void createCredential()} disabled={saving}>{saving ? "Creando..." : "Crear credencial"}</ActionButton></div>
        </div>
      </Modal>

      <Modal open={Boolean(issuedCredential)} onClose={() => setIssuedCredential(null)} title="Credencial Storefront emitida" size="lg">
        {issuedCredential && (
          <div className="space-y-4">
            <InfoBadge variant="warning">{issuedCredential.notice}</InfoBadge>
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs text-slate-500">Identificador público</p>
              <p className="font-mono text-sm font-semibold">{issuedCredential.publicKey}</p>
              <p className="pt-2 text-xs text-slate-500">Clave privada (mostrada una sola vez)</p>
              <p className="break-all font-mono text-xs">{issuedCredential.secretOnce}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <ActionButton variant="secondary" onClick={() => void copyText("public", issuedCredential.publicKey)}><Copy className="h-4 w-4" />{copied === "public" ? "Copiado" : "Copiar pública"}</ActionButton>
              <ActionButton variant="secondary" onClick={() => void copyText("secret", issuedCredential.secretOnce)}><Copy className="h-4 w-4" />{copied === "secret" ? "Copiado" : "Copiar clave privada"}</ActionButton>
              <ActionButton onClick={() => setIssuedCredential(null)}><Check className="h-4 w-4" />Listo</ActionButton>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog open={Boolean(confirmAction)} title={confirmAction?.title ?? ""} message={confirmAction?.message ?? ""} confirmLabel={confirmAction?.label} tone={confirmAction?.tone ?? "danger"} busy={actionBusy} onConfirm={() => void runConfirm()} onClose={() => { if (!actionBusy) setConfirmAction(null); }} />
    </div>
  );
}
