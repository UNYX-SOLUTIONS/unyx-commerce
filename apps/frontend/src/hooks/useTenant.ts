import { useContext } from "react";
import { TenantContext, type TenantContextValue } from "@/contexts/TenantContext";

export const useTenant = (): TenantContextValue => {
  const context = useContext(TenantContext);
  if (!context) throw new Error("useTenant debe usarse dentro de TenantProvider");
  return context;
};
