import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Plus, Save, Send, Trash2, Upload } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import ActionButton from "@/components/common/ActionButton";
import InfoBadge from "@/components/common/InfoBadge";
import Modal from "@/components/common/Modal";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import SlugField from "@/components/common/SlugField";
import UploadProgress, { type UploadTaskView } from "@/components/common/UploadProgress";
import MediaImagePicker from "@/modules/cms/components/MediaImagePicker";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { listMedia, uploadMedia } from "@/modules/cms/services/cmsService";
import { getUploadLimits, type UploadLimitsDto } from "@/modules/configuracion/services/storageService";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { describeUploadError, isUploadCancelledError } from "@/utils/upload";
import type { MediaAssetDto } from "@unyx-commerce/shared-types";
import ProductSelector from "../components/ProductSelector";
import CategoryMultiSelect from "../components/CategoryMultiSelect";
import { createProduct, deleteDigitalAsset, downloadDigitalAssetAdmin, getProduct, listCategories, listDigitalAssets, listProducts, publishProduct, updateProduct, uploadDigitalAsset, type CategoryDto, type ProductDto, type ProductInput } from "../services/commerceService";
import { saveBlobAsFile } from "@/utils/download";
import { formatMoney } from "../utils/format";
import { formatBytes } from "@/modules/comun/utils/labels";
import { centsToDollarInput, parseDollarsToCents } from "@/utils/money";

type Tab = "general" | "images" | "pricing" | "inventory" | "digital" | "related" | "seo" | "preview";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "general", label: "Información general" }, { id: "images", label: "Imágenes" }, { id: "pricing", label: "Precios" },
  { id: "inventory", label: "Inventario y variantes" }, { id: "digital", label: "Archivo digital" },
  { id: "related", label: "Productos relacionados" }, { id: "seo", label: "SEO" }, { id: "preview", label: "Previsualizar" },
];
const DEFAULT_DIGITAL_POLICY = { maxDownloads: 3, accessPeriodDays: 30, linkTtlMinutes: 60 } as const;
type DigitalPolicyValues = { maxDownloads: number | null; accessPeriodDays: number | null; linkTtlMinutes: number };
function readDigitalPolicy(attributes: Record<string, unknown> | undefined): DigitalPolicyValues {
  const raw = attributes?.digitalPolicy;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    return {
      maxDownloads: record.maxDownloads === null ? null : typeof record.maxDownloads === "number" ? record.maxDownloads : DEFAULT_DIGITAL_POLICY.maxDownloads,
      accessPeriodDays: record.accessPeriodDays === null ? null : typeof record.accessPeriodDays === "number" ? record.accessPeriodDays : DEFAULT_DIGITAL_POLICY.accessPeriodDays,
      linkTtlMinutes: typeof record.linkTtlMinutes === "number" ? record.linkTtlMinutes : DEFAULT_DIGITAL_POLICY.linkTtlMinutes,
    };
  }
  return { ...DEFAULT_DIGITAL_POLICY };
}
const defaultInput: ProductInput = { name: "", slug: "", sku: "", type: "DIGITAL", shortDescription: "", description: "", primaryImageId: null, priceCents: null, compareAtPriceCents: null, currency: "USD", taxConfig: { taxable: true, taxClass: "standard" }, availability: "AVAILABLE", visible: true, featured: false, sortOrder: 0, attributes: { digitalPolicy: { ...DEFAULT_DIGITAL_POLICY } }, categoryIds: [], images: [], variants: [], relatedProductIds: [], seo: { title: "", description: "", ogImageMediaId: null, canonicalUrl: "", indexable: true } };
const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-slate-900";
const label = "block text-xs font-semibold text-slate-700 dark:text-slate-300";

function toInput(p: ProductDto): ProductInput {
  const attributes = { ...(p.attributes ?? {}) };
  if (p.type === "DIGITAL" && !attributes.digitalPolicy) attributes.digitalPolicy = { ...DEFAULT_DIGITAL_POLICY };
  return { name: p.name, slug: p.slug, sku: p.sku, type: p.type, shortDescription: p.shortDescription, description: p.description, primaryImageId: p.primaryImageId, priceCents: p.priceCents, compareAtPriceCents: p.compareAtPriceCents, currency: p.currency, taxConfig: p.taxConfig, availability: p.availability, visible: p.visible, featured: p.featured, sortOrder: p.sortOrder, attributes, categoryIds: p.categories?.map((c) => c.categoryId) ?? p.categoryIds ?? [], images: p.images.map((i) => ({ mediaAssetId: i.mediaAssetId, altText: i.altText })), variants: p.variants, relatedProductIds: p.relatedFrom?.map((r: { relatedProductId: string }) => r.relatedProductId) ?? p.relatedProductIds ?? [], seo: p.seo ?? { title: "", description: "", ogImageMediaId: null, canonicalUrl: "", indexable: true } };
}

