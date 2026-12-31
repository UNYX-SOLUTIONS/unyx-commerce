import { createBrowserRouter, Navigate } from "react-router-dom";
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";

import MainLayout from "@/layouts/MainLayout";
import ProtectedRoute from "@/app/ProtectedRoute";
import RoleRoute from "@/app/RoleRoute";
import LoginPage from "@/modules/autenticacion/pages/LoginPage";
import ModulePlaceholderPage from "@/modules/comun/pages/ModulePlaceholderPage";

const DashboardPage = lazy(() => import("@/modules/dashboard/pages/DashboardPage"));
const ClientsPage = lazy(() => import("@/modules/clientes/pages/ClientsPage"));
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
        path: "sitio-web/paginas",
        element: withSuspense(PagesPage),
      },
      {
        path: "sitio-web/paginas/:pageId/editor",
        element: withSuspense(EditorPage),
      },
      {
        path: "sitio-web/multimedia",
        element: withSuspense(MediaLibraryPage),
      },
      {
        path: "sitio-web/menus",
        element: withSuspense(MenusPage),
      },
      {
        path: "sitio-web/globales",
        element: withSuspense(GlobalesPage),
      },
      {
        path: "sitio-web/identidad-visual",
        element: withSuspense(IdentityVisualPage),
      },
      { path: "comercio/productos", element: withSuspense(ProductsPage) },
      { path: "comercio/productos/:id", element: withSuspense(ProductEditorPage) },
      { path: "comercio/categorias", element: withSuspense(CategoriesPage) },
      { path: "comercio/pedidos", element: withSuspense(OrdersPage) },
      { path: "comercio/pedidos/:id", element: withSuspense(OrderDetailPage) },
      { path: "comercio/clientes", element: withSuspense(CustomersPage) },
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
      { path: "comercio/pagos", element: withSuspense(PaymentsPage) },
      { path: "comercio/pagos/:id", element: withSuspense(PaymentDetailPage) },
      { path: "reservas/calendario", element: withSuspense(BookingCalendarPage) },
      { path: "reservas/servicios", element: withSuspense(BookingServicesPage) },
      { path: "reservas/disponibilidad", element: withSuspense(BookingAvailabilityPage) },
      { path: "gestion/notificaciones", element: withSuspense(NotificationsPage) },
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
