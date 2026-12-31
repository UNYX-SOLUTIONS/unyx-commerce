import { api } from "@/config/api";
import type { SiteModuleState } from "@unyx-commerce/shared-types";

export type ChecklistStatus = "COMPLETED" | "PENDING" | "ATTENTION" | "NOT_APPLICABLE";
export interface ChecklistItem {
  key: string;
  label: string;
  group: string;
  description: string;
  status: ChecklistStatus;
  detail: string;
  route: string;
  businessModels: string[];
}
export interface SetupChecklistResponse {
  tenant: { id: string; name: string; slug: string };
  site: { id: string; name: string; slug: string | null; domain: string | null; status: string; timezone: string };
  businessModels: string[];
  modules?: SiteModuleState;
  moduleConfigSource?: "site" | "legacy";
  summary: { completed: number; pending: number; attention: number; notApplicable: number; totalApplicable: number; overallStatus: ChecklistStatus; completionPct: number };
  items: ChecklistItem[];
  generatedAt: string;
}

export async function getSetupChecklist(scope: { tenantId: string; siteId: string }) {
  const { data } = await api.get("/v1/admin/setup/checklist", { params: { siteId: scope.siteId, tenantId: scope.tenantId } });
  return data as SetupChecklistResponse;
}
