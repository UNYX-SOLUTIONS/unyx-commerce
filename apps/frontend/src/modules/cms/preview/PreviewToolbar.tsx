import { Monitor, Maximize2, Minimize2, RotateCcw, Smartphone, Tablet, ZoomIn, ZoomOut } from "lucide-react";
import ActionButton from "@/components/common/ActionButton";
import {
  PREVIEW_DEVICE_ORDER,
  formatViewport,
  type PreviewDevicePreset,
  type PreviewDeviceId,
} from "./devices";
import { formatZoomPercent } from "./scale";

const DEVICE_ICONS: Record<PreviewDeviceId, typeof Monitor> = {
  desktop: Monitor,
  tablet: Tablet,
  mobile: Smartphone,
};

export interface PreviewToolbarProps {
  devices: Record<PreviewDeviceId, PreviewDevicePreset>;
  device: PreviewDeviceId;
  onDeviceChange: (device: PreviewDeviceId) => void;
  scale: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
}

const iconButtonClass =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200";

export default function PreviewToolbar({
  devices,
  device,
  onDeviceChange,
  scale,
  onZoomOut,
  onZoomIn,
  onFit,
  expanded,
  onToggleExpanded,
}: PreviewToolbarProps) {
  const current = devices[device];

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div
        className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
        role="group"
        aria-label="Dispositivo de vista previa"
      >
        {PREVIEW_DEVICE_ORDER.map((deviceId) => {
          const item = devices[deviceId];
          const Icon = DEVICE_ICONS[deviceId];
          const active = device === deviceId;
          return (
            <button
              key={deviceId}
              type="button"
              aria-pressed={active}
              aria-label={`Vista ${item.label}`}
              title={`${item.label} · ${formatViewport(item)}`}
              onClick={() => onDeviceChange(deviceId)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "bg-white text-blue-600 shadow-sm dark:bg-slate-800 dark:text-blue-400"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {formatViewport(current)} · {formatZoomPercent(scale)}
        </span>

        <div
          className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
          role="group"
          aria-label="Zoom de vista previa"
        >
          <button
            type="button"
            onClick={onZoomOut}
            aria-label="Reducir zoom"
            title="Reducir zoom"
            className={iconButtonClass}
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-[42px] text-center font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            {formatZoomPercent(scale)}
          </span>
          <button
            type="button"
            onClick={onZoomIn}
            aria-label="Aumentar zoom"
            title="Aumentar zoom"
            className={iconButtonClass}
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <ActionButton
          size="sm"
          variant="secondary"
          onClick={onFit}
          title="Ajustar al espacio disponible"
          aria-label="Ajustar al espacio disponible"
          className="px-2 py-1"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden lg:inline">Ajustar</span>
        </ActionButton>

        <ActionButton
          size="sm"
          variant="secondary"
          onClick={onToggleExpanded}
          title={expanded ? "Cerrar vista previa ampliada" : "Abrir vista previa ampliada"}
          aria-label={expanded ? "Cerrar vista previa ampliada" : "Abrir vista previa ampliada"}
          className="px-2 py-1"
        >
          {expanded ? (
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden lg:inline">{expanded ? "Cerrar" : "Ampliar"}</span>
        </ActionButton>
      </div>
    </div>
  );
}
