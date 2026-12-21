export type PreviewDeviceId = "desktop" | "tablet" | "mobile";

export interface PreviewViewport {
  width: number;
  height: number;
}

export interface PreviewDevicePreset extends PreviewViewport {
  id: PreviewDeviceId;
  label: string;
}

export type PreviewDeviceOverrides = Partial<
  Record<PreviewDeviceId, Partial<PreviewDevicePreset>>
>;

export const PREVIEW_DEVICE_ORDER: PreviewDeviceId[] = [
  "desktop",
  "tablet",
  "mobile",
];

/**
 * Dimensiones virtuales de referencia compartidas por todos los renderers CMS.
 * Un renderer puede sobrescribir dimensiones concretas sin duplicar el resto.
 */
export const DEFAULT_PREVIEW_DEVICES: Record<PreviewDeviceId, PreviewDevicePreset> = {
  desktop: { id: "desktop", label: "Escritorio", width: 1440, height: 900 },
  tablet: { id: "tablet", label: "Tablet", width: 768, height: 1024 },
  mobile: { id: "mobile", label: "Móvil", width: 390, height: 844 },
};

export function resolvePreviewDevices(
  overrides?: PreviewDeviceOverrides
): Record<PreviewDeviceId, PreviewDevicePreset> {
  const result = {} as Record<PreviewDeviceId, PreviewDevicePreset>;
  for (const id of PREVIEW_DEVICE_ORDER) {
    const base = DEFAULT_PREVIEW_DEVICES[id];
    const override = overrides?.[id];
    result[id] = {
      ...base,
      ...override,
      id,
      width: override?.width ?? base.width,
      height: override?.height ?? base.height,
      label: override?.label ?? base.label,
    };
  }
  return result;
}

export function formatViewport(viewport: PreviewViewport): string {
  return `${viewport.width} × ${viewport.height} px`;
}
