import { useEffect, useState } from "react";
import { isHexColor } from "@/modules/cms/utils/hero";

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900";

export interface ColorFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

export default function ColorField({ label, value, onChange }: ColorFieldProps) {
  const [text, setText] = useState(value);

  useEffect(() => {
    setText(value);
  }, [value]);

  return (
    <div className="space-y-2">
      <label className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={isHexColor(value) ? value : "#000000"}
          onChange={(event) => onChange(event.target.value)}
          aria-label={`${label}: selector de color`}
          className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900"
        />
        <input
          type="text"
          value={text}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            if (isHexColor(next)) onChange(next);
          }}
          placeholder="#RRGGBB"
          className={`${inputClass} font-mono`}
        />
      </div>
    </div>
  );
}
