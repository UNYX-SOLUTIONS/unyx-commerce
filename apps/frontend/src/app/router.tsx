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
        element: (
          <ModulePlaceholderPage
            title="Páginas"
            group="Sitio web"
            description="Administración de páginas, contenidos y publicación del sitio web de cada cliente."
          />
        ),
      },
      {
        path: "sitio-web/multimedia",
        element: (
          <ModulePlaceholderPage
            title="Multimedia"
            group="Sitio web"
            description="Biblioteca de imágenes, videos y archivos del sitio."
          />
        ),
      },
      {
        path: "sitio-web/menus",
        element: (
          <ModulePlaceholderPage
            title="Menús"
            group="Sitio web"
            description="Configuración de menús y navegación pública del sitio."
          />
        ),
      },
      {
        path: "sitio-web/identidad-visual",
        element: (
          <ModulePlaceholderPage
            title="Identidad visual"
            group="Sitio web"
            description="Logotipos, colores, tipografías y estilos del sitio del cliente."
          />
        ),
      },
      {
        path: "comercio/productos",
        element: (
          <ModulePlaceholderPage
            title="Productos"
            group="Comercio"
            description="Catálogo de productos físicos y digitales."
          />
        ),
      },
      {
        path: "comercio/categorias",
        element: (
          <ModulePlaceholderPage
            title="Categorías"
            group="Comercio"
            description="Organización del catálogo en categorías y colecciones."
          />
        ),
      },
      {
        path: "comercio/pedidos",
        element: (
          <ModulePlaceholderPage
            title="Pedidos"
            group="Comercio"
            description="Gestión de pedidos y su seguimiento."
          />
        ),
      },
      {
        path: "comercio/clientes",
        element: (
          <ModulePlaceholderPage
            title="Clientes"
            group="Comercio"
            description="Directorio de clientes del comercio del cliente."
          />
        ),
      },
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
      {
        path: "comercio/pagos",
        element: (
          <ModulePlaceholderPage
            title="Pagos"
            group="Comercio"
            description="Configuración y seguimiento de pagos y pasarelas."
          />
        ),
      },
      {
        path: "reservas/calendario",
        element: (
          <ModulePlaceholderPage
            title="Calendario"
            group="Reservas"
            description="Calendario de reservas y citas."
          />
        ),
      },
      {
        path: "reservas/servicios",
        element: (
          <ModulePlaceholderPage
            title="Servicios"
            group="Reservas"
            description="Catálogo de servicios reservables."
          />
        ),
      },
      {
        path: "reservas/disponibilidad",
        element: (
          <ModulePlaceholderPage
            title="Disponibilidad"
            group="Reservas"
            description="Horarios y disponibilidad para reservas."
          />
        ),
      },
      {
        path: "gestion/notificaciones",
        element: (
          <ModulePlaceholderPage
            title="Notificaciones"
            group="Gestión"
            description="Gestión de notificaciones del sistema y del cliente."
          />
        ),
      },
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
