import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, Check, ChevronDown, Globe } from "lucide-react";
import FloatingMenu from "@/components/common/FloatingMenu";
import { useAuth } from "@/hooks/useAuth";
import { useTenant } from "@/hooks/useTenant";
import { TENANT_STATUS_LABELS } from "@/modules/comun/utils/labels";

export default function TenantSelector() {
  const { user } = useAuth();
  const { tenants, activeTenant, activeTenantId, loading, setActiveTenantId } = useTenant();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const isSuperAdmin = user?.role === "SUPER_ADMIN";

  const handleSelect = (tenantId: string) => {
    setActiveTenantId(tenantId);
    setOpen(false);
    if (isSuperAdmin) {
      navigate(`/clientes/${tenantId}`);
    }
  };

  return (
    <div>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Selector de empresa o sitio web"
        className="flex max-w-[230px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-800/70 dark:hover:bg-slate-800"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
          <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <span className="hidden min-w-0 text-left leading-tight md:block">
          <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
            Cliente / sitio
          </span>
          <span className="block max-w-[150px] truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
            {activeTenant?.name || (loading ? "Cargando..." : "Sin cliente")}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      <FloatingMenu
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        align="right"
        width={304}
      >
        <div
          role="menu"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {isSuperAdmin ? "Clientes administrados" : "Cliente asignado"}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {isSuperAdmin
                ? "Selecciona una empresa para ver su dashboard."
                : "Tu cuenta tiene acceso exclusivo a esta información."}
            </p>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5">
            {loading && (
              <p className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400">
                Cargando clientes...
              </p>
            )}

            {!loading && tenants.length === 0 && (
              <p className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400">
                No hay clientes disponibles.
              </p>
            )}

            {!loading &&
              tenants.map((tenant) => {
                const isActive = tenant.id === activeTenantId;
                const primarySite = tenant.sites[0];

                return (
                  <button
                    key={tenant.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelect(tenant.id)}
                    className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left transition-colors ${
                      isActive
                        ? "bg-blue-50 dark:bg-blue-500/10"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                        tenant.status === "ACTIVE"
                          ? "bg-emerald-500"
                          : tenant.status === "PENDING"
                            ? "bg-amber-500"
                            : "bg-slate-400"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {tenant.name}
                        </span>
                        {isActive && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {primarySite?.domain || primarySite?.name || "Sin sitio configurado"}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-slate-400">
                        {TENANT_STATUS_LABELS[tenant.status]}
                        {tenant.sites.length > 0 ? ` · ${tenant.sites.length} sitio(s)` : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
          </div>

          {isSuperAdmin && (
            <>
              <div className="border-t border-slate-100 dark:border-slate-800" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  navigate("/clientes");
                }}
                className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-semibold text-blue-600 transition-colors hover:bg-slate-50 dark:text-blue-400 dark:hover:bg-slate-800"
              >
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                Ver todos los clientes
              </button>
            </>
          )}
        </div>
      </FloatingMenu>
    </div>
  );
}
