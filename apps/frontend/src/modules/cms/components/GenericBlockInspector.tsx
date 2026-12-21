import { useEffect, useMemo, useState } from "react";
import type { CmsBlock, MediaAssetDto } from "@unyx-commerce/shared-types";
import MediaImagePicker from "./MediaImagePicker";
import ColorField from "./ColorField";
import ProductSelector from "@/modules/commerce/components/ProductSelector";
import { listProducts, type ProductDto } from "@/modules/commerce/services/commerceService";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";

const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900";
const label = "block text-xs font-semibold text-slate-700 dark:text-slate-300";

interface Props {
  block: CmsBlock;
  media: MediaAssetDto[];
  onChange: (block: CmsBlock) => void;
  onUploadImage: (file: File) => Promise<string | null | void>;
  uploading: boolean;
  onCollapse?: () => void;
}

type Target = { type: "none" } | { type: "section"; sectionKey: string } | { type: "page"; slug: string } | { type: "external"; url: string };
const TARGET_LABELS: Record<string, string> = { hero: "Hero", wordsBar: "Barra de palabras", about: "Sobre mí", advisory: "Asesorías", shop: "Shop", newsletter: "Contacto / Newsletter", legalDocument: "Documento legal", pageIntro: "Introducción editorial" };

function targetValue(target: Target) {
  if (target.type === "section") return target.sectionKey;
  if (target.type === "page") return target.slug;
  if (target.type === "external") return target.url;
  return "";
}
function parseTarget(type: Target["type"], value: string): Target {
  if (type === "section") return { type: "section", sectionKey: value.trim() };
  if (type === "page") return { type: "page", slug: value.trim() };
  if (type === "external") return { type: "external", url: value.trim() };
  return { type: "none" };
}

