import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  History,
  Monitor,
  Plus,
  Save,
  Send,
  Smartphone,
  Tablet,
} from "lucide-react";
import type {
  HeroBlock,
  MediaAssetDto,
  PageDetailDto,
  PageRevisionSummaryDto,
  ThemeDto,
} from "@unyx-commerce/shared-types";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import StatusBadge from "@/components/common/StatusBadge";
import ActionButton from "@/components/common/ActionButton";
import InputField from "@/components/common/InputField";
import Modal from "@/components/common/Modal";
import EmptyState from "@/components/common/EmptyState";
import { useToast } from "@/hooks/useToast";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import CmsNoSite from "@/modules/cms/components/CmsNoSite";
import HeroPreview, { type PreviewDevice } from "@/modules/cms/components/HeroPreview";
import HeroInspector from "@/modules/cms/components/HeroInspector";
import {
  getPageDetail,
  getTheme,
  listMedia,
  publishPage,
  restoreRevision,
  savePageDraft,
  uploadMedia,
} from "@/modules/cms/services/cmsService";
import { cloneBlocks, createLocalHeroBlock } from "@/modules/cms/utils/hero";
import {
  PAGE_STATUS_LABELS,
  formatDateTimeWithTime,
} from "@/modules/comun/utils/labels";
import { getApiErrorMessage } from "@/utils/apiError";

const DEVICE_WRAPPER: Record<PreviewDevice, string> = {
  desktop: "max-w-full",
  tablet: "max-w-[768px]",
  mobile: "max-w-[390px]",
};

