import { useAuth } from "@/hooks/useAuth";
import SuperAdminDashboard from "@/modules/dashboard/pages/SuperAdminDashboard";
import TenantDashboardPage from "@/modules/dashboard/pages/TenantDashboardPage";

export default function DashboardPage() {
  const { user } = useAuth();

  if (!user) return null;

  return user.role === "SUPER_ADMIN" ? (
    <SuperAdminDashboard />
  ) : (
    <TenantDashboardPage />
  );
}
