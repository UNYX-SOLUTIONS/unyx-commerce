import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { isValidSlug, slugify } from "@/modules/comun/utils/slug";

interface SlugFieldProps {
  label?: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  /** Si true (creación), el slug sigue al nombre hasta que el usuario lo edite manualmente. */
  autoFromName?: boolean;
  /** Slugs ya utilizados en el mismo ámbito para avisar conflictos antes de guardar. */
  takenSlugs?: string[];
  /** Slug actual de la entidad en edición (no se marca como conflicto consigo mismo). */
  excludeSlug?: string;
  required?: boolean;
  disabled?: boolean;
  maxLength?: number;
  placeholder?: string;
  helpText?: string;
  inputClassName?: string;
}

export default function SlugField({
  label = "Slug",
  name,
  value,
  onChange,
  autoFromName = true,
  takenSlugs = [],
  excludeSlug,
  required = false,
  disabled = false,
  maxLength = 80,
  placeholder = "slug-del-elemento",
  helpText,
  inputClassName = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-slate-900",
}: SlugFieldProps) {
  const [manual, setManual] = useState(() => !autoFromName || (value !== "" && value !== slugify(name, maxLength)));

  useEffect(() => {
    if (!autoFromName) {
      setManual(true);
    } else if (!value) {
      setManual(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFromName]);

  useEffect(() => {
    if (!autoFromName) return;
    if (manual) return;
    onChange(slugify(name, maxLength));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, autoFromName, manual, maxLength]);

  const normalizedTaken = useMemo(
    () => new Set(takenSlugs.map((item) => item.trim().toLowerCase()).filter(Boolean)),
    [takenSlugs]
  );
  const normalizedValue = value.trim().toLowerCase();
  const conflict = Boolean(normalizedValue) && normalizedTaken.has(normalizedValue) && normalizedValue !== (excludeSlug ?? "").trim().toLowerCase();
  const invalid = Boolean(normalizedValue) && !isValidSlug(normalizedValue);
  const empty = required && !normalizedValue;

  const handleManualChange = (raw: string) => {
    setManual(true);
    onChange(slugify(raw, maxLength));
  };

  const regenerate = () => {
    setManual(!autoFromName);
    onChange(slugify(name, maxLength));
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
        {label}{required ? " *" : ""}
      </label>
      <div className="flex gap-2">
        <input
          className={`${inputClassName} min-w-0 flex-1 ${invalid || conflict ? "border-rose-400 focus:border-rose-500" : ""}`}
          value={value}
          onChange={(event) => handleManualChange(event.target.value)}
          placeholder={placeholder}
          maxLength={120}
          disabled={disabled}
          aria-invalid={invalid || conflict || empty}
        />
        <button
          type="button"
          onClick={regenerate}
          disabled={disabled || !name.trim()}
          title="Regenerar slug desde el nombre"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Regenerar
        </button>
      </div>
      {empty ? (
        <p className="text-[11px] font-medium text-rose-600">El slug es obligatorio.</p>
      ) : invalid ? (
        <p className="text-[11px] font-medium text-rose-600">Solo minúsculas, números y guiones (sin espacios ni acentos).</p>
      ) : conflict ? (
        <p className="text-[11px] font-medium text-rose-600">Ya existe otro elemento con este slug en este ámbito. Prueba uno diferente.</p>
      ) : (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {helpText ?? "Se genera desde el nombre; puedes editarlo manualmente. La unicidad se valida en backend al guardar."}
        </p>
      )}
    </div>
  );
}
