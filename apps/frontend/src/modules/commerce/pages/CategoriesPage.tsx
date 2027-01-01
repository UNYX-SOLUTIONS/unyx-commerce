import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2, Send } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import DataTable from "@/components/common/DataTable";
import ActionButton from "@/components/common/ActionButton";
import StatusBadge from "@/components/common/StatusBadge";
import Modal from "@/components/common/Modal";
import EmptyState from "@/components/common/EmptyState";
import SkeletonLoader from "@/components/common/SkeletonLoader";
import SlugField from "@/components/common/SlugField";
import { useToast } from "@/hooks/useToast";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { getApiErrorMessage } from "@/utils/apiError";
import { createCategory, deleteCategory, listCategories, publishCategory, updateCategory, type CategoryDto } from "../services/commerceService";

const emptyForm = { name: "", slug: "", description: "", parentId: "", order: 0, visible: true, seoTitle: "", seoDescription: "" };
export default function CategoriesPage() {
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showSuccess, showError } = useToast();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CategoryDto[]>([]);
  const [editing, setEditing] = useState<CategoryDto | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!ready) return;
    try { setLoading(true); setRows(await listCategories(scope)); }
    catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar las categorías.")); }
    finally { setLoading(false); }
  }, [ready, scope, showError]);
  useEffect(() => { void load(); }, [load]);

  const openCreate = () => { setEditing(null); setForm(emptyForm); setOpen(true); };
  const openEdit = (c: CategoryDto) => { setEditing(c); setForm({ name: c.name, slug: c.slug, description: c.description, parentId: c.parentId ?? "", order: c.order, visible: c.visible, seoTitle: c.seo?.title ?? "", seoDescription: c.seo?.description ?? "" }); setOpen(true); };
  const save = async () => {
    try {
      setSaving(true);
      const payload = { name: form.name, slug: form.slug, description: form.description, imageMediaId: null, parentId: form.parentId || null, order: Number(form.order), visible: form.visible, seo: { title: form.seoTitle, description: form.seoDescription, ogImageMediaId: null, canonicalUrl: "", indexable: true } };
      if (editing) { await updateCategory(scope, editing.id, payload); showSuccess("Categoría actualizada como borrador."); }
      else { await createCategory(scope, payload); showSuccess("Categoría creada como borrador."); }
      setOpen(false); await load();
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible guardar la categoría.")); }
    finally { setSaving(false); }
  };
  const publish = async (c: CategoryDto) => { try { await publishCategory(scope, c.id); showSuccess("Categoría publicada."); await load(); } catch (e) { showError(getApiErrorMessage(e, "No fue posible publicar la categoría.")); } };
  const remove = async (c: CategoryDto) => { try { await deleteCategory(scope, c.id); showSuccess("Categoría eliminada."); await load(); } catch (e) { showError(getApiErrorMessage(e, "No se puede eliminar la categoría.")); } };

  const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-900";
  return (
    <div className="space-y-6">
      <PageHeader title="Categorías" subtitle="Categorías publicadas y visibles para el catálogo; «Todos» es un filtro general no almacenado." action={<ActionButton size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" />Nueva categoría</ActionButton>} />
      <Card hover={false} className="p-4 sm:p-5">
        {loading ? <SkeletonLoader count={4} /> : rows.length === 0 ? <EmptyState title="Sin categorías" description="Crea la primera categoría del catálogo." /> : (
          <DataTable headers={[
            { key: "name", label: "Nombre" }, { key: "slug", label: "Slug" },
            { key: "parent", label: "Padre", render: (c: CategoryDto) => rows.find((r) => r.id === c.parentId)?.name ?? "—" },
            { key: "order", label: "Orden" }, { key: "visible", label: "Visible", render: (c: CategoryDto) => c.visible ? "Sí" : "No" },
            { key: "productsCount", label: "Productos" },
            { key: "status", label: "Estado", render: (c: CategoryDto) => <StatusBadge status={c.status === "PUBLISHED" ? "Publicado" : c.status === "ARCHIVED" ? "Archivado" : "Borrador"} /> },
            { key: "actions", label: "Acciones", render: (c: CategoryDto) => (
              <div className="flex gap-1">
                <button type="button" title="Editar" onClick={() => openEdit(c)} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"><Pencil className="h-3.5 w-3.5" /></button>
                <button type="button" title="Publicar" onClick={() => void publish(c)} className="rounded p-1 text-emerald-600 hover:bg-emerald-50"><Send className="h-3.5 w-3.5" /></button>
                <button type="button" title="Eliminar" onClick={() => void remove(c)} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ) },
          ]} rows={rows} getRowKey={(c: CategoryDto) => c.id} />
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Editar categoría" : "Nueva categoría"} size="md">
        <div className="space-y-3">
          <input className={input} placeholder="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <SlugField
            label="Slug"
            required
            name={form.name}
            value={form.slug}
            onChange={(slug) => setForm({ ...form, slug })}
            autoFromName={!editing}
            takenSlugs={rows.map((c) => c.slug)}
            excludeSlug={editing?.slug}
            placeholder="slug-de-categoria"
            inputClassName={input}
          />
          <textarea className={input} rows={3} placeholder="Descripción" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <select className={input} value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })}><option value="">Sin categoría padre</option>{rows.filter((r) => r.id !== editing?.id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><input type="number" min={0} className={input} aria-label="Orden" value={form.order} onChange={(e) => setForm({ ...form, order: Number(e.target.value) })} /><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.visible} onChange={(e) => setForm({ ...form, visible: e.target.checked })} />Visible</label></div>
          <input className={input} placeholder="Título SEO" value={form.seoTitle} onChange={(e) => setForm({ ...form, seoTitle: e.target.value })} />
          <textarea className={input} rows={2} placeholder="Meta descripción" value={form.seoDescription} onChange={(e) => setForm({ ...form, seoDescription: e.target.value })} />
          <div className="flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setOpen(false)}>Cancelar</ActionButton><ActionButton onClick={() => void save()} disabled={saving}>{saving ? "Guardando…" : "Guardar borrador"}</ActionButton></div>
        </div>
      </Modal>
    </div>
  );
}
