import type { TenantSite } from "@unyx-commerce/shared-types";
import { env } from "@/config/env";
import type { PreviewDeviceOverrides } from "./devices";

export interface SitePreviewRenderer {
  id: string;
  label: string;
  keys: string[];
  previewUrl: string;
  background?: string;
  devices?: PreviewDeviceOverrides;
  sandbox?: string;
}

/**
 * Registro de renderers de vista previa por sitio/cliente. Cada sitio usa su
 * propio frontend real; el editor CMS solo conoce el contrato iframe/postMessage.
 */
const PREVIEW_RENDERERS: SitePreviewRenderer[] = [
  {
    id: "pao-barzallo",
    label: "Pao Barzallo",
    keys: ["pao-barzallo", "pao-barzallo.demo"],
    previewUrl: env.paoPreviewUrl,
    background: "#390c0e",
  },
];

export function listPreviewRenderers(): SitePreviewRenderer[] {
  return PREVIEW_RENDERERS;
}

export function resolvePreviewRenderer(
  site: Pick<TenantSite, "domain"> | null,
  tenantSlug?: string | null
): SitePreviewRenderer | null {
  const candidates = [tenantSlug, site?.domain]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLowerCase());

  if (candidates.length === 0) return null;
  return (
    PREVIEW_RENDERERS.find((renderer) =>
      renderer.keys.some((key) => candidates.includes(key.toLowerCase()))
    ) ?? null
  );
}

export function previewTargetOrigin(url: string, baseOrigin?: string): string {
  try {
    return new URL(url, baseOrigin ?? window.location.origin).origin;
  } catch {
    return "*";
  }
}
