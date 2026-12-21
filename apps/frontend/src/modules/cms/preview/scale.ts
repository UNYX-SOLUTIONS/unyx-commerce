import type { PreviewViewport } from "./devices";

export const MIN_PREVIEW_SCALE = 0.1;
export const MAX_PREVIEW_SCALE = 2;
export const ZOOM_STEP_FACTOR = 1.25;

export function clampPreviewScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(MAX_PREVIEW_SCALE, Math.max(MIN_PREVIEW_SCALE, scale));
}

/**
 * Calcula la escala de ajuste sin alterar el viewport lógico del iframe.
 * Nunca amplía por encima de 100% para no perder nitidez.
 */
export function computeFitScale(
  availableWidth: number,
  availableHeight: number,
  viewport: PreviewViewport
): number {
  if (
    !Number.isFinite(availableWidth) ||
    !Number.isFinite(availableHeight) ||
    availableWidth <= 0 ||
    availableHeight <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return 0.25;
  }
  return clampPreviewScale(
    Math.min(availableWidth / viewport.width, availableHeight / viewport.height, 1)
  );
}

export function stepPreviewScale(
  currentScale: number,
  direction: "in" | "out"
): number {
  const factor = direction === "in" ? ZOOM_STEP_FACTOR : 1 / ZOOM_STEP_FACTOR;
  return clampPreviewScale(currentScale * factor);
}

export function formatZoomPercent(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}