export default function GenericBlockInspector({ block, media, onChange, onUploadImage, uploading, onCollapse }: Props) {
  const { tenantId, siteId } = useCmsSite();
  const scope = useMemo(() => ({ tenantId: tenantId ?? "", siteId: siteId ?? "" }), [tenantId, siteId]);
  const [catalogProducts, setCatalogProducts] = useState<ProductDto[]>([]);
  const [selectorOpen, setSelectorOpen] = useState(false);
  useEffect(() => {
    if (!scope.siteId || (block.type !== "advisory" && block.type !== "shop")) return;
    listProducts(scope, { pageSize: 100 }).then((r) => setCatalogProducts(r.data)).catch(() => setCatalogProducts([]));
  }, [scope, block.type]);
  const productName = (id?: string | null) => catalogProducts.find((p) => p.id === id)?.name;
  const patch = (props: Record<string, unknown>) => onChange({ ...block, props: { ...block.props, ...props } } as CmsBlock);
  const update = (props: Record<string, unknown>) => patch(props);
  const Cta = ({ ctaKey, labelText }: { ctaKey: "cta" | "primaryCta" | "secondaryCta"; labelText: string }) => {
    const p = block.props as Record<string, unknown>;
    const cta = p[ctaKey] as { label: string; target: Target };
    const setCta = (next: { label: string; target: Target }) => update({ [ctaKey]: next });
    return (
      <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <p className={label}>{labelText}</p>
        <input className={input} placeholder="Texto del botón" value={cta.label} onChange={(e) => setCta({ ...cta, label: e.target.value })} />
        <select className={input} value={cta.target.type} onChange={(e) => setCta({ label: cta.label, target: parseTarget(e.target.value as Target["type"], targetValue(cta.target)) })}>
          <option value="none">Sin destino</option>
          <option value="section">Sección interna (#id)</option>
          <option value="page">Página del sitio</option>
          <option value="external">URL externa HTTPS</option>
        </select>
        {cta.target.type !== "none" && (
          <input className={input} placeholder={cta.target.type === "section" ? "asesorias" : cta.target.type === "page" ? "shop" : "https://..."} value={targetValue(cta.target)} onChange={(e) => setCta({ label: cta.label, target: parseTarget(cta.target.type, e.target.value) })} />
        )}
      </div>
    );
  };
  const header = (
    <div className="mb-3 flex items-center justify-between gap-2">
      <div>
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">Propiedades de la sección</h2>
        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:bg-blue-500/10 dark:text-blue-400">{TARGET_LABELS[block.type]} · v{block.schemaVersion}</span>
      </div>
      {onCollapse && <button type="button" onClick={onCollapse} aria-label="Contraer panel de propiedades" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">›</button>}
    </div>
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = block.props as Record<string, any>;
  let fields: React.ReactNode = null;
  if (block.type === "wordsBar") {
    fields = (<>
      <div className="space-y-2"><label className={label}>Palabras (una por línea)</label><textarea className={input} rows={5} value={p.words.join("\n")} onChange={(e) => update({ words: e.target.value.split("\n").map((w) => w.trim()).filter(Boolean) })} /></div>
      <div className="space-y-2"><label className={label}>Separador</label><input className={input} value={p.separator} onChange={(e) => update({ separator: e.target.value })} /></div>
      <ColorField label="Color del texto" value={p.textColor} onChange={(v) => update({ textColor: v })} />
      <ColorField label="Color de fondo" value={p.backgroundColor} onChange={(v) => update({ backgroundColor: v })} />
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={p.gradient.enabled} onChange={(e) => update({ gradient: { ...p.gradient, enabled: e.target.checked } })} /> Degradado</label>
      {p.gradient.enabled && <><ColorField label="Degradado desde" value={p.gradient.from} onChange={(v) => update({ gradient: { ...p.gradient, from: v } })} /><ColorField label="Degradado hasta" value={p.gradient.to} onChange={(v) => update({ gradient: { ...p.gradient, to: v } })} /><div className="space-y-2"><label className={label}>Ángulo</label><input type="number" min={0} max={360} className={input} value={p.gradient.angle} onChange={(e) => update({ gradient: { ...p.gradient, angle: Number(e.target.value) } })} /></div></>}
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={p.animationEnabled} onChange={(e) => update({ animationEnabled: e.target.checked })} /> Activar animación</label>
      {p.animationEnabled && <div className="space-y-2"><label className={label}>Duración (5–60 s)</label><input type="number" min={5} max={60} className={input} value={p.animationDurationSec} onChange={(e) => update({ animationDurationSec: Number(e.target.value) })} /></div>}
    </>);
  } else if (block.type === "about") {
    fields = (<>
      <div className="space-y-2"><label className={label}>Etiqueta superior</label><input className={input} value={p.eyebrow} onChange={(e) => update({ eyebrow: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Título</label><input className={input} value={p.title} onChange={(e) => update({ title: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Biografía</label><textarea className={input} rows={5} value={p.bio} onChange={(e) => update({ bio: e.target.value })} /></div>
      <MediaImagePicker label="Imagen principal" value={p.primaryImageId} media={media} onChange={(id) => update({ primaryImageId: id })} onUpload={onUploadImage} uploading={uploading} />
      <MediaImagePicker label="Imagen secundaria" value={p.secondaryImageId} media={media} onChange={(id) => update({ secondaryImageId: id })} onUpload={onUploadImage} uploading={uploading} />
      <div className="grid grid-cols-2 gap-2"><input type="number" step="0.05" min={0} max={1} className={input} aria-label="Foco principal X" value={p.primaryFocalPoint.x} onChange={(e) => update({ primaryFocalPoint: { ...p.primaryFocalPoint, x: Number(e.target.value) } })} /><input type="number" step="0.05" min={0} max={1} className={input} aria-label="Foco principal Y" value={p.primaryFocalPoint.y} onChange={(e) => update({ primaryFocalPoint: { ...p.primaryFocalPoint, y: Number(e.target.value) } })} /></div>
      <div className="grid grid-cols-2 gap-2"><input type="number" step="0.05" min={0} max={1} className={input} aria-label="Foco secundario X" value={p.secondaryFocalPoint.x} onChange={(e) => update({ secondaryFocalPoint: { ...p.secondaryFocalPoint, x: Number(e.target.value) } })} /><input type="number" step="0.05" min={0} max={1} className={input} aria-label="Foco secundario Y" value={p.secondaryFocalPoint.y} onChange={(e) => update({ secondaryFocalPoint: { ...p.secondaryFocalPoint, y: Number(e.target.value) } })} /></div>
      <select className={input} value={p.imageFit} onChange={(e) => update({ imageFit: e.target.value })}><option value="cover">Cubrir</option><option value="contain">Contener</option></select>
      <Cta ctaKey="cta" labelText="Botón" />
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={p.showStamp} onChange={(e) => update({ showStamp: e.target.checked })} /> Mostrar sello decorativo</label>
      <div className="space-y-2"><label className={label}>Texto del sello</label><input className={input} value={p.stampText} onChange={(e) => update({ stampText: e.target.value })} /></div>
    </>);
  } else if (block.type === "advisory") {
    fields = (<>
      <div className="space-y-2"><label className={label}>Etiqueta superior</label><input className={input} value={p.eyebrow} onChange={(e) => update({ eyebrow: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Título principal</label><input className={input} value={p.title} onChange={(e) => update({ title: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Descripción</label><textarea className={input} rows={3} value={p.description} onChange={(e) => update({ description: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Texto destacado</label><textarea className={input} rows={2} value={p.highlight} onChange={(e) => update({ highlight: e.target.value })} /></div>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={p.showStar} onChange={(e) => update({ showStar: e.target.checked })} /> Mostrar estrella decorativa</label>
      <div className="space-y-2"><label className={label}>Pasos (una línea: número | título)</label><textarea className={input} rows={4} value={p.steps.map((s: { number: string; title: string }) => `${s.number} | ${s.title}`).join("\n")} onChange={(e) => update({ steps: e.target.value.split("\n").map((line) => { const [n, ...rest] = line.split("|"); return { number: (n ?? "").trim() || "01", title: rest.join("|").trim() || "Paso" }; }).filter((s) => s.title) })} /></div>
      <div className="space-y-2">
        <div className="flex items-center justify-between"><label className={label}>Servicios y servicios reservables</label><button type="button" onClick={() => setSelectorOpen(true)} className="rounded-md bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white">Seleccionar servicios</button></div>
        {(p.services as Array<{ slug: string; productId?: string | null; imageMediaId: string | null; focalPoint: { x: number; y: number } }>).map((s, i) => {
          const special = s.slug === "visas" && !s.productId;
          const move = (dir: -1 | 1) => { const arr = [...p.services] as typeof s[]; const j = i + dir; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j]!, arr[i]!]; update({ services: arr }); };
          return (
            <div key={`${s.productId ?? s.slug}-${i}`} className="space-y-2 rounded-lg border border-slate-200 p-2 dark:border-slate-800">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><p className="truncate text-xs font-semibold">{special ? "Acceso a categoría: Asesorías de visas" : (productName(s.productId) ?? s.slug)}</p><p className="text-[10px] text-slate-500">{special ? "Tarjeta editorial fija · destino Shop filtro Visas (no es un producto independiente)" : s.productId ? `Producto ID: ${s.productId}` : "Referencia heredada por slug"}</p></div>
                {!special && <div className="flex gap-1"><button type="button" aria-label={`Subir servicio ${i + 1}`} disabled={i === 0} onClick={() => move(-1)} className="rounded border px-1 text-xs disabled:opacity-30">↑</button><button type="button" aria-label={`Bajar servicio ${i + 1}`} disabled={i === p.services.length - 1} onClick={() => move(1)} className="rounded border px-1 text-xs disabled:opacity-30">↓</button><button type="button" aria-label={`Quitar servicio ${i + 1}`} onClick={() => update({ services: p.services.filter((_: unknown, idx: number) => idx !== i) })} className="rounded border px-1 text-xs text-rose-600">×</button></div>}
              </div>
              {!special && <MediaImagePicker label="Imagen editorial alternativa" value={s.imageMediaId} media={media} onChange={(id) => { const arr = [...p.services]; arr[i] = { ...s, imageMediaId: id }; update({ services: arr }); }} onUpload={onUploadImage} uploading={uploading} />}
            </div>
          );
        })}
      </div>
    </>);
  } else if (block.type === "shop") {
    fields = (<>
      <div className="space-y-2"><label className={label}>Etiqueta superior</label><input className={input} value={p.eyebrow} onChange={(e) => update({ eyebrow: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Título</label><input className={input} value={p.title} onChange={(e) => update({ title: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Subtítulo</label><input className={input} value={p.subtitle} onChange={(e) => update({ subtitle: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Descripción</label><textarea className={input} rows={3} value={p.description} onChange={(e) => update({ description: e.target.value })} /></div>
      <Cta ctaKey="cta" labelText="Botón principal" />
      <div className="space-y-2">
        <div className="flex items-center justify-between"><label className={label}>Guías / productos destacados (el orden define la selección)</label><button type="button" onClick={() => setSelectorOpen(true)} className="rounded-md bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white">Seleccionar productos</button></div>
        {(p.guides as Array<{ guideId: string; productId?: string | null; imageMediaId: string | null; focalPoint: { x: number; y: number } }>).map((g, i) => {
          const move = (dir: -1 | 1) => { const arr = [...p.guides] as typeof g[]; const j = i + dir; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j]!, arr[i]!]; update({ guides: arr }); };
          return (
            <div key={`${g.productId ?? g.guideId}-${i}`} className="space-y-2 rounded-lg border border-slate-200 p-2 dark:border-slate-800">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><p className="truncate text-xs font-semibold">{productName(g.productId) ?? g.guideId}</p><p className="text-[10px] text-slate-500">{g.productId ? `Producto ID: ${g.productId}` : "Referencia heredada"}</p></div>
                <div className="flex gap-1"><button type="button" aria-label={`Subir producto ${i + 1}`} disabled={i === 0} onClick={() => move(-1)} className="rounded border px-1 text-xs disabled:opacity-30">↑</button><button type="button" aria-label={`Bajar producto ${i + 1}`} disabled={i === p.guides.length - 1} onClick={() => move(1)} className="rounded border px-1 text-xs disabled:opacity-30">↓</button><button type="button" aria-label={`Quitar producto ${i + 1}`} onClick={() => update({ guides: p.guides.filter((_: unknown, idx: number) => idx !== i) })} className="rounded border px-1 text-xs text-rose-600">×</button></div>
              </div>
              <MediaImagePicker label="Imagen editorial alternativa" value={g.imageMediaId} media={media} onChange={(id) => { const arr = [...p.guides]; arr[i] = { ...g, imageMediaId: id }; update({ guides: arr }); }} onUpload={onUploadImage} uploading={uploading} />
            </div>
          );
        })}
      </div>
    </>);
  } else if (block.type === "newsletter") {
    fields = (<>
      <div className="space-y-2"><label className={label}>Encabezado</label><input className={input} value={p.eyebrow} onChange={(e) => update({ eyebrow: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Título</label><input className={input} value={p.title} onChange={(e) => update({ title: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Descripción</label><textarea className={input} rows={3} value={p.description} onChange={(e) => update({ description: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Placeholder del correo</label><input className={input} value={p.emailPlaceholder} onChange={(e) => update({ emailPlaceholder: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Texto del botón</label><input className={input} value={p.buttonText} onChange={(e) => update({ buttonText: e.target.value })} /></div>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={p.showContactLinks} onChange={(e) => update({ showContactLinks: e.target.checked })} /> Mostrar datos de contacto y redes globales</label>
    </>);
  } else if (block.type === "legalDocument") {
    fields = (<>
      <div className="space-y-2"><label className={label}>Etiqueta superior</label><input className={input} value={p.eyebrow} onChange={(e) => update({ eyebrow: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Documento legal (Markdown seguro: #, ##, ###, listas, **negrita**)</label><textarea className={`${input} font-mono`} rows={20} value={p.markdown} onChange={(e) => update({ markdown: e.target.value })} /></div>
    </>);
  } else if (block.type === "pageIntro") {
    fields = (<>
      <div className="space-y-2"><label className={label}>Etiqueta superior</label><input className={input} value={p.eyebrow} onChange={(e) => update({ eyebrow: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Título</label><input className={input} value={p.title} onChange={(e) => update({ title: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Descripción</label><textarea className={input} rows={4} value={p.description} onChange={(e) => update({ description: e.target.value })} /></div>
      <Cta ctaKey="primaryCta" labelText="Botón principal" />
      <Cta ctaKey="secondaryCta" labelText="Botón secundario" />
      <MediaImagePicker label="Imagen editorial" value={p.imageMediaId} media={media} onChange={(id) => update({ imageMediaId: id })} onUpload={onUploadImage} uploading={uploading} />
      <div className="space-y-2"><label className={label}>Texto alternativo de imagen</label><input className={input} value={p.imageAlt} onChange={(e) => update({ imageAlt: e.target.value })} /></div>
      <div className="space-y-2"><label className={label}>Nota editorial</label><textarea className={input} rows={2} value={p.note} onChange={(e) => update({ note: e.target.value })} /></div>
    </>);
  }

  const selectedProductIds = block.type === "advisory"
    ? (p.services as Array<{ productId?: string | null }>).map((s) => s.productId).filter((id): id is string => Boolean(id))
    : block.type === "shop"
      ? (p.guides as Array<{ productId?: string | null }>).map((g) => g.productId).filter((id): id is string => Boolean(id))
      : [];

  const handleSelectorConfirm = (ids: string[]) => {
    if (block.type === "advisory") {
      const current = p.services as Array<{ slug: string; productId?: string | null; imageMediaId: string | null; focalPoint: { x: number; y: number } }>;
      const specials = current.filter((s) => s.slug === "visas" && !s.productId);
      const byProduct = new Map(current.filter((s) => s.productId).map((s) => [s.productId!, s]));
      const next = [...specials, ...ids.map((id) => byProduct.get(id) ?? { slug: catalogProducts.find((cp) => cp.id === id)?.slug ?? id, productId: id, imageMediaId: null, focalPoint: { x: 0.5, y: 0.5 } })];
      update({ services: next });
    } else if (block.type === "shop") {
      const current = p.guides as Array<{ guideId: string; productId?: string | null; imageMediaId: string | null; focalPoint: { x: number; y: number } }>;
      const byProduct = new Map(current.filter((g) => g.productId).map((g) => [g.productId!, g]));
      const next = ids.map((id) => {
        const product = catalogProducts.find((cp) => cp.id === id);
        return byProduct.get(id) ?? { guideId: typeof product?.attributes?.guideId === "string" ? product.attributes.guideId : product?.slug ?? id, productId: id, imageMediaId: null, focalPoint: { x: 0.5, y: 0.5 } };
      });
      update({ guides: next });
    }
  };

  return (<div className="space-y-4">{header}{fields}
    <ProductSelector open={selectorOpen} onClose={() => setSelectorOpen(false)} selectedIds={selectedProductIds} onConfirm={handleSelectorConfirm} allowedTypes={block.type === "advisory" ? ["SERVICE", "BOOKABLE_SERVICE"] : undefined} title={block.type === "advisory" ? "Seleccionar servicios" : "Seleccionar productos del Shop"} />
  </div>);
}
