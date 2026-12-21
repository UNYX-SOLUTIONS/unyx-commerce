import { useCallback, useEffect, useMemo, useState } from "react";
import { Globe, RefreshCw, Save, Send } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import ActionButton from "@/components/common/ActionButton";
import MediaImagePicker from "@/modules/cms/components/MediaImagePicker";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import { listGlobals, listMedia, publishGlobal, restoreGlobal, saveGlobal } from "@/modules/cms/services/cmsService";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import type { FooterGlobalDto, HeaderGlobalDto, MediaAssetDto, SeoDto } from "@unyx-commerce/shared-types";

const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900";
const label = "block text-xs font-semibold text-slate-700 dark:text-slate-300";

type GlobalRecord<T> = { key: string; draft: T; published: T | null; hasUnpublishedChanges: boolean; draftRevisionId: string | null; revisions: Array<{ id: string; version: number; isDraft?: boolean; isPublished?: boolean; createdAt: string; createdByName: string | null }> };

export default function GlobalesPage() {
  const { tenantId, siteId, site, ready } = useCmsSite();
  const scope = useMemo(() => ({ tenantId, siteId }), [tenantId, siteId]);
  const { showSuccess, showError } = useToast();
  const [loading, setLoading] = useState(true);
  const [media, setMedia] = useState<MediaAssetDto[]>([]);
  const [header, setHeader] = useState<GlobalRecord<HeaderGlobalDto> | null>(null);
  const [footer, setFooter] = useState<GlobalRecord<FooterGlobalDto> | null>(null);
  const [seo, setSeo] = useState<GlobalRecord<SeoDto> | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      const [globals, mediaList] = await Promise.all([listGlobals(scope), listMedia(scope, { kind: "IMAGE" })]);
      const list = globals as Array<GlobalRecord<unknown>>;
      setHeader(list.find((g) => g.key === "HEADER") as GlobalRecord<HeaderGlobalDto>);
      setFooter(list.find((g) => g.key === "FOOTER") as GlobalRecord<FooterGlobalDto>);
      setSeo(list.find((g) => g.key === "SEO") as GlobalRecord<SeoDto>);
      setMedia(mediaList);
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible cargar los componentes globales."));
    } finally { setLoading(false); }
  }, [ready, scope, showError]);
  useEffect(() => { void load(); }, [load]);

  const saveDraft = async <T,>(record: GlobalRecord<T>, setter: (v: GlobalRecord<T>) => void) => {
    try {
      setSavingKey(record.key);
      const updated = await saveGlobal(scope, record.key, record.draft, record.draftRevisionId ?? undefined) as GlobalRecord<T>;
      setter(updated);
      showSuccess(`${record.key}: borrador guardado.`);
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible guardar el borrador global.")); }
    finally { setSavingKey(null); }
  };
  const publish = async <T,>(record: GlobalRecord<T>, setter: (v: GlobalRecord<T>) => void) => {
    try {
      setSavingKey(record.key);
      const updated = await publishGlobal(scope, record.key, record.draft, record.draftRevisionId ?? undefined) as GlobalRecord<T>;
      setter(updated);
      showSuccess(`${record.key}: cambios publicados correctamente.`);
    } catch (error) { showError(getApiErrorMessage(error, "No fue posible publicar el contenido global.")); }
    finally { setSavingKey(null); }
  };

  if (!ready) return <div className="p-6"><InfoBadge variant="warning">Selecciona un sitio web.</InfoBadge></div>;
  if (loading || !header || !footer || !seo) return <div className="flex justify-center py-16"><LoadingSpinner size="md" /></div>;

  const restore = async <T,>(record: GlobalRecord<T>, setter: (v: GlobalRecord<T>) => void, revisionId: string) => {
    try { setSavingKey(record.key); const updated = await restoreGlobal(scope, record.key, revisionId) as GlobalRecord<T>; setter(updated); showSuccess(`${record.key}: versión restaurada como borrador.`); }
    catch (error) { showError(getApiErrorMessage(error, "No fue posible restaurar la versión global.")); }
    finally { setSavingKey(null); }
  };
  const revisionList = <T,>(record: GlobalRecord<T>, setter: (v: GlobalRecord<T>) => void) => (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
      <span>Revisiones: {record.revisions.length}</span>
      {record.revisions.slice(0, 3).map((r) => (
        <button key={r.id} type="button" onClick={() => void restore(record, setter, r.id)} disabled={savingKey !== null} className="rounded border px-1.5 py-0.5 hover:border-blue-400 hover:text-blue-600 disabled:opacity-40">
          Restaurar v{r.version}{r.isPublished ? " (publicada)" : r.isDraft ? " (borrador)" : ""}
        </button>
      ))}
    </div>
  );
  const actions = (key: string, dirty: boolean, onSave: () => void, onPublish: () => void) => (
    <div className="flex items-center gap-2">
      <ActionButton size="sm" variant="secondary" onClick={onSave} disabled={savingKey !== null || !dirty}><Save className="h-3.5 w-3.5" />Guardar borrador</ActionButton>
      <ActionButton size="sm" variant="success" onClick={onPublish} disabled={savingKey !== null}><Send className="h-3.5 w-3.5" />{savingKey === key ? "Publicando…" : "Publicar"}</ActionButton>
    </div>
  );

  return (
    <div className="w-full space-y-6">
      <PageHeader title="Componentes globales" subtitle={`Header, footer y SEO de ${site?.name ?? "el sitio"}`} action={<ActionButton size="sm" variant="secondary" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" />Recargar</ActionButton>} />
      <InfoBadge variant="info">Los cambios globales requieren publicación explícita y conservan historial; publicar una página no publica automáticamente estos componentes.</InfoBadge>

      <Card hover={false} className="p-5">
        <div className="mb-4 flex items-center justify-between"><h2 className="font-display text-base font-bold">Header</h2>{actions("HEADER", header.hasUnpublishedChanges, () => void saveDraft(header, setHeader), () => void publish(header, setHeader))}</div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2"><label className={label}>Identidad / texto de marca</label><input className={input} value={header.draft.brandText} onChange={(e) => setHeader({ ...header, draft: { ...header.draft, brandText: e.target.value } })} /></div>
          <MediaImagePicker label="Logotipo" value={header.draft.logoMediaId} media={media} onChange={(id) => setHeader({ ...header, draft: { ...header.draft, logoMediaId: id } })} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={header.draft.showAccount} onChange={(e) => setHeader({ ...header, draft: { ...header.draft, showAccount: e.target.checked } })} /> Mostrar acceso a cuenta</label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={header.draft.showCart} onChange={(e) => setHeader({ ...header, draft: { ...header.draft, showCart: e.target.checked } })} /> Mostrar carrito</label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={header.draft.showMenuButton} onChange={(e) => setHeader({ ...header, draft: { ...header.draft, showMenuButton: e.target.checked } })} /> Mostrar botón de menú móvil</label>
        </div>
        <p className="mt-3 text-[11px] text-slate-500">Menú asociado: Menú HEADER del módulo Menús</p>{revisionList(header, setHeader)}
      </Card>

      <Card hover={false} className="p-5">
        <div className="mb-4 flex items-center justify-between"><h2 className="font-display text-base font-bold">Footer</h2>{actions("FOOTER", footer.hasUnpublishedChanges, () => void saveDraft(footer, setFooter), () => void publish(footer, setFooter))}</div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 md:col-span-2"><label className={label}>Frase de marca</label><input className={input} value={footer.draft.brandTagline} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, brandTagline: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>Correo de contacto</label><input className={input} value={footer.draft.contactEmail} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, contactEmail: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>Instagram (HTTPS)</label><input className={input} value={footer.draft.instagramUrl} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, instagramUrl: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>TikTok (HTTPS)</label><input className={input} value={footer.draft.tiktokUrl} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, tiktokUrl: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>Título columna navegación</label><input className={input} value={footer.draft.exploreTitle} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, exploreTitle: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>Título columna conectar</label><input className={input} value={footer.draft.connectTitle} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, connectTitle: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>Firma</label><input className={input} value={footer.draft.signatureText} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, signatureText: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>Derechos reservados</label><input className={input} value={footer.draft.copyrightText} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, copyrightText: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>Atribución desarrollador</label><input className={input} value={footer.draft.developerName} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, developerName: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>URL desarrollador (HTTPS)</label><input className={input} value={footer.draft.developerUrl} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, developerUrl: e.target.value } })} /></div>
          {footer.draft.legalLinks.map((link, index) => (
            <div key={index} className="grid grid-cols-2 gap-2">
              <input className={input} aria-label={`Enlace legal ${index + 1} etiqueta`} value={link.label} onChange={(e) => { const next = [...footer.draft.legalLinks]; next[index] = { ...link, label: e.target.value }; setFooter({ ...footer, draft: { ...footer.draft, legalLinks: next } }); }} />
              <input className={input} aria-label={`Enlace legal ${index + 1} destino`} value={link.href} onChange={(e) => { const next = [...footer.draft.legalLinks]; next[index] = { ...link, href: e.target.value }; setFooter({ ...footer, draft: { ...footer.draft, legalLinks: next } }); }} />
            </div>
          ))}
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={footer.draft.showDeveloperCredit} onChange={(e) => setFooter({ ...footer, draft: { ...footer.draft, showDeveloperCredit: e.target.checked } })} /> Mostrar atribución al desarrollador</label>
        </div>
        <p className="mt-3 text-[11px] text-slate-500">Columna Explorar: Menú FOOTER del módulo Menús</p>{revisionList(footer, setFooter)}
      </Card>

      <Card hover={false} className="p-5">
        <div className="mb-4 flex items-center justify-between"><h2 className="font-display text-base font-bold">SEO global</h2>{actions("SEO", seo.hasUnpublishedChanges, () => void saveDraft(seo, setSeo), () => void publish(seo, setSeo))}</div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2"><label className={label}>Título SEO</label><input className={input} value={seo.draft.title} onChange={(e) => setSeo({ ...seo, draft: { ...seo.draft, title: e.target.value } })} /></div>
          <div className="space-y-2"><label className={label}>URL canónica</label><input className={input} value={seo.draft.canonicalUrl} onChange={(e) => setSeo({ ...seo, draft: { ...seo.draft, canonicalUrl: e.target.value } })} /></div>
          <div className="space-y-2 md:col-span-2"><label className={label}>Meta descripción</label><textarea className={input} rows={2} value={seo.draft.description} onChange={(e) => setSeo({ ...seo, draft: { ...seo.draft, description: e.target.value } })} /></div>
          <MediaImagePicker label="Imagen para compartir (Open Graph)" value={seo.draft.ogImageMediaId} media={media} onChange={(id) => setSeo({ ...seo, draft: { ...seo.draft, ogImageMediaId: id } })} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={seo.draft.indexable} onChange={(e) => setSeo({ ...seo, draft: { ...seo.draft, indexable: e.target.checked } })} /> Permitir indexación</label>
        </div>
        {revisionList(seo, setSeo)}
      </Card>
      <p className="flex items-center gap-2 text-xs text-slate-500"><Globe className="h-3.5 w-3.5" /> El editor y las rutas de vista previa permanecen fuera de indexación.</p>
    </div>
  );
}
