import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  CreditCard,
  FileText,
  Globe,
  HardDrive,
  Image as ImageIcon,
  LayoutDashboard,
  ListChecks,
  Menu as MenuIcon,
  Package,
  Palette,
  Plug,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Tags,
  Ticket,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { PlatformModuleKey, UserRole } from "@unyx-commerce/shared-types";

export interface NavigationItem {
  label: string;
  to: string;
  icon: LucideIcon;
  roles?: UserRole[];
  module?: PlatformModuleKey;
}

export interface NavigationGroup {
  label: string;
  items: NavigationItem[];
}

export const navigationGroups: NavigationGroup[] = [
  {
    label: "General",
    items: [
      { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
      { label: "Asistente de configuración", to: "/configuracion-inicial", icon: ListChecks },
      { label: "Clientes", to: "/clientes", icon: Building2, roles: ["SUPER_ADMIN"] },
      { label: "Diagnóstico del sistema", to: "/sistema/diagnostico", icon: Activity, roles: ["SUPER_ADMIN"] },
    ],
  },
  {
    label: "Sitio web",
    items: [
      { label: "Páginas", to: "/sitio-web/paginas", icon: FileText, module: "CMS" },
      { label: "Multimedia", to: "/sitio-web/multimedia", icon: ImageIcon, module: "CMS" },
      { label: "Menús", to: "/sitio-web/menus", icon: MenuIcon, module: "CMS" },
      { label: "Identidad visual", to: "/sitio-web/identidad-visual", icon: Palette, module: "CMS" },
      { label: "Globales", to: "/sitio-web/globales", icon: Globe, module: "CMS" },
    ],
  },
  {
    label: "Comercio",
    items: [
      { label: "Productos", to: "/comercio/productos", icon: Package, module: "CATALOG" },
      { label: "Categorías", to: "/comercio/categorias", icon: Tags, module: "CATALOG" },
      { label: "Pedidos", to: "/comercio/pedidos", icon: ShoppingCart, module: "CATALOG" },
      { label: "Clientes", to: "/comercio/clientes", icon: Users, module: "BUYER_MANAGEMENT" },
      { label: "Cupones", to: "/comercio/cupones", icon: Ticket, module: "CATALOG" },
      { label: "Pagos", to: "/comercio/pagos", icon: CreditCard, module: "PAYMENTS" },
    ],
  },
  {
    label: "Reservas",
    items: [
      { label: "Calendario", to: "/reservas/calendario", icon: CalendarDays, module: "BOOKINGS" },
      { label: "Servicios", to: "/reservas/servicios", icon: Wrench, module: "BOOKINGS" },
      { label: "Disponibilidad", to: "/reservas/disponibilidad", icon: CalendarClock, module: "BOOKINGS" },
    ],
  },
  {
    label: "Gestión",
    items: [
      { label: "Notificaciones", to: "/gestion/notificaciones", icon: Bell, module: "NOTIFICATIONS" },
      { label: "Reportes", to: "/gestion/reportes", icon: BarChart3 },
      { label: "Integraciones", to: "/gestion/integraciones", icon: Plug },
      { label: "Configuración", to: "/configuracion", icon: Settings },
      { label: "Almacenamiento", to: "/configuracion/almacenamiento", icon: HardDrive },
      {
        label: "Usuarios y permisos",
        to: "/gestion/usuarios-permisos",
        icon: ShieldCheck,
      },
    ],
  },
];

export function getNavigationGroups(role: UserRole, modules?: Partial<Record<PlatformModuleKey, boolean>>): NavigationGroup[] {
  return navigationGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.roles && !item.roles.includes(role)) return false;
        if (item.module && modules && modules[item.module] === false) return false;
        return true;
      }),
    }))
    .filter((group) => group.items.length > 0);
}
