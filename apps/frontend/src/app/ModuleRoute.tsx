import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LockKeyhole } from "lucide-react";
import type { PlatformModuleKey } from "@unyx-commerce/shared-types";
import { useTenant } from "@/hooks/useTenant";
import { useAuth } from "@/hooks/useAuth";
import Card from "@/components/common/Card";
import EmptyState from "@/components/common/EmptyState";
import ActionButton from "@/components/common/ActionButton";
import LoadingSpinner from "@/components/common/LoadingSpinner";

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

export default function ModuleRoute({ module, children }: { module: PlatformModuleKey; children: ReactNode }) {
  const { activeTenant, activeSite, loading } = useTenant();
  const { user } = useAuth();
  if (loading && !activeTenant) return <div className="flex justify-center py-12"><LoadingSpinner size="md" /></div>;
  if (activeSite?.modules && activeSite.modules.modules[module] === false) {
    const isSuperAdmin = user?.role === "SUPER_ADMIN";
    return (
      <Card hover={false}>
        <EmptyState
          icon={<LockKeyhole className="h-10 w-10 text-slate-300" />}
          title={`${MODULE_LABELS[module]} no está habilitado`}
          description={`El sitio ${activeSite.name} no tiene habilitado el módulo ${MODULE_LABELS[module]}. El backend bloquea estas operaciones; habilítalo en la configuración modular del sitio para continuar.`}
          action={isSuperAdmin && activeTenant ? <Link to={`/clientes/${activeTenant.id}/gestion`}><ActionButton>Configurar módulos del sitio</ActionButton></Link> : undefined}
        />
      </Card>
    );
  }
  if (activeSite?.status === "SUSPENDED" || activeTenant?.status === "SUSPENDED") {
    return (
      <Card hover={false}>
        <EmptyState
          icon={<LockKeyhole className="h-10 w-10 text-amber-500" />}
          title="Sitio o cliente suspendido"
          description="Las operaciones están bloqueadas mientras el sitio o cliente esté suspendido. La información histórica se conserva; puedes reactivarlo desde Clientes."
          action={user?.role === "SUPER_ADMIN" ? <Link to="/clientes"><ActionButton>Ir a Clientes</ActionButton></Link> : undefined}
        />
      </Card>
    );
  }
  return <>{children}</>;
}