export default function EditorPage() {
  const { pageId } = useParams<{ pageId: string }>();
  const [searchParams] = useSearchParams();
  const previewMode = searchParams.get("preview") === "1";
  const { tenantId, siteId, site, ready } = useCmsSite();
  const { showSuccess, showError, showWarning } = useToast();

  const scope = useMemo(() => ({ tenantId, siteId }), [tenantId, siteId]);

  const [detail, setDetail] = useState<PageDetailDto | null>(null);
  const [theme, setTheme] = useState<ThemeDto | null>(null);
  const [media, setMedia] = useState<MediaAssetDto[]>([]);
  const [assets, setAssets] = useState<Record<string, MediaAssetDto>>({});
  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<HeroBlock[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [device, setDevice] = useState<PreviewDevice>("desktop");
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const applyDetail = useCallback((next: PageDetailDto) => {
    const nextBlocks = cloneBlocks(next.draftRevision.blocks);
    setDetail(next);
    setBlocks(nextBlocks);
    setTitle(next.draftRevision.title || next.page.title);
    setAssets(next.assets);
    setSelectedBlockId((current) =>
      current && nextBlocks.some((block) => block.id === current)
        ? current
        : nextBlocks[0]?.id ?? null
    );
    setDirty(false);
  }, []);

  const load = useCallback(async () => {
    if (!ready || !pageId) return;
    try {
      setLoading(true);
      setError("");
      const [pageDetail, mediaList, themeData] = await Promise.all([
        getPageDetail(scope, pageId),
        listMedia(scope),
        getTheme(scope),
      ]);
      applyDetail(pageDetail);
      setMedia(mediaList);
      setTheme(themeData);
    } catch (loadError) {
      setError(getApiErrorMessage(loadError, "No fue posible cargar la página."));
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [applyDetail, pageId, ready, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!ready) {
    return <CmsNoSite title="Editor visual" />;
  }

  if (loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <LoadingSpinner size="md" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Cargando editor...</p>
      </div>
    );
  }

  if (error || !detail || !pageId || !theme) {
    return (
      <div className="w-full space-y-4">
        <PageHeader title="Editor visual" subtitle="Contenido del sitio" />
        <InfoBadge variant="error">
          {error || "No fue posible cargar la página solicitada."}
        </InfoBadge>
        <Link
          to="/sitio-web/paginas"
          className="inline-flex rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Volver a páginas
        </Link>
      </div>
    );
  }

  const selectedBlock = blocks.find((block) => block.id === selectedBlockId) ?? null;
  const isArchived = detail.page.status === "ARCHIVED";
  const canPublish = isArchived || publishing ? false : detail.hasUnpublishedChanges || dirty;

  const updateBlock = (nextBlock: HeroBlock) => {
    setBlocks((current) =>
      current.map((block) => (block.id === nextBlock.id ? nextBlock : block))
    );
    setDirty(true);
  };

  const moveBlock = (blockId: string, direction: -1 | 1) => {
    setBlocks((current) => {
      const index = current.findIndex((block) => block.id === blockId);
      const targetIndex = index + direction;
      if (index < 0 || targetIndex < 0 || targetIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next.map((block, position) => ({ ...block, position }));
    });
    setDirty(true);
  };

  const handleAddHero = () => {
    const block = createLocalHeroBlock(blocks.length);
    setBlocks((current) => [...current, block]);
    setSelectedBlockId(block.id);
    setDirty(true);
  };

  const handleUploadImage = async (file: File): Promise<string | null> => {
    try {
      setUploading(true);
      const asset = await uploadMedia(scope, file, "");
      setMedia((current) => [asset, ...current]);
      setAssets((current) => ({ ...current, [asset.id]: asset }));
      showSuccess("Imagen subida a la biblioteca y seleccionada.");
      return asset.id;
    } catch (uploadError) {
      showError(getApiErrorMessage(uploadError, "No fue posible subir la imagen."));
      return null;
    } finally {
      setUploading(false);
    }
  };

  const handleSaveDraft = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      showError("El título de la página es obligatorio.");
      return;
    }
    try {
      setSaving(true);
      const saved = await savePageDraft(scope, pageId, {
        title: cleanTitle,
        blocks,
      });
      applyDetail(saved);
      showSuccess(`Borrador guardado (versión ${saved.draftRevision.version}).`);
    } catch (saveError) {
      showError(getApiErrorMessage(saveError, "No fue posible guardar el borrador."));
    } finally {
      setSaving(false);
    }
  };

  const handleRequestPublish = () => {
    if (isArchived) return;
    if (dirty) {
      showWarning("Guarda el borrador antes de publicar los cambios.");
      return;
    }
    if (!detail.hasUnpublishedChanges) {
      showWarning("La página publicada ya está actualizada.");
      return;
    }
    setPublishConfirmOpen(true);
  };

  const handleConfirmPublish = async () => {
    try {
      setPublishing(true);
      const published = await publishPage(scope, pageId);
      applyDetail(published);
      setPublishConfirmOpen(false);
      showSuccess(
        `Página publicada con la versión ${published.publishedRevision?.version ?? ""}.`
      );
    } catch (publishError) {
      showError(getApiErrorMessage(publishError, "No fue posible publicar la página."));
    } finally {
      setPublishing(false);
    }
  };

  const handleRestore = async (revision: PageRevisionSummaryDto) => {
    try {
      setRestoringId(revision.id);
      const restored = await restoreRevision(scope, pageId, revision.id);
      applyDetail(restored);
      setHistoryOpen(false);
      showSuccess(
        `Versión ${revision.version} restaurada como borrador (versión ${restored.draftRevision.version}).`
      );
    } catch (restoreError) {
      showError(getApiErrorMessage(restoreError, "No fue posible restaurar la versión."));
    } finally {
      setRestoringId(null);
    }
  };

  const sortedBlocks = [...blocks].sort((a, b) => a.position - b.position);
  const visibleBlocks = sortedBlocks.filter((block) => block.visible);
  const hiddenBlocks = sortedBlocks.filter((block) => !block.visible);
  const previewAssets = { ...assets };
  for (const asset of media) previewAssets[asset.id] = asset;

  return (
    <div className="w-full space-y-5">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {detail.page.title}
            <StatusBadge status={PAGE_STATUS_LABELS[detail.page.status]} />
            {detail.hasUnpublishedChanges && detail.page.status !== "ARCHIVED" && (
              <StatusBadge status="Cambios sin publicar" />
            )}
            {previewMode && <StatusBadge status="Borrador" />}
          </span>
        }
        subtitle={
          <span>
            {site?.name} · Ruta <span className="font-mono">{detail.page.path}</span> ·
            Última modificación {formatDateTimeWithTime(detail.page.updatedAt)}
          </span>
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/sitio-web/paginas"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Páginas
            </Link>
            <ActionButton size="sm" variant="secondary" onClick={() => setHistoryOpen(true)}>
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              Historial
            </ActionButton>
            <ActionButton
              size="sm"
              variant="secondary"
              onClick={() => void handleSaveDraft()}
              disabled={saving || isArchived}
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? "Guardando..." : "Guardar borrador"}
            </ActionButton>
            <ActionButton
              size="sm"
              variant="success"
              onClick={handleRequestPublish}
              disabled={!canPublish}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {publishing ? "Publicando..." : "Publicar"}
            </ActionButton>
          </div>
        }
      />

      {isArchived && (
        <InfoBadge variant="warning">
          Esta página está archivada: su contenido no se expone públicamente y no
          admite edición ni publicación.
        </InfoBadge>
      )}

      {previewMode && !isArchived && (
        <InfoBadge variant="info">
          Vista previa del borrador actual. El sitio público continúa mostrando la
          última revisión publicada hasta que uses "Publicar".
        </InfoBadge>
      )}

      <Card hover={false} className="p-4 sm:p-5">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
          <InputField
            label="Título de la página"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setDirty(true);
            }}
            disabled={isArchived}
          />
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Borrador actual
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Versión {detail.draftRevision.version}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {detail.publishedRevision
                ? `Publicada: v${detail.publishedRevision.version}`
                : "Sin publicar"}
            </p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[250px_minmax(0,1fr)_340px]">
        {/* Panel izquierdo: secciones */}
        <Card hover={false} className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Secciones
            </h2>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              {blocks.length}
            </span>
          </div>

          <div className="space-y-2">
            {sortedBlocks.map((block, index) => {
              const selected = block.id === selectedBlockId;
              return (
                <div
                  key={block.id}
                  className={`rounded-lg border p-2 transition-colors ${
                    selected
                      ? "border-blue-300 bg-blue-50 dark:border-blue-500/40 dark:bg-blue-500/10"
                      : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedBlockId(block.id)}
                    className="flex w-full items-start gap-2 text-left"
                  >
                    <GripVertical
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {index + 1}. Hero · v{block.schemaVersion}
                      </span>
                      <span className="mt-0.5 block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {block.props.headline || "Sin título"}
                      </span>
                      {!block.visible && (
                        <span className="mt-0.5 block text-[10px] font-medium text-amber-600 dark:text-amber-400">
                          Oculta
                        </span>
                      )}
                    </span>
                  </button>

                  <div className="mt-2 flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => moveBlock(block.id, -1)}
                      disabled={index === 0 || isArchived}
                      aria-label="Subir sección"
                      title="Subir sección"
                      className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveBlock(block.id, 1)}
                      disabled={index === sortedBlocks.length - 1 || isArchived}
                      aria-label="Bajar sección"
                      title="Bajar sección"
                      className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateBlock({ ...block, visible: !block.visible })}
                      disabled={isArchived}
                      aria-label={block.visible ? "Ocultar sección" : "Mostrar sección"}
                      title={block.visible ? "Ocultar sección" : "Mostrar sección"}
                      className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      {block.visible ? (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleAddHero}
            disabled={isArchived || blocks.length >= 40}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-400"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Agregar sección Hero
          </button>

          <p className="mt-3 text-[10px] leading-relaxed text-slate-400 dark:text-slate-500">
            Componentes registrados: Hero v1. No se permite pegar HTML, CSS ni
            JavaScript arbitrario.
          </p>
        </Card>

        {/* Panel central: vista previa */}
        <Card hover={false} className="min-w-0 p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Vista previa
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Borrador · {visibleBlocks.length} sección(es) visible(s)
              </p>
            </div>

            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
              {(
                [
                  { id: "desktop" as const, label: "Escritorio", icon: Monitor },
                  { id: "tablet" as const, label: "Tablet", icon: Tablet },
                  { id: "mobile" as const, label: "Móvil", icon: Smartphone },
                ]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={device === item.id}
                  aria-label={`Vista ${item.label}`}
                  title={item.label}
                  onClick={() => setDevice(item.id)}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    device === item.id
                      ? "bg-white text-blue-600 shadow-sm dark:bg-slate-800 dark:text-blue-400"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  <item.icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-slate-100 p-3 sm:p-5 dark:bg-slate-950">
            {visibleBlocks.length === 0 && hiddenBlocks.length === 0 ? (
              <EmptyState
                title="Sin secciones"
                description="Agrega una sección Hero desde el panel izquierdo para comenzar."
              />
            ) : (
              <div className="space-y-4">
                {visibleBlocks.map((block) => {
                  const selected = block.id === selectedBlockId;
                  return (
                    <div
                      key={block.id}
                      onClick={() => setSelectedBlockId(block.id)}
                      className={`mx-auto w-full cursor-pointer transition-all ${DEVICE_WRAPPER[device]} ${
                        selected ? "ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-950" : ""
                      }`}
                    >
                      <HeroPreview block={block} theme={theme} assets={previewAssets} device={device} />
                    </div>
                  );
                })}

                {hiddenBlocks.map((block) => (
                  <button
                    key={block.id}
                    type="button"
                    onClick={() => setSelectedBlockId(block.id)}
                    className={`mx-auto flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white/70 px-4 py-6 text-xs font-semibold text-slate-500 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 ${DEVICE_WRAPPER[device]}`}
                  >
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    Sección oculta: {block.props.headline || "Hero"}
                  </button>
                ))}
              </div>
            )}
          </div>

          <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
            La vista previa refleja el borrador con el tema del sitio. El frontend
            público consume únicamente la revisión publicada.
          </p>
        </Card>

        {/* Panel derecho: propiedades */}
        <Card hover={false} className="p-4 sm:p-5">
          {selectedBlock ? (
            <HeroInspector
              block={selectedBlock}
              media={media}
              onChange={updateBlock}
              onUploadImage={handleUploadImage}
              uploading={uploading}
            />
          ) : (
            <EmptyState
              title="Sin sección seleccionada"
              description="Selecciona una sección en el panel izquierdo o en la vista previa."
            />
          )}
        </Card>
      </div>

      {/* Historial de versiones */}
      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Historial de versiones"
        size="2xl"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Las revisiones son inmutables. Restaurar una versión crea una nueva
            revisión en borrador; deberás publicarla explícitamente.
          </p>

          <div className="space-y-2">
            {detail.revisions.map((revision) => (
              <div
                key={revision.id}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Versión {revision.version}
                    </span>
                    {revision.isDraft && <StatusBadge status="Borrador" />}
                    {revision.isPublished && <StatusBadge status="Publicado" />}
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-400">
                    {revision.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {formatDateTimeWithTime(revision.createdAt)}
                    {revision.createdByName ? ` · ${revision.createdByName}` : ""}
                  </p>
                </div>

                <ActionButton
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleRestore(revision)}
                  disabled={revision.isDraft || isArchived || restoringId !== null}
                >
                  {restoringId === revision.id
                    ? "Restaurando..."
                    : "Restaurar como borrador"}
                </ActionButton>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={publishConfirmOpen}
        onClose={() => setPublishConfirmOpen(false)}
        title="Publicar página"
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Se publicará la versión{" "}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {detail.draftRevision.version}
            </span>{" "}
            de <span className="font-semibold text-slate-900 dark:text-slate-100">{title}</span>.
            La API pública del sitio expondrá esta revisión de inmediato.
          </p>
          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setPublishConfirmOpen(false)}>
              Cancelar
            </ActionButton>
            <ActionButton
              variant="success"
              onClick={() => void handleConfirmPublish()}
              disabled={publishing}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {publishing ? "Publicando..." : "Publicar ahora"}
            </ActionButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
