import { useRef } from "react";
import { ImagePlus, Upload } from "lucide-react";
import type { MediaAssetDto } from "@unyx-commerce/shared-types";

export interface MediaImagePickerProps {
  label: string;
  value: string | null;
  media: MediaAssetDto[];
  onChange: (mediaId: string | null) => void;
  onUpload?: (file: File) => Promise<string | null | void>;
  uploading?: boolean;
  helperText?: string;
}

export default function MediaImagePicker({
  label,
  value,
  media,
  onChange,
  onUpload,
  uploading = false,
  helperText,
}: MediaImagePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const images = media.filter((asset) => asset.kind === "IMAGE");
  const selected = value ? images.find((asset) => asset.id === value) ?? null : null;

  const handleFile = async (file: File | undefined) => {
    if (!file || !onUpload) return;
    const uploadedId = await onUpload(file);
    if (typeof uploadedId === "string") onChange(uploadedId);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div className="space-y-2">
      <label className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
        {label}
      </label>

      <div className="flex gap-3">
        <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
          {selected ? (
            <img
              src={selected.url}
              alt={selected.altText || selected.originalName}
              className="h-full w-full object-cover"
            />
          ) : (
            <ImagePlus className="h-5 w-5 text-slate-300" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <select
            value={value ?? ""}
            onChange={(event) => onChange(event.target.value || null)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
          >
            <option value="">Sin imagen</option>
            {images.map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.altText || asset.originalName}
                {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ""}
              </option>
            ))}
          </select>

          {onUpload && (
            <>
              <input
                ref={inputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(event) => void handleFile(event.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                {uploading ? "Subiendo..." : "Subir nueva imagen"}
              </button>
            </>
          )}
        </div>
      </div>

      {selected && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {selected.originalName}
          {selected.width && selected.height ? ` · ${selected.width}×${selected.height}px` : ""}
          {selected.altText ? ` · Alt: ${selected.altText}` : " · Sin texto alternativo"}
        </p>
      )}

      {helperText && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">{helperText}</p>
      )}
    </div>
  );
}
