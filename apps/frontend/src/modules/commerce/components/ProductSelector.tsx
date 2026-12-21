import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Check } from "lucide-react";
import Modal from "@/components/common/Modal";
import ActionButton from "@/components/common/ActionButton";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import EmptyState from "@/components/common/EmptyState";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { getApiErrorMessage } from "@/utils/apiError";
import { listCategories, listProducts, type CategoryDto, type ProductDto } from "../services/commerceService";
import { formatMoney } from "../utils/format";
import { toggleSelection } from "./productSelectorUtils";

export type SelectableProductType = ProductDto["type"];
const TYPE_LABELS: Record<string, string> = { DIGITAL: "Digital", PHYSICAL: "Físico", SERVICE: "Servicio", BOOKABLE_SERVICE: "Servicio con reserva" };
const STATUS_LABELS: Record<string, string> = { DRAFT: "Borrador", PUBLISHED: "Publicado", ARCHIVED: "Archivado" };
const AVAIL_LABELS: Record<string, string> = { AVAILABLE: "Disponible", COMING_SOON: "Próximamente", OUT_OF_STOCK: "Agotado", UNAVAILABLE: "No disponible" };


export interface ProductSelectorProps {
  open: boolean;
  onClose: () => void;
  selectedIds: string[];
  onConfirm: (ids: string[]) => void;
  allowedTypes?: SelectableProductType[];
  excludeIds?: string[];
  multiple?: boolean;
  title?: string;
}

export default function ProductSelector({ open, onClose, selectedIds, onConfirm, allowedTypes, excludeIds = [], multiple = true, title = "Seleccionar productos" }: ProductSelectorProps) {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [assets, setAssets] = useState<Record<string, { url: string; altText?: string }>>({});
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [selection, setSelection] = useState<string[]>(selectedIds);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState("");
  const [availability, setAvailability] = useState("");
  const [sort, setSort] = useState("order");
  const [page, setPage] = useState(1);
  const [pageSize] = useState(8);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setSelection(selectedIds);
    listCategories(scope).then(setCategories).catch(() => setCategories([]));
  }, [open, selectedIds, scope]);

  const load = useCallback(async () => {
    if (!open || !ready || !scope.siteId) return;
    try {
      setLoading(true); setError("");
      const list = await listProducts(scope, { search, type: type || allowedTypes?.[0] || "", status, availability, categoryId, sort, page, pageSize });
      const allowed = allowedTypes && allowedTypes.length > 0 ? list.data.filter((p) => allowedTypes.includes(p.type)) : list.data;
      setProducts(allowed); setAssets(list.assets ?? {}); setTotal(list.total);
    } catch (e) { setError(getApiErrorMessage(e, "No fue posible cargar el catálogo.")); }
    finally { setLoading(false); }
  }, [open, ready, scope, search, type, status, availability, categoryId, sort, page, pageSize, allowedTypes]);
  useEffect(() => { void load(); }, [load]);

  const visible = products.filter((p) => !excludeIds.includes(p.id));
  const validSelection = selection.filter((id) => !excludeIds.includes(id));

  return (
    <Modal open={open} onClose={onClose} title={title} size="4xl">
      <div className="space-y-4">
        <div className="grid gap-2 md:grid-cols-6">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-2 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input aria-label="Buscar producto" className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs dark:border-slate-800 dark:bg-slate-900" placeholder="Buscar por nombre o SKU" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </div>
          <select aria-label="Filtrar por tipo" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>
            <option value="">Todos los tipos</option>{(allowedTypes && allowedTypes.length ? allowedTypes : (Object.keys(TYPE_LABELS) as SelectableProductType[])).map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
          </select>
          <select aria-label="Filtrar por categoría" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}><option value="">Todas las categorías</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select aria-label="Filtrar por estado" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Todos los estados</option>{Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select aria-label="Filtrar por disponibilidad" className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={availability} onChange={(e) => { setAvailability(e.target.value); setPage(1); }}><option value="">Toda disponibilidad</option>{Object.entries(AVAIL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-slate-500">{total} resultado(s) · {validSelection.length} seleccionado(s)</span>
          <select aria-label="Ordenar productos" className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900" value={sort} onChange={(e) => setSort(e.target.value)}><option value="order">Orden de presentación</option><option value="recent">Recientes</option><option value="name">Nombre</option><option value="price_asc">Precio menor</option><option value="price_desc">Precio mayor</option></select>
        </div>
        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10">{error}</div>}
        {loading ? <SkeletonLoader count={4} /> : visible.length === 0 ? (
          <EmptyState title="Sin resultados" description="No hay productos que coincidan con la búsqueda y filtros seleccionados." />
        ) : (
          <div className="grid max-h-[420px] gap-2 overflow-y-auto md:grid-cols-2">
            {visible.map((p) => {
              const selected = validSelection.includes(p.id);
              const imageUrl = p.primaryImageId ? assets[p.primaryImageId]?.url : undefined;
              return (
                <button key={p.id} type="button" aria-pressed={selected} onClick={() => setSelection((cur) => toggleSelection(cur.filter((id) => !excludeIds.includes(id)), p.id, multiple))} className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${selected ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10" : "border-slate-200 hover:border-blue-300 dark:border-slate-800"}`}>
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                    {imageUrl ? <img src={imageUrl} alt={assets[p.primaryImageId!]?.altText || p.name} className="h-full w-full object-cover" loading="lazy" /> : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2"><p className="truncate text-sm font-semibold">{p.name}</p>{selected && <Check className="h-4 w-4 text-blue-600" />}</div>
                    <p className="text-[11px] text-slate-500">{TYPE_LABELS[p.type]} · {p.categories?.map((c) => c.category.name).join(", ") || "Sin categoría"}</p>
                    <p className="mt-1 text-xs font-semibold">{formatMoney(p.priceCents, p.currency)} · {STATUS_LABELS[p.status]} · {AVAIL_LABELS[p.availability]}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border px-2 py-1 text-xs disabled:opacity-40">Anterior</button><button type="button" disabled={page * pageSize >= total} onClick={() => setPage((p) => p + 1)} className="rounded border px-2 py-1 text-xs disabled:opacity-40">Siguiente</button></div>
          <div className="flex gap-2"><ActionButton variant="secondary" size="sm" onClick={onClose}>Cancelar</ActionButton><ActionButton size="sm" onClick={() => { onConfirm(validSelection); onClose(); }}>Confirmar selección ({validSelection.length})</ActionButton></div>
        </div>
      </div>
    </Modal>
  );
}
