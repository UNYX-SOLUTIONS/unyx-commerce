import { createBrowserRouter, Navigate } from "react-router-dom";
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";

import MainLayout from "@/layouts/MainLayout";
import ProtectedRoute from "@/app/ProtectedRoute";
import RoleRoute from "@/app/RoleRoute";
import ModuleRoute from "@/app/ModuleRoute";
import LoginPage from "@/modules/autenticacion/pages/LoginPage";
import AdminAccessAcceptPage from "@/modules/autenticacion/pages/AdminAccessAcceptPage";
import ModulePlaceholderPage from "@/modules/comun/pages/ModulePlaceholderPage";

const DashboardPage = lazy(() => import("@/modules/dashboard/pages/DashboardPage"));
const ClientsPage = lazy(() => import("@/modules/clientes/pages/ClientsPage"));
const ClientManagementPage = lazy(() => import("@/modules/clientes/pages/ClientManagementPage"));
const TenantDashboardPage = lazy(
  () => import("@/modules/dashboard/pages/TenantDashboardPage")
);
const SettingsPage = lazy(
  () => import("@/modules/configuracion/pages/SettingsPage")
);
const PagesPage = lazy(() => import("@/modules/cms/pages/PagesPage"));
const EditorPage = lazy(() => import("@/modules/cms/pages/EditorPage"));
const MediaLibraryPage = lazy(() => import("@/modules/cms/pages/MediaLibraryPage"));
const IdentityVisualPage = lazy(
  () => import("@/modules/cms/pages/IdentityVisualPage")
);
const MenusPage = lazy(() => import("@/modules/cms/pages/MenusPage"));
const GlobalesPage = lazy(() => import("@/modules/cms/pages/GlobalesPage"));
const ProductsPage = lazy(() => import("@/modules/commerce/pages/ProductsPage"));
const ProductEditorPage = lazy(() => import("@/modules/commerce/pages/ProductEditorPage"));
const CategoriesPage = lazy(() => import("@/modules/commerce/pages/CategoriesPage"));
const CustomersPage = lazy(() => import("@/modules/commerce/pages/CustomersPage"));
const OrdersPage = lazy(() => import("@/modules/commerce/pages/OrdersPage"));
const OrderDetailPage = lazy(() => import("@/modules/commerce/pages/OrderDetailPage"));
const PaymentsPage = lazy(() => import("@/modules/commerce/pages/PaymentsPage"));
const PaymentDetailPage = lazy(() => import("@/modules/commerce/pages/PaymentDetailPage"));
const NotificationsPage = lazy(() => import("@/modules/commerce/pages/NotificationsPage"));
const BookingCalendarPage = lazy(() => import("@/modules/reservas/pages/CalendarPage"));
const BookingServicesPage = lazy(() => import("@/modules/reservas/pages/ServicesPage"));
const BookingAvailabilityPage = lazy(() => import("@/modules/reservas/pages/AvailabilityPage"));
const SetupAssistantPage = lazy(() => import("@/modules/configuracion/pages/SetupAssistantPage"));
const SystemDiagnosticsPage = lazy(() => import("@/modules/configuracion/pages/SystemDiagnosticsPage"));
const StorageSettingsPage = lazy(() => import("@/modules/configuracion/pages/StorageSettingsPage"));
const NotFoundPage = lazy(() => import("@/modules/errors/pages/NotFoundPage"));

