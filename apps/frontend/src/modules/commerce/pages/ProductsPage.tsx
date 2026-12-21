import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, Copy, Eye, Pencil, Plus, Send } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import DataTable from "@/components/common/DataTable";
import ActionButton from "@/components/common/ActionButton";
import StatusBadge from "@/components/common/StatusBadge";
import EmptyState from "@/components/common/EmptyState";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import Modal from "@/components/common/Modal";
import { useToast } from "@/hooks/useToast";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { formatDateTimeWithTime } from "@/modules/comun/utils/labels";
import { getApiErrorMessage } from "@/utils/apiError";
import { archiveProduct, duplicateProduct, listCategories, listProducts, publishProduct, type CategoryDto, type ProductDto } from "../services/commerceService";
import { formatMoney } from "../utils/format";

const TYPE_LABELS: Record<string, string> = { DIGITAL: "Digital", PHYSICAL: "Físico", SERVICE: "Servicio", BOOKABLE_SERVICE: "Servicio con reserva" };
const AVAIL_LABELS: Record<string, string> = { AVAILABLE: "Disponible", COMING_SOON: "Próximamente", OUT_OF_STOCK: "Agotado", UNAVAILABLE: "No disponible" };
const STATUS_LABELS: Record<string, string> = { DRAFT: "Borrador", PUBLISHED: "Publicado", ARCHIVED: "Archivado" };


