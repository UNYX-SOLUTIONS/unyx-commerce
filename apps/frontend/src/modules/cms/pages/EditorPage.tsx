import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  History,
  Plus,
  Save,
  Send,
} from "lucide-react";
import type {
  CmsBlock,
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
import HeroInspector from "@/modules/cms/components/HeroInspector";
import GenericBlockInspector from "@/modules/cms/components/GenericBlockInspector";
import PreviewWorkspace, {
  type PreviewZoomMode,
} from "@/modules/cms/preview/PreviewWorkspace";
import { type PreviewDeviceId } from "@/modules/cms/preview/devices";
import { resolvePreviewRenderer } from "@/modules/cms/preview/renderers";
import {
  getPageDetail,
  getTheme,
  listMedia,
  publishPage,
  restoreRevision,
  savePageDraft,
  uploadMedia,
} from "@/modules/cms/services/cmsService";
import { createLocalHeroBlock } from "@/modules/cms/utils/hero";
import {
  formatEditorValidationErrors,
  validateEditorPage,
} from "@/modules/cms/utils/pageValidation";
import {
  PAGE_STATUS_LABELS,
  formatDateTimeWithTime,
} from "@/modules/comun/utils/labels";
import { getApiErrorMessage } from "@/utils/apiError";

const PREVIEW_GRID_CLASSES = {
  bothOpen: "xl:grid-cols-[250px_minmax(0,1fr)_340px]",
  leftCollapsed: "xl:grid-cols-[44px_minmax(0,1fr)_340px]",
  rightCollapsed: "xl:grid-cols-[250px_minmax(0,1fr)_44px]",
  bothCollapsed: "xl:grid-cols-[44px_minmax(0,1fr)_44px]",
} as const;

const panelToggleButtonClass =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200";

export default function EditorPage() {
  const { pageId } = useParams<{ pageId: string }>();
  const [searchParams] = useSearchParams();
  const previewMode = searchParams.get("preview") === "1";
  const { tenantId, siteId, site, tenant, ready } = useCmsSite();
  const { showSuccess, showError } = useToast();

  const scope = useMemo(() => ({ tenantId, siteId }), [tenantId, siteId]);

  const [detail, setDetail] = useState<PageDetailDto | null>(null);
  const [theme, setTheme] = useState<ThemeDto | null>(null);
  const [media, setMedia] = useState<MediaAssetDto[]>([]);
  const [assets, setAssets] = useState<Record<string, MediaAssetDto>>({});
  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<CmsBlock[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [device, setDevice] = useState<PreviewDeviceId>("desktop");
  const [zoomMode, setZoomMode] = useState<PreviewZoomMode>("fit");
  const [manualScale, setManualScale] = useState(0.5);
  const [expandedPreviewOpen, setExpandedPreviewOpen] = useState(false);
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window !== "undefined" ? window.innerHeight : 900
  );
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [validationMessage, setValidationMessage] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const saveInFlightRef = useRef(false);
  const publishInFlightRef = useRef(false);

  const previewAssets = useMemo(() => {
    const next = { ...assets };
    for (const asset of media) next[asset.id] = asset;
    return next;
  }, [assets, media]);

  const previewRenderer = useMemo(
    () => resolvePreviewRenderer(site, tenant?.slug),
    [site, tenant?.slug]
  );

  const sortedBlocks = useMemo(
    () => [...blocks].sort((a, b) => a.position - b.position),
    [blocks]
  );
  const visibleBlocks = useMemo(
    () => sortedBlocks.filter((block) => block.visible),
    [sortedBlocks]
  );
  const hiddenBlocks = useMemo(
    () => sortedBlocks.filter((block) => !block.visible),
    [sortedBlocks]
  );

  useEffect(() => {
    const onResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const applyDetail = useCallback((next: PageDetailDto) => {
    const nextBlocks = structuredClone(next.draftRevision.blocks) as CmsBlock[];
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
    setValidationMessage("");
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
  const isBusy = saving || publishing || uploading || restoringId !== null;
  const canPublish = isArchived || isBusy ? false : detail.hasUnpublishedChanges || dirty;
  const canSaveDraft = !isArchived && !isBusy && dirty;

  const markDirty = () => {
    setDirty(true);
    setValidationMessage("");
  };

  const validateCurrentEditor = () => {
    const errors = validateEditorPage(title, blocks);
    if (errors.length > 0) {
      const message = formatEditorValidationErrors(errors);
      setValidationMessage(message);
      return { valid: false as const, message };
    }
    setValidationMessage("");
    return { valid: true as const, title: title.trim(), blocks };
  };

  const updateBlock = (nextBlock: CmsBlock) => {
    if (isBusy || isArchived) return;
    setBlocks((current) =>
      current.map((block) => (block.id === nextBlock.id ? nextBlock : block))
    );
    markDirty();
  };

  const moveBlock = (blockId: string, direction: -1 | 1) => {
    if (isBusy || isArchived) return;
    setBlocks((current) => {
      const index = current.findIndex((block) => block.id === blockId);
      const targetIndex = index + direction;
      if (index < 0 || targetIndex < 0 || targetIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next.map((block, position) => ({ ...block, position }));
    });
    markDirty();
  };

  const blockLabel = (block: CmsBlock) => {
    if ("headline" in block.props) return block.props.headline || "Hero";
    if ("title" in block.props) return block.props.title || block.type;
    return block.type;
  };
  const canAddHero = !["politica-de-privacidad", "terminos-y-condiciones", "sobre-mi", "shop", "asesorias"].includes(detail.page.slug);

  const handleAddHero = () => {
    if (isBusy || isArchived || !canAddHero) return;
    const block = createLocalHeroBlock(blocks.length);
    setBlocks((current) => [...current, block]);
    setSelectedBlockId(block.id);
    markDirty();
  };

  const handleUploadImage = async (file: File): Promise<string | null> => {
    if (isArchived || saving || publishing || restoringId !== null) return null;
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
    if (isArchived || saveInFlightRef.current || publishing || uploading || restoringId !== null) {
      return;
    }
    const validation = validateCurrentEditor();
    if (!validation.valid) {
      showError(validation.message);
      return;
    }

    saveInFlightRef.current = true;
    try {
      setSaving(true);
      const saved = await savePageDraft(scope, pageId, {
        title: validation.title,
        blocks: validation.blocks,
        expectedDraftRevisionId: detail.draftRevision.id,
      });
      applyDetail(saved);
      showSuccess(`Borrador guardado (versión ${saved.draftRevision.version}).`);
    } catch (saveError) {
      showError(getApiErrorMessage(saveError, "No fue posible guardar el borrador."));
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const handleRequestPublish = () => {
    if (isArchived || publishing || saving || uploading || restoringId !== null) return;
    if (!dirty && !detail.hasUnpublishedChanges) return;
    setPublishError("");
    setPublishConfirmOpen(true);
  };

  const closePublishModal = () => {
    if (publishing) return;
    setPublishConfirmOpen(false);
    setPublishError("");
  };

  const handleConfirmPublish = async () => {
    if (isArchived || publishInFlightRef.current || saving || uploading || restoringId !== null) {
      return;
    }
    const validation = validateCurrentEditor();
    if (!validation.valid) {
      setPublishError(validation.message);
      showError(validation.message);
      return;
    }

    publishInFlightRef.current = true;
    try {
      setPublishing(true);
      setPublishError("");
      const published = await publishPage(scope, pageId, {
        expectedDraftRevisionId: detail.draftRevision.id,
        ...(dirty ? { title: validation.title, blocks: validation.blocks } : {}),
      });
      applyDetail(published);
      setPublishConfirmOpen(false);
      setPublishError("");
      showSuccess("Los cambios se han publicado correctamente");
    } catch (publishFailure) {
      const message = getApiErrorMessage(
        publishFailure,
        "No fue posible publicar la página."
      );
      setPublishError(message);
      showError(message);
    } finally {
      publishInFlightRef.current = false;
      setPublishing(false);
    }
  };

  const handleRestore = async (revision: PageRevisionSummaryDto) => {
    if (isBusy) return;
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

  const pageKind: "landing" | "internal" | "legal" = detail.page.slug === "inicio"
    ? "landing"
    : detail.page.slug === "politica-de-privacidad" || detail.page.slug === "terminos-y-condiciones"
      ? "legal"
      : "internal";
  const previewPage = { slug: detail.page.slug, title, kind: pageKind };
  const pageKindLabel = pageKind === "landing" ? "Landing · Inicio" : pageKind === "legal" ? "Página interna · Legal" : "Página interna";

  const gridLayoutClass = leftPanelCollapsed
    ? rightPanelCollapsed
      ? PREVIEW_GRID_CLASSES.bothCollapsed
      : PREVIEW_GRID_CLASSES.leftCollapsed
    : rightPanelCollapsed
      ? PREVIEW_GRID_CLASSES.rightCollapsed
      : PREVIEW_GRID_CLASSES.bothOpen;

  return (
    <div className="w-full space-y-5">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {detail.page.title}
            <StatusBadge status={PAGE_STATUS_LABELS[detail.page.status]} />
            <StatusBadge status={pageKindLabel} />
            {!isArchived && publishing && <StatusBadge status="Publicando cambios…" />}
            {!isArchived && !publishing && saving && (
              <StatusBadge status="Guardando borrador…" />
            )}
            {!isArchived && !publishing && !saving && dirty && (
              <StatusBadge status="Cambios sin guardar" />
            )}
            {!isArchived && !publishing && !saving && !dirty && detail.hasUnpublishedChanges && (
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
            <ActionButton
              size="sm"
              variant="secondary"
              onClick={() => setHistoryOpen(true)}
              disabled={isBusy}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              Historial
            </ActionButton>
            <ActionButton
              size="sm"
              variant="secondary"
              onClick={() => void handleSaveDraft()}
              disabled={!canSaveDraft}
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? "Guardando borrador…" : "Guardar borrador"}
            </ActionButton>
            <ActionButton
              size="sm"
              variant="success"
              onClick={handleRequestPublish}
              disabled={!canPublish}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {publishing ? "Publicando cambios…" : "Publicar"}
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

      {validationMessage && (
        <InfoBadge variant="error">{validationMessage}</InfoBadge>
      )}

      {previewMode && !isArchived && (
        <InfoBadge variant="info">
          Vista previa del borrador actual. El sitio público continúa mostrando la
          última revisión publicada hasta que uses "Publicar".
        </InfoBadge>
      )}

      <fieldset
        disabled={isBusy}
        aria-busy={isBusy}
        className="m-0 min-w-0 space-y-5 border-0 p-0"
      >
      <Card hover={false} className="p-4 sm:p-5">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
          <InputField
            label="Título de la página"
            value={title}
            onChange={(event) => {
              if (isBusy || isArchived) return;
              setTitle(event.target.value);
              markDirty();
            }}
            disabled={isArchived || isBusy}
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

      <div className={`grid grid-cols-1 gap-5 ${gridLayoutClass}`}>
        {/* Panel izquierdo: secciones */}
        {leftPanelCollapsed ? (
          <Card hover={false} className="flex items-start justify-center p-2">
            <button
              type="button"
              onClick={() => setLeftPanelCollapsed(false)}
              aria-label="Mostrar panel de secciones"
              title="Mostrar panel de secciones"
              className={panelToggleButtonClass}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </Card>
        ) : (
        <Card hover={false} className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Secciones
            </h2>
            <div className="flex items-center gap-1">
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {blocks.length}
              </span>
              <button
                type="button"
                onClick={() => setLeftPanelCollapsed(true)}
                aria-label="Contraer panel de secciones"
                title="Contraer panel de secciones"
                className={panelToggleButtonClass}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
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
                        {index + 1}. {block.type} · v{block.schemaVersion}
                      </span>
                      <span className="mt-0.5 block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {blockLabel(block)}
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

          {canAddHero && (
            <button
              type="button"
              aria-label="Agregar sección Hero"
              onClick={handleAddHero}
              disabled={isArchived || isBusy || blocks.length >= 40}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-400"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Agregar sección Hero
            </button>
          )}

          <p className="mt-3 text-[10px] leading-relaxed text-slate-400 dark:text-slate-500">
            Componentes registrados: Hero, Barra de palabras, Sobre mí, Asesorías, Shop, Contacto y documentos legales. No se permite pegar HTML, CSS ni JavaScript arbitrario.
          </p>
        </Card>
        )}

        {/* Panel central: vista previa */}
        <Card hover={false} className="min-w-0 p-4 sm:p-5">
          <div className="mb-4">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Vista previa · {pageKindLabel}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Borrador de <span className="font-mono">{detail.page.path}</span> · {visibleBlocks.length} sección(es) visible(s)
              {selectedBlock ? ` · Seleccionada: ${blockLabel(selectedBlock)}` : ""}
            </p>
          </div>

          {visibleBlocks.length === 0 && hiddenBlocks.length === 0 ? (
            <div className="rounded-xl bg-slate-100 p-3 sm:p-5 dark:bg-slate-950">
              <EmptyState
                title="Sin secciones"
                description="Agrega una sección Hero desde el panel izquierdo para comenzar."
              />
            </div>
          ) : !previewRenderer ? (
            <div className="rounded-xl bg-slate-100 p-3 sm:p-5 dark:bg-slate-950">
              <EmptyState
                title="Renderer de vista previa no configurado"
                description="Este sitio aún no tiene un renderer de vista previa registrado en UNYX Commerce."
              />
            </div>
          ) : (
            <PreviewWorkspace
              renderer={previewRenderer}
              page={previewPage}
              blocks={visibleBlocks}
              assets={previewAssets}
              device={device}
              onDeviceChange={setDevice}
              zoomMode={zoomMode}
              onZoomModeChange={setZoomMode}
              manualScale={manualScale}
              onManualScaleChange={setManualScale}
              maxHeight={620}
              expanded={false}
              onToggleExpanded={() => setExpandedPreviewOpen(true)}
              onSelectBlock={(blockId) => {
                if (blocks.some((block) => block.id === blockId)) {
                  setSelectedBlockId(blockId);
                }
              }}
            />
          )}

          {hiddenBlocks.length > 0 && (
            <div className="mt-3 space-y-2">
              {hiddenBlocks.map((block) => (
                <button
                  key={block.id}
                  type="button"
                  onClick={() => setSelectedBlockId(block.id)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white/70 px-4 py-3 text-xs font-semibold text-slate-500 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400"
                >
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Sección oculta: {blockLabel(block)}
                </button>
              ))}
            </div>
          )}

          <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
            La vista previa utiliza el renderer real del sitio con dimensiones
            virtuales y refleja el borrador actual. El frontend público consume
            únicamente la revisión publicada.
          </p>
        </Card>

        {/* Panel derecho: propiedades */}
        {rightPanelCollapsed ? (
          <Card hover={false} className="flex items-start justify-center p-2">
            <button
              type="button"
              onClick={() => setRightPanelCollapsed(false)}
              aria-label="Mostrar panel de propiedades"
              title="Mostrar panel de propiedades"
              className={panelToggleButtonClass}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </Card>
        ) : (
        <Card hover={false} className="p-4 sm:p-5">
          {selectedBlock ? (
            selectedBlock.type === "hero" ? (
              <HeroInspector
                block={selectedBlock}
                media={media}
                onChange={updateBlock}
                onUploadImage={handleUploadImage}
                uploading={uploading}
                onCollapse={() => setRightPanelCollapsed(true)}
              />
            ) : (
              <GenericBlockInspector
                block={selectedBlock}
                media={media}
                onChange={updateBlock}
                onUploadImage={handleUploadImage}
                uploading={uploading}
                onCollapse={() => setRightPanelCollapsed(true)}
              />
            )
          ) : (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setRightPanelCollapsed(true)}
                  aria-label="Contraer panel de propiedades"
                  title="Contraer panel de propiedades"
                  className={panelToggleButtonClass}
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <EmptyState
                title="Sin sección seleccionada"
                description="Selecciona una sección en el panel izquierdo o en la vista previa."
              />
            </div>
          )}
        </Card>
        )}
      </div>
      </fieldset>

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
        onClose={closePublishModal}
        title="Publicar cambios"
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            ¿Estás seguro de que deseas publicar los cambios?
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Los cambios realizados se guardarán automáticamente y estarán disponibles
            en tu sitio web.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Podrás recuperar una versión anterior desde el historial.
          </p>

          {publishError && (
            <InfoBadge variant="error">{publishError}</InfoBadge>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <ActionButton
              variant="secondary"
              onClick={closePublishModal}
              disabled={publishing}
            >
              Cancelar
            </ActionButton>
            <ActionButton
              variant="success"
              onClick={() => void handleConfirmPublish()}
              disabled={publishing}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {publishing ? "Publicando cambios…" : "Publicar ahora"}
            </ActionButton>
          </div>
        </div>
      </Modal>

      <Modal
        open={expandedPreviewOpen}
        onClose={() => setExpandedPreviewOpen(false)}
        title="Vista previa ampliada"
        size="screen"
      >
        {previewRenderer ? (
          <PreviewWorkspace
            renderer={previewRenderer}
            page={previewPage}
            blocks={visibleBlocks}
            assets={previewAssets}
            device={device}
            onDeviceChange={setDevice}
            zoomMode={zoomMode}
            onZoomModeChange={setZoomMode}
            manualScale={manualScale}
            onManualScaleChange={setManualScale}
            maxHeight={Math.max(320, viewportHeight - 250)}
            expanded
            onToggleExpanded={() => setExpandedPreviewOpen(false)}
            onSelectBlock={(blockId) => {
              if (blocks.some((block) => block.id === blockId)) {
                setSelectedBlockId(blockId);
              }
            }}
          />
        ) : (
          <EmptyState
            title="Renderer de vista previa no configurado"
            description="Este sitio aún no tiene un renderer de vista previa registrado en UNYX Commerce."
          />
        )}
      </Modal>
    </div>
  );
}