function withSuspense(Component: LazyExoticComponent<ComponentType>) {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center font-medium text-slate-600 dark:text-slate-400">
          Cargando...
        </div>
      }
    >
      <Component />
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    path: "/login",
    element: <LoginPage />,
  },
  {
    path: "/activar-admin",
    element: <AdminAccessAcceptPage />,
  },
  {
    path: "/",
    element: (
      <ProtectedRoute>
        <MainLayout />
      </ProtectedRoute>
    ),
    children: [
      {
        index: true,
        element: <Navigate to="/dashboard" replace />,
      },
      {
        path: "dashboard",
        element: withSuspense(DashboardPage),
      },
      {
        path: "configuracion-inicial",
        element: withSuspense(SetupAssistantPage),
      },
      {
        path: "sistema/diagnostico",
        element: (
          <RoleRoute roles={["SUPER_ADMIN"]}>{withSuspense(SystemDiagnosticsPage)}</RoleRoute>
        ),
      },
      {
        path: "configuracion/almacenamiento",
        element: withSuspense(StorageSettingsPage),
      },
      {
        path: "clientes",
        element: (
          <RoleRoute roles={["SUPER_ADMIN"]}>{withSuspense(ClientsPage)}</RoleRoute>
        ),
      },
      {
        path: "clientes/:tenantId",
        element: (
          <RoleRoute roles={["SUPER_ADMIN"]}>
            {withSuspense(TenantDashboardPage)}
          </RoleRoute>
        ),
      },
      {
        path: "clientes/:tenantId/gestion",
        element: (
          <RoleRoute roles={["SUPER_ADMIN"]}>
            {withSuspense(ClientManagementPage)}
          </RoleRoute>
        ),
      },
      {
        path: "sitio-web/paginas",
        element: <ModuleRoute module="CMS">{withSuspense(PagesPage)}</ModuleRoute>,
      },
      {
        path: "sitio-web/paginas/:pageId/editor",
        element: <ModuleRoute module="CMS">{withSuspense(EditorPage)}</ModuleRoute>,
      },
      {
        path: "sitio-web/multimedia",
        element: <ModuleRoute module="CMS">{withSuspense(MediaLibraryPage)}</ModuleRoute>,
      },
      {
        path: "sitio-web/menus",
        element: <ModuleRoute module="CMS">{withSuspense(MenusPage)}</ModuleRoute>,
      },
      {
        path: "sitio-web/globales",
        element: <ModuleRoute module="CMS">{withSuspense(GlobalesPage)}</ModuleRoute>,
      },
      {
        path: "sitio-web/identidad-visual",
        element: <ModuleRoute module="CMS">{withSuspense(IdentityVisualPage)}</ModuleRoute>,
      },
      { path: "comercio/productos", element: <ModuleRoute module="CATALOG">{withSuspense(ProductsPage)}</ModuleRoute> },
      { path: "comercio/productos/:id", element: <ModuleRoute module="CATALOG">{withSuspense(ProductEditorPage)}</ModuleRoute> },
      { path: "comercio/categorias", element: <ModuleRoute module="CATALOG">{withSuspense(CategoriesPage)}</ModuleRoute> },
      { path: "comercio/pedidos", element: <ModuleRoute module="CATALOG">{withSuspense(OrdersPage)}</ModuleRoute> },
      { path: "comercio/pedidos/:id", element: <ModuleRoute module="CATALOG">{withSuspense(OrderDetailPage)}</ModuleRoute> },
      { path: "comercio/clientes", element: <ModuleRoute module="BUYER_MANAGEMENT">{withSuspense(CustomersPage)}</ModuleRoute> },
      {
        path: "comercio/cupones",
        element: (
          <ModulePlaceholderPage
            title="Cupones"
            group="Comercio"
            description="Códigos promocionales y descuentos."
          />
        ),
      },
      { path: "comercio/pagos", element: <ModuleRoute module="PAYMENTS">{withSuspense(PaymentsPage)}</ModuleRoute> },
      { path: "comercio/pagos/:id", element: <ModuleRoute module="PAYMENTS">{withSuspense(PaymentDetailPage)}</ModuleRoute> },
      { path: "reservas/calendario", element: <ModuleRoute module="BOOKINGS">{withSuspense(BookingCalendarPage)}</ModuleRoute> },
      { path: "reservas/servicios", element: <ModuleRoute module="BOOKINGS">{withSuspense(BookingServicesPage)}</ModuleRoute> },
      { path: "reservas/disponibilidad", element: <ModuleRoute module="BOOKINGS">{withSuspense(BookingAvailabilityPage)}</ModuleRoute> },
      { path: "gestion/notificaciones", element: <ModuleRoute module="NOTIFICATIONS">{withSuspense(NotificationsPage)}</ModuleRoute> },
      {
        path: "gestion/reportes",
        element: (
          <ModulePlaceholderPage
            title="Reportes"
            group="Gestión"
            description="Reportes e indicadores del negocio."
          />
        ),
      },
      {
        path: "gestion/integraciones",
        element: (
          <ModulePlaceholderPage
            title="Integraciones"
            group="Gestión"
            description="Conexiones con servicios externos."
          />
        ),
      },
      {
        path: "gestion/usuarios-permisos",
        element: (
          <ModulePlaceholderPage
            title="Usuarios y permisos"
            group="Gestión"
            description="Administración de usuarios, roles y permisos por cliente."
          />
        ),
      },
      {
        path: "configuracion",
        element: withSuspense(SettingsPage),
      },
    ],
  },
  {
    path: "*",
    element: withSuspense(NotFoundPage),
  },
]);
