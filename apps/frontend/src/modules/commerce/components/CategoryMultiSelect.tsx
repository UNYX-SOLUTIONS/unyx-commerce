import { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import type { CategoryDto } from "../services/commerceService";
import { createCategory, publishCategory, type CmsScope } from "../services/commerceService";
import { slugify } from "@/modules/comun/utils/slug";
import { getApiErrorMessage } from "@/utils/apiError";

interface CategoryMultiSelectProps {
  scope: CmsScope;
  categories: CategoryDto[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  onCategoryCreated: (category: CategoryDto) => void;
  loading?: boolean;
  disabled?: boolean;
}

export default function CategoryMultiSelect({
  scope,
  categories,
  selectedIds,
  onChange,
  onCategoryCreated,
  loading = false,
  disabled = false,
}: CategoryMultiSelectProps) {
  const [search, setSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const filtered = useMemo(() => {
    const term = slugify(search);
    const raw = search.trim().toLowerCase();
    if (!raw) return categories;
    return categories.filter((category) =>
      category.name.toLowerCase().includes(raw) || category.slug.includes(term) || category.slug.includes(raw)
    );
  }, [categories, search]);
  const selectedCategories = useMemo(
    () => selectedIds.map((id) => categories.find((category) => category.id === id)).filter((category): category is CategoryDto => Boolean(category)),
    [categories, selectedIds]
  );

  const toggle = (id: string) => {
    if (disabled) return;
    if (selectedSet.has(id)) onChange(selectedIds.filter((item) => item !== id));
    else onChange([...selectedIds, id]);
  };

  const quickCreate = async () => {
    const name = newName.trim();
    if (!name) {
      setCreateError("Escribe el nombre de la nueva categoría.");
      return;
    }
    const slug = slugify(name);
    if (!slug) {
      setCreateError("El nombre no produce un slug válido; usa letras o números.");
      return;
    }
    if (categories.some((category) => category.slug.toLowerCase() === slug)) {
      setCreateError("Ya existe una categoría con ese slug en este sitio.");
      return;
    }
    try {
      setCreating(true);
      setCreateError("");
      const created = await createCategory(scope, {
        name,
        slug,
        description: "",
        imageMediaId: null,
        parentId: null,
        order: 0,
        visible: true,
        seo: { title: "", description: "", ogImageMediaId: null, canonicalUrl: "", indexable: true },
      });
      let available = created;
      try {
        const published = await publishCategory(scope, created.id);
        if (published) available = { ...created, ...published, status: "PUBLISHED" };
      } catch {
        setCreateError("Categoría creada como borrador. Publícala desde Categorías para mostrarla en filtros del catálogo.");
      }
      onCategoryCreated(available);
      if (!selectedSet.has(available.id)) onChange([...selectedIds, available.id]);
      setNewName("");
    } catch (error) {
      setCreateError(getApiErrorMessage(error, "No fue posible crear la categoría."));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {selectedCategories.length === 0 ? (
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Ninguna categoría seleccionada</span>
        ) : (
          selectedCategories.map((category) => (
            <span
              key={category.id}
              className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200"
            >
              {category.name}{category.status !== "PUBLISHED" ? " (borrador)" : ""}
              <button
                type="button"
                aria-label={`Quitar categoría ${category.name}`}
                disabled={disabled}
                onClick={() => toggle(category.id)}
                className="rounded-full p-0.5 hover:bg-blue-100 disabled:opacity-40 dark:hover:bg-blue-500/20"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))
        )}
      </div>

      <label className="relative block">
        <span className="sr-only">Buscar categorías</span>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar categorías..."
          disabled={disabled}
          className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-blue-500 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900"
        />
      </label>

      <div className="max-h-44 space-y-1 overflow-auto rounded-lg border border-slate-200 p-2 dark:border-slate-800">
        {loading ? (
          <p className="px-1 py-2 text-xs text-slate-500">Cargando categorías...</p>
        ) : categories.length === 0 ? (
          <p className="rounded border border-dashed border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
            Este sitio aún no tiene categorías. Créala rápidamente aquí abajo sin perder los datos del producto.
          </p>
        ) : filtered.length === 0 ? (
          <p className="px-1 py-2 text-xs text-slate-500">No hay categorías que coincidan con la búsqueda.</p>
        ) : (
          filtered.map((category) => (
            <label key={category.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs hover:bg-slate-50 dark:hover:bg-slate-800">
              <input
                type="checkbox"
                checked={selectedSet.has(category.id)}
                disabled={disabled}
                onChange={() => toggle(category.id)}
              />
              <span className="flex-1 truncate">{category.name}</span>
              <span className="text-[10px] text-slate-400">{category.slug}{category.status !== "PUBLISHED" ? " · borrador" : ""}</span>
            </label>
          ))
        )}
      </div>

      <div className="rounded-lg border border-dashed border-slate-200 p-2 dark:border-slate-800">
        <p className="mb-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">Creación rápida de categoría</p>
        <div className="flex gap-2">
          <input
            value={newName}
            onChange={(event) => { setNewName(event.target.value); setCreateError(""); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void quickCreate(); } }}
            placeholder="Nombre de la nueva categoría"
            disabled={disabled || creating}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900"
          />
          <button
            type="button"
            onClick={() => void quickCreate()}
            disabled={disabled || creating || !newName.trim()}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:hover:bg-slate-800"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            {creating ? "Creando..." : "Crear y seleccionar"}
          </button>
        </div>
        {newName.trim() && <p className="mt-1 text-[10px] text-slate-400">Slug: {slugify(newName) || "—"}</p>}
        {createError && <p className="mt-1 text-[11px] font-medium text-rose-600">{createError}</p>}
      </div>
    </div>
  );
}
