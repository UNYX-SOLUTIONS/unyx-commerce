import { Navigate } from "react-router-dom";
import type { ReactNode } from "react";
import type { UserRole } from "@unyx-commerce/shared-types";
import { useAuth } from "@/hooks/useAuth";

export interface RoleRouteProps {
  roles: UserRole[];
  children: ReactNode;
}

export default function RoleRoute({ roles, children }: RoleRouteProps) {
  const { user } = useAuth();

  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to="/dashboard" replace />;

  return children;
}
