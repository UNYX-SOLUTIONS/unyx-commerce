import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CmsBlock, MediaAssetDto } from "@unyx-commerce/shared-types";
import {
  resolvePreviewDevices,
  type PreviewDeviceId,
} from "./devices";
import { clampPreviewScale, computeFitScale, stepPreviewScale } from "./scale";
import { previewTargetOrigin, type SitePreviewRenderer } from "./renderers";
import PreviewToolbar from "./PreviewToolbar";

export type PreviewZoomMode = "fit" | "manual";

export interface PreviewWorkspaceProps {
  renderer: SitePreviewRenderer;
  page: { slug: string; title: string; kind: "landing" | "internal" | "legal" };
  blocks: CmsBlock[];
  assets: Record<string, MediaAssetDto>;
  device: PreviewDeviceId;
  onDeviceChange: (device: PreviewDeviceId) => void;
  zoomMode: PreviewZoomMode;
  onZoomModeChange: (mode: PreviewZoomMode) => void;
  manualScale: number;
  onManualScaleChange: (scale: number) => void;
  maxHeight: number;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectBlock: (blockId: string) => void;
}

export default function PreviewWorkspace({
  renderer,
  page,
  blocks,
  assets,
  device,
  onDeviceChange,
  zoomMode,
  onZoomModeChange,
  manualScale,
  onManualScaleChange,
  maxHeight,
  expanded,
  onToggleExpanded,
  onSelectBlock,
}: PreviewWorkspaceProps) {
  const devices = useMemo(() => resolvePreviewDevices(renderer.devices), [renderer.devices]);
  const viewport = devices[device];

  const measureRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const lastPayloadRef = useRef("");
  const [availableWidth, setAvailableWidth] = useState(0);

  useLayoutEffect(() => {
    const element = measureRef.current;
    if (!element) return undefined;

    const update = () => setAvailableWidth(element.clientWidth);
    update();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }

    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const targetOrigin = useMemo(
    () => previewTargetOrigin(renderer.previewUrl),
    [renderer.previewUrl]
  );

  useEffect(() => {
    lastPayloadRef.current = "";
  }, [renderer.previewUrl]);

  const maxContentHeight = Math.max(120, maxHeight - 32);
  const fitScale = computeFitScale(availableWidth, maxContentHeight, viewport);
  const scale =
    zoomMode === "fit" ? fitScale : clampPreviewScale(manualScale);
  const scaledWidth = Math.round(viewport.width * scale);
  const scaledHeight = Math.round(viewport.height * scale);

  const sendContent = useCallback(
    (force = false) => {
      const frame = iframeRef.current;
      if (!frame?.contentWindow) return;
      const serialized = JSON.stringify({ page, blocks, assets });
      if (!force && serialized === lastPayloadRef.current) return;
      lastPayloadRef.current = serialized;
      frame.contentWindow.postMessage(
        {
          type: "unyx:preview:content",
          page,
          blocks,
          assets,
        },
        targetOrigin
      );
    },
    [assets, blocks, page, targetOrigin]
  );

  useEffect(() => {
    sendContent();
  }, [sendContent]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = iframeRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      if (targetOrigin !== "*" && event.origin !== targetOrigin) return;

      const data = event.data as { type?: string; blockId?: unknown } | null;
      if (!data) return;
      if (data.type === "unyx:preview:ready") {
        lastPayloadRef.current = "";
        sendContent(true);
        return;
      }
      if (data.type === "unyx:preview:section-click" && typeof data.blockId === "string") {
        onSelectBlock(data.blockId);
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onSelectBlock, sendContent, targetOrigin]);

  const handleZoomIn = () => {
    onZoomModeChange("manual");
    onManualScaleChange(stepPreviewScale(scale, "in"));
  };

  const handleZoomOut = () => {
    onZoomModeChange("manual");
    onManualScaleChange(stepPreviewScale(scale, "out"));
  };

  const handleFit = () => {
    onZoomModeChange("fit");
  };

  return (
    <div className="space-y-3">
      <PreviewToolbar
        devices={devices}
        device={device}
        onDeviceChange={onDeviceChange}
        scale={scale}
        onZoomOut={handleZoomOut}
        onZoomIn={handleZoomIn}
        onFit={handleFit}
        expanded={expanded}
        onToggleExpanded={onToggleExpanded}
      />

      <div
        className="w-full overflow-auto rounded-xl bg-slate-100 p-3 sm:p-4 dark:bg-slate-950"
        style={{ maxHeight }}
      >
        <div
          ref={measureRef}
          className={`flex w-full ${
            scaledWidth > availableWidth && availableWidth > 0
              ? "justify-start"
              : "justify-center"
          }`}
        >
          <div
            data-testid="cms-preview-viewport"
            style={{ width: scaledWidth, height: scaledHeight }}
            className="relative shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition-[width,height] duration-200 ease-out dark:border-slate-800"
          >
            <iframe
              ref={iframeRef}
              data-testid="cms-preview-iframe"
              title={`Vista previa de ${renderer.label}`}
              src={renderer.previewUrl}
              sandbox={renderer.sandbox ?? "allow-scripts allow-same-origin"}
              onLoad={() => {
                lastPayloadRef.current = "";
                sendContent(true);
              }}
              style={{
                width: viewport.width,
                height: viewport.height,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
                backgroundColor: renderer.background ?? "#0f172a",
              }}
              className="absolute left-0 top-0 block border-0 transition-transform duration-200 ease-out"
            />
          </div>
        </div>
      </div>

      {expanded && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Desplázate dentro de la vista para recorrer la página completa. El zoom solo
          escala la vista previa y no modifica los breakpoints del sitio.
        </p>
      )}
    </div>
  );
}
