import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileText,
  Image as ImageIcon,
  Link2,
  Pencil,
  RefreshCw,
  Replace,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import type { MediaAssetDto, MediaKind } from "@unyx-commerce/shared-types";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import StatusBadge from "@/components/common/StatusBadge";
import EmptyState from "@/components/common/EmptyState";
import ActionButton from "@/components/common/ActionButton";
import InputField from "@/components/common/InputField";
import Modal from "@/components/common/Modal";
import { useToast } from "@/hooks/useToast";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import CmsNoSite from "@/modules/cms/components/CmsNoSite";
import {
  deleteMedia,
  getMediaReferences,
  listMedia,
  replaceMedia,
  updateMediaAlt,
  uploadMedia,
} from "@/modules/cms/services/cmsService";
import {
  MEDIA_KIND_LABELS,
  formatBytes,
  formatDateTimeWithTime,
} from "@/modules/comun/utils/labels";
import { getApiErrorMessage } from "@/utils/apiError";

export default function MediaLibraryPage() {
  const { tenantId, siteId, site, ready } = useCmsSite();
  const { showSuccess, showError } = useToast();

  const scope = useMemo(() => ({ tenantId, siteId }), [tenantId, siteId]);

  const [assets, setAssets] = useState<MediaAssetDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<"ALL" | MediaKind>("ALL");
  const debouncedSearch = useDebouncedValue(search);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadAlt, setUploadAlt] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<MediaAssetDto | null>(null);
  const [replacing, setReplacing] = useState(false);

  const [altTarget, setAltTarget] = useState<MediaAssetDto | null>(null);
  const [altDraft, setAltDraft] = useState("");
  const [savingAlt, setSavingAlt] = useState(false);

  const [referencesTarget, setReferencesTarget] = useState<MediaAssetDto | null>(null);
  const [referencesLoading, setReferencesLoading] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<MediaAssetDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadMedia = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      setError("");
      const data = await listMedia(scope, {
        search: debouncedSearch.trim() || undefined,
        kind: kindFilter === "ALL" ? undefined : kindFilter,
      });
      setAssets(data);
    } catch (loadError) {
      setError(getApiErrorMessage(loadError, "No fue posible cargar la biblioteca."));
      setAssets([]);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, kindFilter, ready, scope]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  if (!ready) {
    return <CmsNoSite title="Multimedia" />;
  }

  const openUploadModal = () => {
    setUploadFile(null);
    setUploadAlt("");
    setUploadError("");
    setUploadOpen(true);
  };

  const handleUpload = async () => {
    if (!uploadFile) {
      setUploadError("Selecciona un archivo para subir.");
      return;
    }
    try {
      setUploading(true);
      setUploadError("");
      await uploadMedia(scope, uploadFile, uploadAlt.trim());
      showSuccess("Archivo subido a la biblioteca.");
      setUploadOpen(false);
      await loadMedia();
    } catch (uploadErrorValue) {
      setUploadError(getApiErrorMessage(uploadErrorValue, "No fue posible subir el archivo."));
    } finally {
      setUploading(false);
    }
  };

  const handleReplaceFile = async (file: File | undefined) => {
    const target = replaceTargetRef.current;
    if (!file || !target) return;
    try {
      setReplacing(true);
      await replaceMedia(scope, target.id, file);
      showSuccess("Archivo reemplazado manteniendo sus referencias.");
      await loadMedia();
    } catch (replaceError) {
      showError(getApiErrorMessage(replaceError, "No fue posible reemplazar el archivo."));
    } finally {
      setReplacing(false);
      replaceTargetRef.current = null;
      if (replaceInputRef.current) replaceInputRef.current.value = "";
    }
  };

  const handleSaveAlt = async () => {
    if (!altTarget) return;
    try {
      setSavingAlt(true);
      const updated = await updateMediaAlt(scope, altTarget.id, altDraft.trim());
      setAssets((current) =>
        current.map((asset) =>
          asset.id === updated.id
            ? { ...updated, references: asset.references ?? [] }
            : asset
        )
      );
      showSuccess("Texto alternativo actualizado.");
      setAltTarget(null);
    } catch (altError) {
      showError(getApiErrorMessage(altError, "No fue posible actualizar el texto alternativo."));
    } finally {
      setSavingAlt(false);
    }
  };

  const handleOpenReferences = async (asset: MediaAssetDto) => {
    setReferencesTarget(asset);
    setReferencesLoading(true);
    try {
      const references = await getMediaReferences(scope, asset.id);
      setReferencesTarget({ ...asset, references });
    } catch (refsError) {
      showError(getApiErrorMessage(refsError, "No fue posible consultar las referencias."));
    } finally {
      setReferencesLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await deleteMedia(scope, deleteTarget.id);
      showSuccess("Archivo eliminado de la biblioteca.");
      setDeleteTarget(null);
      await loadMedia();
    } catch (deleteError) {
      showError(getApiErrorMessage(deleteError, "No fue posible eliminar el archivo."));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Multimedia"
        subtitle={`Biblioteca de imágenes y archivos del sitio ${site?.name ?? ""}`}
        action={
          <div className="flex items-center gap-2">
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() => void loadMedia()}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Actualizar
            </ActionButton>
            <ActionButton size="sm" onClick={openUploadModal}>
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Subir archivo
            </ActionButton>
          </div>
        }
      />

      <InfoBadge variant="info">
        Formatos permitidos: JPG, PNG, WebP, GIF y PDF (máximo 15 MB). Los archivos
        se almacenan por cliente y sitio; las referencias indican qué secciones los
        utilizan antes de reemplazarlos o eliminarlos.
      </InfoBadge>

      {error && <InfoBadge variant="error">{error}</InfoBadge>}

      <Card hover={false}>
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6 dark:border-slate-800 dark:bg-slate-950">
          <label className="relative w-full sm:max-w-sm">
            <span className="sr-only">Buscar archivo</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nombre o texto alternativo..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
            />
          </label>

          <label className="w-full sm:w-48">
            <span className="sr-only">Filtrar por tipo</span>
            <select
              value={kindFilter}
              onChange={(event) => setKindFilter(event.target.value as "ALL" | MediaKind)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="ALL">Todos los tipos</option>
              <option value="IMAGE">Imágenes</option>
              <option value="DOCUMENT">Documentos</option>
            </select>
          </label>
        </div>

        <div className="p-4 sm:p-6">
          {loading && assets.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <LoadingSpinner size="md" />
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                Cargando biblioteca...
              </p>
            </div>
          ) : assets.length === 0 ? (
            <EmptyState
              icon={<ImageIcon className="h-10 w-10 text-slate-300" aria-hidden="true" />}
              title="Sin archivos"
              description={
                debouncedSearch || kindFilter !== "ALL"
                  ? "No hay archivos que coincidan con los filtros."
                  : "Sube la primera imagen o documento para utilizarlo en el sitio."
              }
              action={
                <ActionButton size="sm" onClick={openUploadModal}>
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Subir archivo
                </ActionButton>
              }
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {assets.map((asset) => {
                  const references = asset.references ?? [];
                  const inUse = references.length > 0;
                  return (
                    <div
                      key={asset.id}
                      className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                    >
                      <a
                        href={asset.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex h-40 items-center justify-center overflow-hidden bg-slate-100 dark:bg-slate-950"
                      >
                        {asset.kind === "IMAGE" ? (
                          <img
                            src={asset.url}
                            alt={asset.altText || asset.originalName}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <FileText className="h-12 w-12 text-slate-400" aria-hidden="true" />
                        )}
                      </a>

                      <div className="flex flex-1 flex-col gap-2 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
                            title={asset.originalName}
                          >
                            {asset.originalName}
                          </p>
                          <StatusBadge
                            status={MEDIA_KIND_LABELS[asset.kind]}
                            className="shrink-0"
                          />
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {asset.width && asset.height
                            ? `${asset.width}×${asset.height}px · `
                            : ""}
                          {formatBytes(asset.sizeBytes)}
                        </p>

                        <p className="line-clamp-2 min-h-[2rem] text-xs text-slate-600 dark:text-slate-400">
                          {asset.altText || "Sin texto alternativo"}
                        </p>

                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                          <span>{formatDateTimeWithTime(asset.createdAt)}</span>
                          {inUse && <StatusBadge status="En uso" />}
                        </div>

                        <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setAltTarget(asset);
                              setAltDraft(asset.altText);
                            }}
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Alt
                          </ActionButton>
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            disabled={replacing}
                            onClick={() => {
                              replaceTargetRef.current = asset;
                              replaceInputRef.current?.click();
                            }}
                          >
                            <Replace className="h-3 w-3" aria-hidden="true" />
                            Reemplazar
                          </ActionButton>
                          <ActionButton
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleOpenReferences(asset)}
                          >
                            <Link2 className="h-3 w-3" aria-hidden="true" />
                            {references.length > 0 ? `Usos (${references.length})` : "Usos"}
                          </ActionButton>
                          <ActionButton
                            size="sm"
                            variant="danger"
                            disabled={inUse}
                            title={
                              inUse
                                ? "El archivo está en uso; reemplázalo o quítalo de las secciones primero"
                                : "Eliminar archivo"
                            }
                            onClick={() => setDeleteTarget(asset)}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </ActionButton>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                Mostrando <span className="font-bold">{assets.length}</span> archivo(s)
              </p>
            </>
          )}
        </div>
      </Card>

      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
        className="hidden"
        onChange={(event) => void handleReplaceFile(event.target.files?.[0])}
      />

      {/* Subir archivo */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Subir archivo"
        size="md"
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="media-upload-file"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Archivo
            </label>
            <input
              id="media-upload-file"
              ref={uploadInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
              onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:file:bg-slate-800 dark:file:text-slate-200"
            />
            {uploadFile && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {uploadFile.name} · {formatBytes(uploadFile.size)}
              </p>
            )}
          </div>

          <InputField
            label="Texto alternativo (alt)"
            value={uploadAlt}
            onChange={(event) => setUploadAlt(event.target.value)}
            placeholder="Descripción breve de la imagen"
          />

          {uploadError && <InfoBadge variant="error">{uploadError}</InfoBadge>}

          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setUploadOpen(false)}>
              Cancelar
            </ActionButton>
            <ActionButton onClick={() => void handleUpload()} disabled={uploading}>
              {uploading ? "Subiendo..." : "Subir archivo"}
            </ActionButton>
          </div>
        </div>
      </Modal>

      {/* Editar alt */}
      <Modal
        open={Boolean(altTarget)}
        onClose={() => setAltTarget(null)}
        title="Texto alternativo"
        size="md"
      >
        <div className="space-y-4">
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {altTarget?.originalName}
          </p>
          <div className="space-y-2">
            <label
              htmlFor="media-alt-text"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Texto alternativo
            </label>
            <textarea
              id="media-alt-text"
              rows={3}
              maxLength={300}
              value={altDraft}
              onChange={(event) => setAltDraft(event.target.value)}
              placeholder="Describe el contenido de la imagen"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
            />
          </div>
          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setAltTarget(null)}>
              Cancelar
            </ActionButton>
            <ActionButton onClick={() => void handleSaveAlt()} disabled={savingAlt}>
              {savingAlt ? "Guardando..." : "Guardar"}
            </ActionButton>
          </div>
        </div>
      </Modal>

      {/* Referencias */}
      <Modal
        open={Boolean(referencesTarget)}
        onClose={() => setReferencesTarget(null)}
        title="Secciones que utilizan este archivo"
        size="lg"
      >
        <div className="space-y-3">
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {referencesTarget?.originalName}
          </p>

          {referencesLoading ? (
            <div className="flex justify-center py-6">
              <LoadingSpinner size="sm" />
            </div>
          ) : referencesTarget?.references && referencesTarget.references.length > 0 ? (
            <ul className="space-y-2">
              {referencesTarget.references.map((reference, index) => (
                <li
                  key={`${reference.kind}-${reference.revision}-${reference.pageId ?? "theme"}-${reference.sectionId ?? index}`}
                  className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800"
                >
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {reference.label}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {reference.kind === "page" ? "Página" : "Identidad visual"}
                    {reference.pageSlug ? ` · /${reference.pageSlug}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Este archivo no está siendo utilizado por ninguna sección ni por la
              identidad visual.
            </p>
          )}

          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            Reemplazar el archivo conserva estas referencias porque el identificador
            del recurso no cambia.
          </p>
        </div>
      </Modal>

      {/* Eliminar */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Eliminar archivo"
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Se eliminará permanentemente el archivo{" "}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {deleteTarget?.originalName}
            </span>{" "}
            de la biblioteca del sitio.
          </p>
          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancelar
            </ActionButton>
            <ActionButton
              variant="danger"
              onClick={() => void handleDelete()}
              disabled={deleting}
            >
              {deleting ? "Eliminando..." : "Eliminar archivo"}
            </ActionButton>
          </div>
        </div>
      </Modal>

    </div>
  );
}