export default function ProductEditorPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === "nuevo";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { tenantId, siteId, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const { showSuccess, showError } = useToast();
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [product, setProduct] = useState<ProductDto | null>(null);
  const [form, setForm] = useState<ProductInput>(defaultInput);
  const [tab, setTab] = useState<Tab>((searchParams.get("tab") as Tab) || "general");
  const [media, setMedia] = useState<MediaAssetDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [allProducts, setAllProducts] = useState<ProductDto[]>([]);
  const [assets, setAssets] = useState<NonNullable<ProductDto["digitalAssets"]>>([]);
  const [assetTask, setAssetTask] = useState<UploadTaskView | null>(null);
  const [deletingAssetId, setDeletingAssetId] = useState<string | null>(null);
  const [downloadingAsset, setDownloadingAsset] = useState<{ id: string; name: string; loaded: number; total: number; percent: number } | null>(null);
  const downloadControllerRef = useRef<AbortController | null>(null);
  const [uploadLimits, setUploadLimits] = useState<UploadLimitsDto | null>(null);
  const uploadControllerRef = useRef<AbortController | null>(null);
  const uploadFileRef = useRef<File | null>(null);
  const assetIdsBeforeUploadRef = useRef<Set<string>>(new Set());
  const [relatedSelectorOpen, setRelatedSelectorOpen] = useState(false);
  const [priceInput, setPriceInput] = useState(() => centsToDollarInput(defaultInput.priceCents));
  const [compareAtInput, setCompareAtInput] = useState(() => centsToDollarInput(defaultInput.compareAtPriceCents));
  const [priceError, setPriceError] = useState("");
  const [compareAtError, setCompareAtError] = useState("");
  const digitalPolicy = readDigitalPolicy(form.attributes);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      const [mediaList, cats, list] = await Promise.all([listMedia(scope, { kind: "IMAGE" }), listCategories(scope), listProducts(scope, { pageSize: 100 })]);
      setMedia(mediaList); setCategories(cats); setAllProducts(list.data);
      void getUploadLimits(scope).then(setUploadLimits).catch(() => setUploadLimits(null));
      if (!isNew && id) {
        const p = await getProduct(scope, id);
        const loaded = toInput(p);
        setProduct(p); setForm(loaded);
        setPriceInput(centsToDollarInput(loaded.priceCents));
        setCompareAtInput(centsToDollarInput(loaded.compareAtPriceCents));
        setPriceError(""); setCompareAtError("");
        setAssets(await listDigitalAssets(scope, id));
      }
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible cargar el producto.")); }
    finally { setLoading(false); }
  }, [ready, scope, isNew, id, showError]);
  useEffect(() => { void load(); }, [load]);

  const validate = () => {
    if (!form.name.trim()) return "El nombre es obligatorio.";
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug)) return "El slug solo permite minúsculas, números y guiones.";
    if (priceError) return priceError;
    if (compareAtError) return compareAtError;
    if (form.priceCents != null && form.priceCents < 0) return "El precio no puede ser negativo.";
    if (form.type === "DIGITAL" && form.availability === "AVAILABLE" && form.priceCents == null) return "Un producto digital disponible debe tener precio confirmado; usa Próximamente o define el precio.";
    return "";
  };
  const saveDraft = async () => {
    const err = validate(); if (err) { showError(err); return null; }
    try {
      setSaving(true);
      const saved = isNew ? await createProduct(scope, form) : await updateProduct(scope, id!, form);
      setProduct(saved); setForm(toInput(saved)); showSuccess("Borrador guardado sin exponer cambios al catálogo público.");
      if (isNew) navigate(`/comercio/productos/${saved.id}`, { replace: true });
      return saved;
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible guardar el producto.")); return null; }
    finally { setSaving(false); }
  };
  const doPublish = async () => {
    const err = validate(); if (err) { showError(err); setConfirmPublish(false); return; }
    try {
      setPublishing(true);
      let targetId = id;
      if (isNew) { const saved = await createProduct(scope, form); targetId = saved.id; }
      const published = await publishProduct(scope, targetId!, isNew ? undefined : form);
      setProduct(published); setForm(toInput(published)); setConfirmPublish(false);
      showSuccess("Producto publicado correctamente en el catálogo.");
      if (isNew) navigate(`/comercio/productos/${published.id}`, { replace: true });
    } catch (e) { showError(getApiErrorMessage(e, "No fue posible publicar el producto.")); }
    finally { setPublishing(false); }
  };
  const uploadImage = async (file: File) => { try { const asset = await uploadMedia(scope, file, ""); setMedia((m) => [asset, ...m]); return asset.id; } catch (e) { showError(getApiErrorMessage(e, "No se pudo subir la imagen.")); return null; } };
  const updatePolicyField = (field: "maxDownloads" | "accessPeriodDays", raw: string) => {
    const trimmed = raw.trim();
    let value: number | null;
    if (trimmed === "") value = null;
    else {
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      value = Math.floor(parsed);
    }
    const nextPolicy = { ...readDigitalPolicy(form.attributes), [field]: value };
    setForm((prev) => ({ ...prev, attributes: { ...prev.attributes, digitalPolicy: nextPolicy } }));
  };
  const startAssetUpload = async (file: File) => {
    if (!id) return;
    uploadFileRef.current = file;
    const controller = new AbortController();
    uploadControllerRef.current = controller;
    const policy = readDigitalPolicy(form.attributes);
    setAssetTask({ fileName: file.name, fileSize: file.size, phase: "preparing", loaded: 0, percent: 0 });
    try {
      await uploadDigitalAsset(scope, id, file, { maxDownloads: policy.maxDownloads, accessPeriodDays: policy.accessPeriodDays }, {
        signal: controller.signal,
        onProgress: (update) => setAssetTask((prev) => prev ? { ...prev, phase: update.phase, loaded: update.loaded, percent: update.percent, error: undefined } : prev),
      });
      setAssets(await listDigitalAssets(scope, id));
      setAssetTask((prev) => prev ? { ...prev, phase: "completed", loaded: file.size, percent: 100, error: undefined } : prev);
      showSuccess("Archivo digital privado cargado y registrado.");
    } catch (error) {
      if (isUploadCancelledError(error)) {
        setAssetTask((prev) => prev ? { ...prev, phase: "cancelled", error: "Carga cancelada. Si el servidor alcanzó a procesarla, al reintentar se verificará antes de subir de nuevo." } : prev);
      } else {
        const message = describeUploadError(error, "No fue posible cargar el archivo privado.");
        setAssetTask((prev) => prev ? { ...prev, phase: "error", error: message } : prev);
        showError(message);
      }
    } finally {
      uploadControllerRef.current = null;
    }
  };
  const handleAssetUpload = async (file: File | undefined) => {
    if (!file || !id) return;
    assetIdsBeforeUploadRef.current = new Set(assets.map((asset) => asset.id));
    await startAssetUpload(file);
  };
  const cancelAssetUpload = () => {
    uploadControllerRef.current?.abort();
  };
  const retryAssetUpload = async () => {
    const file = uploadFileRef.current;
    if (!file || !id) return;
    // Antes de reenviar (operación cancelada/incierta) verifica si el backend ya registró el archivo.
    setAssetTask((prev) => prev ? { ...prev, phase: "verifying", error: undefined } : prev);
    try {
      const latest = await listDigitalAssets(scope, id);
      const before = assetIdsBeforeUploadRef.current;
      const registered = latest.find((asset) => !before.has(asset.id) && asset.originalName === file.name && asset.sizeBytes === file.size);
      setAssets(latest);
      if (registered) {
        setAssetTask((prev) => prev ? { ...prev, phase: "completed", loaded: file.size, percent: 100, error: undefined } : prev);
        showSuccess("La carga anterior sí se registró; no se duplicó la versión.");
        return;
      }
    } catch {
      // Si no se puede verificar, se intenta de nuevo; el backend evita duplicados por checksum.
    }
    await startAssetUpload(file);
  };
  useEffect(() => () => {
    downloadControllerRef.current?.abort();
  }, []);

  const handleDownloadAsset = async (asset: NonNullable<ProductDto["digitalAssets"]>[number]) => {
    if (!id || downloadingAsset) return;
    const controller = new AbortController();
    downloadControllerRef.current = controller;
    setDownloadingAsset({ id: asset.id, name: asset.originalName, loaded: 0, total: asset.sizeBytes, percent: 0 });
    try {
      const result = await downloadDigitalAssetAdmin(scope, id, asset.id, {
        fallbackFileName: asset.originalName,
        expectedSizeBytes: asset.sizeBytes,
        signal: controller.signal,
        onProgress: (update) => setDownloadingAsset((prev) => prev ? { ...prev, loaded: update.loaded, total: update.total || asset.sizeBytes, percent: update.percent } : prev),
      });
      saveBlobAsFile(result.blob, result.filename);
      showSuccess(`Descarga preparada: ${result.filename}`);
    } catch (error) {
      if (isUploadCancelledError(error)) showError("Descarga cancelada.");
      else showError(getApiErrorMessage(error, "No fue posible descargar el archivo digital."));
    } finally {
      downloadControllerRef.current = null;
      setDownloadingAsset(null);
    }
  };
  const cancelAssetDownload = () => downloadControllerRef.current?.abort();

  const handleDeleteAsset = async (assetId: string) => {
    if (!id) return;
    try {
      setDeletingAssetId(assetId);
      await deleteDigitalAsset(scope, id, assetId);
      setAssets(await listDigitalAssets(scope, id));
      showSuccess("Versión histórica eliminada del almacenamiento y de Commerce.");
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible eliminar el archivo digital; la referencia local se conservó."));
      setAssets(await listDigitalAssets(scope, id).catch(() => assets));
    } finally {
      setDeletingAssetId(null);
    }
  };

  if (!ready) return <Card className="p-6">Selecciona un sitio.</Card>;
  if (loading) return <div className="flex justify-center py-16"><LoadingSpinner size="md" /></div>;
  if (tab === "preview") return <div className="space-y-4"><PageHeader title="Previsualizar producto" subtitle={form.name || "Borrador"} action={<ActionButton variant="secondary" size="sm" onClick={() => setTab("general")}><ArrowLeft className="h-3.5 w-3.5" />Volver</ActionButton>} /><Card className="space-y-3 p-6"><InfoBadge variant="info">Vista previa del borrador. No modifica el catálogo público.</InfoBadge><h1 className="font-display text-3xl font-bold">{form.name}</h1><p className="text-sm text-slate-500">{form.shortDescription}</p><p className="whitespace-pre-wrap text-sm">{form.description}</p><p className="text-lg font-semibold">{formatMoney(form.priceCents, form.currency)}</p><p className="text-xs text-slate-500">Tipo: {form.type} · Disponibilidad: {form.availability}</p></Card></div>;

  return (
    <div className="space-y-5">
      <PageHeader title={isNew ? "Nuevo producto" : form.name || "Producto"} subtitle={product ? `Estado: ${product.status}${product.hasUnpublishedChanges ? " · cambios sin publicar" : ""}` : "Borrador"}
        action={<div className="flex flex-wrap gap-2"><Link to="/comercio/productos"><ActionButton size="sm" variant="secondary"><ArrowLeft className="h-3.5 w-3.5" />Volver</ActionButton></Link><ActionButton size="sm" variant="secondary" onClick={() => void saveDraft()} disabled={saving || publishing}><Save className="h-3.5 w-3.5" />{saving ? "Guardando…" : "Guardar borrador"}</ActionButton><ActionButton size="sm" variant="success" onClick={() => setConfirmPublish(true)} disabled={saving || publishing}><Send className="h-3.5 w-3.5" />Publicar</ActionButton></div>} />
      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-2 dark:border-slate-800">
        {TABS.filter((t) => {
          if (t.id === "digital") return form.type === "DIGITAL";
          if (t.id === "inventory") return form.type === "PHYSICAL" || form.type === "BOOKABLE_SERVICE" || form.type === "SERVICE";
          return true;
        }).map((t) => <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === t.id ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>{t.label}</button>)}
      </div>

      <Card hover={false} className="space-y-4 p-5">
        {tab === "general" && <>
          <div className="grid gap-4 md:grid-cols-2">
            <div><label className={label}>Nombre *</label><input className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <SlugField
              label="Slug"
              required
              name={form.name}
              value={form.slug}
              onChange={(slug) => setForm((prev) => ({ ...prev, slug }))}
              autoFromName={isNew}
              takenSlugs={allProducts.filter((p) => p.id !== id).map((p) => p.slug)}
              excludeSlug={product?.slug}
              inputClassName={input}
            />
            <div><label className={label}>SKU / código interno</label><input className={input} value={form.sku ?? ""} onChange={(e) => setForm({ ...form, sku: e.target.value || null })} /></div>
            <div><label className={label}>Tipo de producto</label><select className={input} value={form.type} onChange={(e) => { const type = e.target.value as ProductInput["type"]; setForm({ ...form, type, availability: type === "PHYSICAL" && form.availability === "AVAILABLE" ? "AVAILABLE" : form.availability }); }}><option value="DIGITAL">Digital</option><option value="PHYSICAL">Físico</option><option value="SERVICE">Servicio</option><option value="BOOKABLE_SERVICE">Servicio con reserva</option></select></div>
            <div><label className={label}>Disponibilidad comercial</label><select className={input} value={form.availability} onChange={(e) => setForm({ ...form, availability: e.target.value as ProductInput["availability"] })}><option value="AVAILABLE">Disponible</option><option value="COMING_SOON">Próximamente</option><option value="OUT_OF_STOCK">Agotado</option><option value="UNAVAILABLE">No disponible</option></select></div>
            <div><label className={label}>Orden de presentación</label><input type="number" min={0} className={input} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })} /></div>
          </div>
          <div><label className={label}>Descripción corta</label><textarea className={input} rows={2} value={form.shortDescription} onChange={(e) => setForm({ ...form, shortDescription: e.target.value })} /></div>
          <div><label className={label}>Descripción completa</label><textarea className={input} rows={6} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className={label}>Categorías</label>
              <CategoryMultiSelect
                scope={scope}
                categories={categories}
                selectedIds={form.categoryIds}
                onChange={(ids) => setForm((prev) => ({ ...prev, categoryIds: ids }))}
                onCategoryCreated={(category) => setCategories((prev) => prev.some((c) => c.id === category.id) ? prev.map((c) => c.id === category.id ? { ...c, ...category } : c) : [...prev, { ...category, productsCount: category.productsCount ?? 0 }])}
                loading={loading}
              />
            </div>
            <div className="space-y-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.visible} onChange={(e) => setForm({ ...form, visible: e.target.checked })} />Visible en catálogo</label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} />Producto destacado</label></div>
          </div>
        </>}

        {tab === "images" && <>
          <MediaImagePicker label="Imagen principal" value={form.primaryImageId} media={media} onChange={(v) => setForm({ ...form, primaryImageId: v })} onUpload={uploadImage} />
          <div className="space-y-2"><div className="flex items-center justify-between"><label className={label}>Galería de imágenes</label><ActionButton size="sm" variant="secondary" onClick={() => { const first = media.find((m) => !form.images.some((i) => i.mediaAssetId === m.id) && m.id !== form.primaryImageId); if (first) setForm({ ...form, images: [...form.images, { mediaAssetId: first.id, altText: first.altText || "" }] }); }}><Plus className="h-3.5 w-3.5" />Agregar imagen</ActionButton></div>
            {form.images.map((img, i) => <div key={`${img.mediaAssetId}-${i}`} className="flex items-center gap-2 rounded border p-2 text-xs dark:border-slate-800"><MediaImagePicker label={`Imagen ${i + 1}`} value={img.mediaAssetId} media={media} onChange={(v) => { const next = [...form.images]; if (v) next[i] = { ...img, mediaAssetId: v }; else next.splice(i, 1); setForm({ ...form, images: next }); }} onUpload={uploadImage} /><input className={input} placeholder="Texto alternativo" value={img.altText} onChange={(e) => { const next = [...form.images]; next[i] = { ...img, altText: e.target.value }; setForm({ ...form, images: next }); }} /><button type="button" onClick={() => setForm({ ...form, images: form.images.filter((_, idx) => idx !== i) })} className="text-rose-600"><Trash2 className="h-4 w-4" /></button></div>)}
          </div>
        </>}

        {tab === "pricing" && <>
          <InfoBadge variant="info">Ingresa los precios en dólares con hasta 2 decimales (ej. 9.99). Se convierten exactamente a centavos enteros para backend/base de datos, evitando errores de punto flotante. La configuración fiscal queda preparada; el cálculo de impuestos no forma parte de esta fase.</InfoBadge>
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className={label}>Precio regular (USD)</label>
              <input
                inputMode="decimal"
                className={`${input} ${priceError ? "border-rose-400" : ""}`}
                value={priceInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setPriceInput(raw);
                  const parsed = parseDollarsToCents(raw);
                  if (!parsed.ok) { setPriceError(parsed.error); return; }
                  setPriceError("");
                  setForm((prev) => ({ ...prev, priceCents: parsed.cents }));
                }}
                placeholder="9.99"
              />
              <p className="mt-1 text-[10px] text-slate-500">{form.priceCents == null ? "Vacío = precio pendiente" : `Se guardará como ${form.priceCents} centavos`}</p>
              {priceError && <p className="mt-1 text-[11px] text-rose-600">{priceError}</p>}
            </div>
            <div>
              <label className={label}>Precio anterior / promocional (USD, opcional)</label>
              <input
                inputMode="decimal"
                className={`${input} ${compareAtError ? "border-rose-400" : ""}`}
                value={compareAtInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setCompareAtInput(raw);
                  const parsed = parseDollarsToCents(raw);
                  if (!parsed.ok) { setCompareAtError(parsed.error); return; }
                  setCompareAtError("");
                  setForm((prev) => ({ ...prev, compareAtPriceCents: parsed.cents }));
                }}
                placeholder="14.99"
              />
              <p className="mt-1 text-[10px] text-slate-500">{form.compareAtPriceCents == null ? "Sin precio anterior" : `Se guardará como ${form.compareAtPriceCents} centavos`}</p>
              {compareAtError && <p className="mt-1 text-[11px] text-rose-600">{compareAtError}</p>}
            </div>
            <div><label className={label}>Moneda</label><input className={input} maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} /></div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div><label className={label}>Tratamiento fiscal</label><select className={input} value={form.taxConfig?.taxable ? "taxable" : "exempt"} onChange={(e) => setForm({ ...form, taxConfig: { taxable: e.target.value === "taxable", taxClass: e.target.value === "taxable" ? "standard" : "exempt" } })}><option value="taxable">Gravable (clase estándar)</option><option value="exempt">Exento / no gravable</option></select></div>
            <div><label className={label}>Clase fiscal configurable</label><input className={input} value={form.taxConfig?.taxClass ?? "standard"} onChange={(e) => setForm({ ...form, taxConfig: { ...(form.taxConfig ?? { taxable: true, taxClass: "standard" }), taxClass: e.target.value } })} /></div><div><label className={label}>Tarifa fiscal (puntos base, 1500 = 15%)</label><input type="number" min={0} max={10000} className={input} value={(form.taxConfig as { taxRateBps?: number | null } | null)?.taxRateBps ?? ""} onChange={(e) => setForm({ ...form, taxConfig: { ...(form.taxConfig ?? { taxable: true, taxClass: "standard" }), taxRateBps: e.target.value === "" ? null : Number(e.target.value) } })} /></div><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={Boolean((form.taxConfig as { pricesIncludeTax?: boolean } | null)?.pricesIncludeTax)} onChange={(e) => setForm({ ...form, taxConfig: { ...(form.taxConfig ?? { taxable: true, taxClass: "standard" }), pricesIncludeTax: e.target.checked } })} />El precio publicado incluye impuestos</label>
          </div>
          {form.priceCents == null && <InfoBadge variant="warning">Precio pendiente: el producto puede mostrarse como Próximamente, pero no será comprable como si costara cero.</InfoBadge>}
        </>}

        {tab === "inventory" && <>
          {form.type === "PHYSICAL" && <>
            <InfoBadge variant="info">Producto físico: inventario, SKU y variantes. El cálculo de envíos queda para una fase posterior.</InfoBadge>
            <div className="grid gap-4 md:grid-cols-2">
              <div><label className={label}>Peso (gramos)</label><input type="number" min={0} className={input} value={Number((form.attributes.physical as { weightGrams?: number } | undefined)?.weightGrams ?? "") || ""} onChange={(e) => setForm({ ...form, attributes: { ...form.attributes, physical: { ...(form.attributes.physical as object ?? {}), weightGrams: e.target.value ? Number(e.target.value) : null } } })} /></div>
              <div className="grid grid-cols-3 gap-2">{(['lengthCm','widthCm','heightCm'] as const).map((k) => <div key={k}><label className={label}>{k === "lengthCm" ? "Largo cm" : k === "widthCm" ? "Ancho cm" : "Alto cm"}</label><input type="number" min={0} className={input} value={Number((form.attributes.physical as Record<string, number | null> | undefined)?.[k] ?? "") || ""} onChange={(e) => setForm({ ...form, attributes: { ...form.attributes, physical: { ...(form.attributes.physical as object ?? {}), [k]: e.target.value ? Number(e.target.value) : null } } })} /></div>)}</div>
            </div>
          </>}
          {form.type === "BOOKABLE_SERVICE" && <InfoBadge variant="info">Servicio con reserva: la duración y modalidad editables se administran en Reservas → Servicios; aquí solo se conservan como atributos comerciales. Los precios no se duplican en reservas.</InfoBadge>}
          {form.type === "BOOKABLE_SERVICE" && <div className="grid gap-4 md:grid-cols-2"><div><label className={label}>Duración (minutos)</label><input type="number" min={0} className={input} value={Number(form.attributes.durationMinutes ?? "") || ""} onChange={(e) => setForm({ ...form, attributes: { ...form.attributes, durationMinutes: e.target.value ? Number(e.target.value) : null } })} /></div><div><label className={label}>Modalidad</label><select className={input} value={String((form.attributes.modalities as string[] | undefined)?.[0] ?? "Virtual")} onChange={(e) => setForm({ ...form, attributes: { ...form.attributes, modalities: [e.target.value] } })}><option>Virtual</option><option>Presencial</option></select></div></div>}
          {form.type === "PHYSICAL" && <div className="space-y-2"><div className="flex items-center justify-between"><label className={label}>Variantes</label><ActionButton size="sm" variant="secondary" onClick={() => setForm({ ...form, variants: [...form.variants, { name: "", sku: null, priceCents: null, stock: 0, attributes: {} }] })}><Plus className="h-3.5 w-3.5" />Agregar variante</ActionButton></div>
            {form.variants.map((v, i) => <div key={i} className="grid gap-2 rounded border p-2 md:grid-cols-4 dark:border-slate-800"><input className={input} placeholder="Nombre variante" value={v.name} onChange={(e) => { const n = [...form.variants]; n[i] = { ...v, name: e.target.value }; setForm({ ...form, variants: n }); }} /><input className={input} placeholder="SKU" value={v.sku ?? ""} onChange={(e) => { const n = [...form.variants]; n[i] = { ...v, sku: e.target.value || null }; setForm({ ...form, variants: n }); }} /><input type="number" className={input} placeholder="Stock" value={v.stock ?? ""} onChange={(e) => { const n = [...form.variants]; n[i] = { ...v, stock: e.target.value ? Number(e.target.value) : null }; setForm({ ...form, variants: n }); }} /><button type="button" className="text-rose-600" onClick={() => setForm({ ...form, variants: form.variants.filter((_, idx) => idx !== i) })}><Trash2 className="h-4 w-4" /></button></div>)}
          </div>}
          {form.type !== "PHYSICAL" && form.type !== "BOOKABLE_SERVICE" && <p className="text-sm text-slate-500">Este tipo de producto no requiere inventario físico ni configuración de reservas.</p>}
        </>}

        {tab === "digital" && <>
          <InfoBadge variant="info">Los archivos privados no tienen URL pública ni se exponen en Storefront. Tras confirmar el pago (sandbox o producción según la configuración de pagos) se genera un permiso de descarga para el comprador con estos límites, validados en backend. La descarga administrativa de abajo no consume el límite del comprador.</InfoBadge>
          {isNew ? <p className="text-sm text-slate-500">Guarda primero el producto para cargar su archivo digital privado.</p> : <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label className={label}>Límite de descargas del comprador</label>
                <input type="number" min={0} step={1} className={input} value={digitalPolicy.maxDownloads === null ? "" : digitalPolicy.maxDownloads} placeholder="Ilimitado" onChange={(e) => updatePolicyField("maxDownloads", e.target.value)} />
                <p className="mt-1 text-[10px] text-slate-500">Vacío = ilimitado · 0 = sin descargas · N = máximo de descargas.</p>
              </div>
              <div>
                <label className={label}>Días de acceso desde la emisión</label>
                <input type="number" min={0} step={1} className={input} value={digitalPolicy.accessPeriodDays === null ? "" : digitalPolicy.accessPeriodDays} placeholder="Sin vencimiento" onChange={(e) => updatePolicyField("accessPeriodDays", e.target.value)} />
                <p className="mt-1 text-[10px] text-slate-500">Vacío = sin vencimiento · 0 = vence al emitirse · N = días de acceso.</p>
              </div>
              <div>
                <label className={label}>Cargar archivo digital</label>
                <label className="flex cursor-pointer items-center justify-center rounded-lg border border-dashed px-3 py-2 text-xs font-semibold"><Upload className="mr-2 h-3.5 w-3.5" />Seleccionar archivo<input type="file" className="hidden" accept=".pdf,.zip,.docx,.xlsx,.pptx,.epub,.txt" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void handleAssetUpload(file); }} /></label>
                <p className="mt-1 text-[10px] text-slate-500">PDF hasta {(uploadLimits?.digitalPdfMaxUploadMb ?? 100)} MB · otros formatos hasta {(uploadLimits?.digitalOtherMaxUploadMb ?? 15)} MB. Los límites del producto se guardan con el formulario (Guardar borrador/Publicar).</p>
              </div>
            </div>
            {assetTask && (
              <UploadProgress
                task={assetTask}
                onCancel={cancelAssetUpload}
                onRetry={() => void retryAssetUpload()}
              />
            )}
            {downloadingAsset && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-100" role="status" aria-live="polite">
                <span>
                  Descargando <strong>{downloadingAsset.name}</strong> · {downloadingAsset.percent}%{" "}
                  ({formatBytes(downloadingAsset.loaded)} de {formatBytes(downloadingAsset.total || downloadingAsset.loaded)}) — {downloadingAsset.percent === 100 ? "preparando archivo..." : "recibiendo..."}
                </span>
                <button type="button" onClick={cancelAssetDownload} className="rounded border border-current/30 px-2 py-1 text-[11px] font-semibold hover:bg-white/40">Cancelar descarga</button>
              </div>
            )}
            {assets.length === 0 ? <InfoBadge variant="warning">Archivo digital pendiente de carga. No se ha generado ningún PDF comercial automáticamente.</InfoBadge> : <div className="space-y-2">{assets.map((a) => <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-xs dark:border-slate-800"><span><strong>{a.originalName}</strong> · {a.mimeType} · {formatBytes(a.sizeBytes)} · v{a.version} {a.active ? "(activo)" : "(histórico)"}{a.active ? " · usa la política configurada arriba" : ""}</span><div className="flex gap-2"><button type="button" className="font-semibold text-blue-600 underline disabled:cursor-wait disabled:opacity-50" disabled={Boolean(downloadingAsset)} title="Descarga administrativa autenticada: no consume límite del comprador" onClick={() => void handleDownloadAsset(a)}>{downloadingAsset?.id === a.id ? `Descargando... ${downloadingAsset.percent}%` : "Descargar (admin)"}</button>{!a.active && <button type="button" className="text-rose-600 disabled:opacity-40" disabled={deletingAssetId === a.id || product?.status === "PUBLISHED" || Boolean(downloadingAsset)} title={product?.status === "PUBLISHED" ? "No se pueden eliminar versiones históricas de un producto publicado" : "Eliminar versión histórica"} onClick={() => void handleDeleteAsset(a.id)}>{deletingAssetId === a.id ? "Eliminando..." : "Eliminar"}</button>}</div></div>)}</div>}
          </div>}
        </>}

        {tab === "related" && <div className="space-y-3"><div className="flex items-center justify-between"><p className="text-xs text-slate-500">Productos relacionados (orden de presentación). Se excluyen duplicados, el propio producto y referencias de otros clientes.</p><ActionButton size="sm" variant="secondary" onClick={() => setRelatedSelectorOpen(true)}><Plus className="h-3.5 w-3.5" />Seleccionar relacionados</ActionButton></div>{form.relatedProductIds.length === 0 ? <InfoBadge variant="info">Sin productos relacionados.</InfoBadge> : form.relatedProductIds.map((rid, index) => { const rel = allProducts.find((x) => x.id === rid); const move = (dir: -1 | 1) => { const arr = [...form.relatedProductIds]; const j = index + dir; if (j < 0 || j >= arr.length) return; [arr[index], arr[j]] = [arr[j]!, arr[index]!]; setForm({ ...form, relatedProductIds: arr }); }; return <div key={rid} className="flex items-center justify-between gap-2 rounded border p-2 text-xs dark:border-slate-800"><span><strong>{rel?.name ?? rid}</strong> · {rel?.type} · {rel?.status}</span><div className="flex gap-1"><button type="button" aria-label={`Subir relacionado ${index + 1}`} disabled={index === 0} onClick={() => move(-1)} className="rounded border px-1 disabled:opacity-30">↑</button><button type="button" aria-label={`Bajar relacionado ${index + 1}`} disabled={index === form.relatedProductIds.length - 1} onClick={() => move(1)} className="rounded border px-1 disabled:opacity-30">↓</button><button type="button" aria-label={`Quitar relacionado ${index + 1}`} onClick={() => setForm({ ...form, relatedProductIds: form.relatedProductIds.filter((x) => x !== rid) })} className="rounded border px-1 text-rose-600">×</button></div></div>; })}<ProductSelector open={relatedSelectorOpen} onClose={() => setRelatedSelectorOpen(false)} selectedIds={form.relatedProductIds} excludeIds={id ? [id] : []} onConfirm={(ids) => setForm({ ...form, relatedProductIds: [...new Set(ids.filter((x) => x !== id))] })} title="Seleccionar productos relacionados" /></div>}

        {tab === "seo" && <div className="space-y-3">
          <div><label className={label}>Título SEO</label><input className={input} value={form.seo?.title ?? ""} onChange={(e) => setForm({ ...form, seo: { ...(form.seo ?? { title: "", description: "", ogImageMediaId: null, canonicalUrl: "", indexable: true }), title: e.target.value } })} /></div>
          <div><label className={label}>Meta descripción</label><textarea className={input} rows={3} value={form.seo?.description ?? ""} onChange={(e) => setForm({ ...form, seo: { ...(form.seo ?? { title: "", description: "", ogImageMediaId: null, canonicalUrl: "", indexable: true }), description: e.target.value } })} /></div>
          <div><label className={label}>URL canónica</label><input className={input} value={form.seo?.canonicalUrl ?? ""} onChange={(e) => setForm({ ...form, seo: { ...(form.seo ?? { title: "", description: "", ogImageMediaId: null, canonicalUrl: "", indexable: true }), canonicalUrl: e.target.value } })} /></div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.seo?.indexable ?? true} onChange={(e) => setForm({ ...form, seo: { ...(form.seo ?? { title: "", description: "", ogImageMediaId: null, canonicalUrl: "", indexable: true }), indexable: e.target.checked } })} />Permitir indexación</label>
        </div>}
      </Card>

      <Modal open={confirmPublish} onClose={() => !publishing && setConfirmPublish(false)} title="Publicar producto" size="md">
        <div className="space-y-4"><p className="text-sm font-semibold">¿Publicar los cambios de este producto en el catálogo público?</p><p className="text-sm text-slate-600 dark:text-slate-400">Si hay un borrador guardado, se publicará exactamente su estado actual; las modificaciones locales se guardarán y publicarán automáticamente. Podrás seguir editando luego sin exponer cambios incompletos.</p><div className="flex justify-end gap-2"><ActionButton variant="secondary" onClick={() => setConfirmPublish(false)} disabled={publishing}>Cancelar</ActionButton><ActionButton variant="success" onClick={() => void doPublish()} disabled={publishing}><Send className="h-3.5 w-3.5" />{publishing ? "Publicando…" : "Publicar ahora"}</ActionButton></div></div>
      </Modal>
    </div>
  );
}