export default function ProductsPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showSuccess, showError } = useToast();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [stats, setStats] = useState({ total: 0, DIGITAL: 0, PHYSICAL: 0, SERVICE: 0, BOOKABLE_SERVICE: 0 });
  const [search, setSearch] = useState("");
  const [type, setType] = useState(""); const [status, setStatus] = useState(""); const [availability, setAvailability] = useState(""); const [categoryId, setCategoryId] = useState("");
  const [sort, setSort] = useState("order"); const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(10); const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "publish" | "archive"; product: ProductDto } | null>(null);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true); setError("");
      const [list, cats] = await Promise.all([listProducts(scope, { search, type, status, availability, categoryId, sort, page, pageSize }), listCategories(scope)]);
      setProducts(list.data); setStats(list.stats); setTotal(list.total); setCategories(cats);
    } catch (e) { setError(getApiErrorMessage(e, "No fue posible cargar los productos.")); }
    finally { setLoading(false); }
  }, [ready, scope, search, type, status, availability, categoryId, sort, page, pageSize]);
  useEffect(() => { void load(); }, [load]);

  const runAction = async (kind: "publish" | "archive", product: ProductDto) => {
    try {
      const updated = kind === "publish" ? await publishProduct(scope, product.id) : await archiveProduct(scope, product.id);
      showSuccess(kind === "publish" ? `Producto publicado (${updated.name}).` : `Producto archivado (${updated.name}).`);
      setConfirm(null); await load();
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible completar la acción.")); }
  };
  const duplicate = async (product: ProductDto) => {
    try { const copy = await duplicateProduct(scope, product.id); showSuccess(`Duplicado como borrador: ${copy.name}`); await load(); }
    catch (e) { showError(getApiErrorMessage(e, "No fue posible duplicar el producto.")); }
  };

  if (!ready) return <Card className="p-6">Selecciona un sitio.</Card>;

  return (
    <div className="w-full space-y-6">
      <PageHeader title="Productos" subtitle="Catálogo comercial del sitio: digitales, físicos, servicios y servicios con reserva." action={<Link to="/comercio/productos/nuevo"><ActionButton size="sm"><Plus className="h-3.5 w-3.5" />Nuevo producto</ActionButton></Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[{ l: "Total", v: stats.total }, { l: "Digitales", v: stats.DIGITAL }, { l: "Físicos", v: stats.PHYSICAL }, { l: "Servicios", v: stats.SERVICE }, { l: "Con reserva", v: stats.BOOKABLE_SERVICE }].map((s) => (
          <Card key={s.l} hover={false} className="p-4"><p className="text-[11px] font-semibold uppercase text-slate-500">{s.l}</p><p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{s.v}</p></Card>
        ))}
      </div>
      <Card hover={false} className="space-y-4 p-4 sm:p-5">
        <div className="grid gap-2 md:grid-cols-6">
          <input className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900 md:col-span-2" placeholder="Buscar por nombre o SKU" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}><option value="">Todos los tipos</option>{Object.entries(TYPE_LABELS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}><option value="">Todas las categorías</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Todos los estados</option>{Object.entries(STATUS_LABELS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={availability} onChange={(e) => { setAvailability(e.target.value); setPage(1); }}><option value="">Disponibilidad</option>{Object.entries(AVAIL_LABELS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <div className="flex justify-between gap-2">
          <select className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-800 dark:bg-slate-900" value={sort} onChange={(e) => setSort(e.target.value)}><option value="order">Orden de presentación</option><option value="recent">Más recientes</option><option value="name">Nombre</option><option value="price_asc">Precio menor</option><option value="price_desc">Precio mayor</option></select>
          <ActionButton size="sm" variant="secondary" onClick={() => void load()}>Actualizar</ActionButton>
        </div>
        {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10">{error}</div>}
        {loading ? <div className="space-y-2"><SkeletonLoader count={4} /><SkeletonLoader count={4} /><SkeletonLoader count={4} /></div> : products.length === 0 ? (
          <EmptyState title="Sin productos" description="Crea el primer producto o ajusta los filtros del catálogo." />
        ) : (
          <DataTable headers={[
            { key: "name", label: "Producto", render: (p: ProductDto) => <Link to={`/comercio/productos/${p.id}`} className="font-semibold text-blue-600 hover:underline">{p.name}</Link> },
            { key: "sku", label: "SKU", render: (p: ProductDto) => p.sku ?? "—" },
            { key: "type", label: "Tipo", render: (p: ProductDto) => TYPE_LABELS[p.type] },
            { key: "category", label: "Categoría", render: (p: ProductDto) => p.categories?.map((c) => c.category.name).join(", ") || "—" },
            { key: "price", label: "Precio", render: (p: ProductDto) => formatMoney(p.priceCents, p.currency) },
            { key: "availability", label: "Disponibilidad", render: (p: ProductDto) => AVAIL_LABELS[p.availability] },
            { key: "status", label: "Estado", render: (p: ProductDto) => <StatusBadge status={STATUS_LABELS[p.status]} /> },
            { key: "updatedAt", label: "Modificado", render: (p: ProductDto) => p.updatedAt ? formatDateTimeWithTime(p.updatedAt) : "—" },
            { key: "actions", label: "Acciones", render: (p: ProductDto) => (
              <div className="flex flex-wrap gap-1">
                <Link to={`/comercio/productos/${p.id}`} title="Editar" className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"><Pencil className="h-3.5 w-3.5" /></Link>
                <Link to={`/comercio/productos/${p.id}?tab=preview`} title="Previsualizar" className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"><Eye className="h-3.5 w-3.5" /></Link>
                <button type="button" title="Duplicar como borrador" onClick={() => void duplicate(p)} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"><Copy className="h-3.5 w-3.5" /></button>
                {p.status !== "ARCHIVED" && <button type="button" title="Publicar" onClick={() => setConfirm({ kind: "publish", product: p })} className="rounded p-1 text-emerald-600 hover:bg-emerald-50"><Send className="h-3.5 w-3.5" /></button>}
                {p.status !== "ARCHIVED" && <button type="button" title="Archivar" onClick={() => setConfirm({ kind: "archive", product: p })} className="rounded p-1 text-amber-600 hover:bg-amber-50"><Archive className="h-3.5 w-3.5" /></button>}
              </div>
            ) },
          ]} rows={products} getRowKey={(p: ProductDto) => p.id} />
        )}
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>{total} producto(s) · Página {page}</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border px-2 py-1 disabled:opacity-40">Anterior</button>
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} className="rounded border px-2 py-1"><option value={10}>10 / página</option><option value={20}>20 / página</option></select>
            <button type="button" disabled={page * pageSize >= total} onClick={() => setPage((p) => p + 1)} className="rounded border px-2 py-1 disabled:opacity-40">Siguiente</button>
          </div>
        </div>
      </Card>
      <Modal open={Boolean(confirm)} onClose={() => setConfirm(null)} title={confirm?.kind === "publish" ? "Publicar producto" : "Archivar producto"} size="sm">
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">{confirm?.kind === "publish" ? "Los cambios preparados se publicarán en el catálogo público del sitio." : "El producto dejará de exponerse en el catálogo público y conservará su historial."}</p>
          <p className="text-sm font-semibold">{confirm?.product.name}</p>
          <div className="flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setConfirm(null)}>Cancelar</ActionButton><ActionButton variant="success" onClick={() => confirm && void runAction(confirm.kind, confirm.product)}>{confirm?.kind === "publish" ? "Publicar ahora" : "Archivar"}</ActionButton></div>
        </div>
      </Modal>
    </div>
  );
}
