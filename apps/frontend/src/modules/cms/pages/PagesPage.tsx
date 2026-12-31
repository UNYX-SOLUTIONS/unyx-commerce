import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Archive,
  Eye,
  FilePlus2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
} from "lucide-react";
import type { PageStatus, PageSummaryDto } from "@unyx-commerce/shared-types";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import DataTable, { type DataTableColumn } from "@/components/common/DataTable";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import StatusBadge from "@/components/common/StatusBadge";
import ActionButton from "@/components/common/ActionButton";
import InputField from "@/components/common/InputField";
import Modal from "@/components/common/Modal";
import { useToast } from "@/hooks/useToast";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import CmsNoSite from "@/modules/cms/components/CmsNoSite";
import {
  archivePage,
  createPage,
  listPages,
  publishPage,
} from "@/modules/cms/services/cmsService";
import {
  PAGE_STATUS_LABELS,
  formatDateTimeWithTime,
} from "@/modules/comun/utils/labels";
import { getApiErrorMessage } from "@/utils/apiError";

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

interface CreateFormState {
  title: string;
  slug: string;
  template: "hero" | "blank";
}

export default function PagesPage() {
  const { tenantId, siteId, site, ready } = useCmsSite();
  const navigate = useNavigate();
  const { showSuccess, showError } = useToast();

  const [pages, setPages] = useState<PageSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | PageStatus>("ALL");
  const [actionId, setActionId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateFormState>({
    title: "",
    slug: "",
    template: "hero",
  });
  const [slugTouched, setSlugTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const [archiveTarget, setArchiveTarget] = useState<PageSummaryDto | null>(null);
  const [archiving, setArchiving] = useState(false);

  const debouncedSearch = useDebouncedValue(search);

  const scope = useMemo(() => ({ tenantId, siteId }), [tenantId, siteId]);

  const loadPages = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      setError("");
      const data = await listPages(scope, {
        search: debouncedSearch.trim() || undefined,
        status: statusFilter === "ALL" ? undefined : statusFilter,
      });
      setPages(data);
    } catch (loadError) {
      setError(getApiErrorMessage(loadError, "No fue posible cargar las páginas."));
      setPages([]);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, ready, scope, statusFilter]);

  useEffect(() => {
    void loadPages();
  }, [loadPages]);

  if (!ready) {
    return <CmsNoSite title="Páginas" />;
  }

  const handleOpenCreate = () => {
    setCreateForm({ title: "", slug: "", template: "hero" });
    setSlugTouched(false);
    setCreateError("");
    setCreateOpen(true);
  };

  const handleCreate = async () => {
    const title = createForm.title.trim();
    const slug = createForm.slug.trim().toLowerCase();

    if (!title) {
      setCreateError("El título es obligatorio.");
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setCreateError("El slug solo admite minúsculas, números y guiones.");
      return;
    }

    try {
      setCreating(true);
      setCreateError("");
      const detail = await createPage(scope, {
        title,
        slug,
        template: createForm.template,
      });
      showSuccess(`Página "${title}" creada como borrador.`);
      setCreateOpen(false);
      navigate(`/sitio-web/paginas/${detail.page.id}/editor`);
    } catch (createErrorValue) {
      setCreateError(
        getApiErrorMessage(createErrorValue, "No fue posible crear la página.")
      );
    } finally {
      setCreating(false);
    }
  };

  const handlePublish = async (page: PageSummaryDto) => {
    try {
      setActionId(page.id);
      await publishPage(scope, page.id);
      showSuccess(`Página "${page.title}" publicada.`);
      await loadPages();
    } catch (publishError) {
      showError(getApiErrorMessage(publishError, "No fue posible publicar la página."));
    } finally {
      setActionId(null);
    }
  };

  const handleArchive = async () => {
    if (!archiveTarget) return;
    try {
      setArchiving(true);
      await archivePage(scope, archiveTarget.id);
      showSuccess(`Página "${archiveTarget.title}" archivada.`);
      setArchiveTarget(null);
      await loadPages();
    } catch (archiveError) {
      showError(getApiErrorMessage(archiveError, "No fue posible archivar la página."));
    } finally {
      setArchiving(false);
    }
  };

  const headers: Array<DataTableColumn<PageSummaryDto> | string> = [
    {
      key: "title",
      label: "Página",
      render: (page) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
            {page.title}
          </p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-blue-600 dark:text-blue-400">
            {page.path}
          </p>
        </div>
      ),
    },
    {
      key: "kind",
      label: "Tipo",
      render: (page) => (
        <span className="inline-flex rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {page.slug === "inicio" ? "Landing · Inicio" : page.slug === "politica-de-privacidad" || page.slug === "terminos-y-condiciones" ? "Interna · Legal" : "Página interna"}
        </span>
      ),
    },
    {
      key: "status",
      label: "Estado",
      render: (page) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={PAGE_STATUS_LABELS[page.status]} />
          {page.hasUnpublishedChanges && page.status !== "ARCHIVED" && (
            <StatusBadge status="Cambios sin publicar" />
          )}
        </div>
      ),
    },
    {
      key: "sectionsCount",
      label: "Secciones",
      render: (page) => (
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {page.sectionsCount}
        </span>
      ),
    },
    {
      key: "updatedAt",
      label: "Última modificación",
      render: (page) => (
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {formatDateTimeWithTime(page.updatedAt)}
        </span>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      render: (page) => {
        const busy = actionId === page.id;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <ActionButton
              size="sm"
              onClick={() => navigate(`/sitio-web/paginas/${page.id}/editor`)}
              disabled={page.status === "ARCHIVED"}
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              Editar
            </ActionButton>
            <ActionButton
              size="sm"
              variant="secondary"
              onClick={() => navigate(`/sitio-web/paginas/${page.id}/editor?preview=1`)}
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              Previsualizar
            </ActionButton>
            {page.hasUnpublishedChanges && page.status !== "ARCHIVED" && (
              <ActionButton
                size="sm"
                variant="success"
                onClick={() => void handlePublish(page)}
                disabled={busy}
              >
                <Send className="h-3 w-3" aria-hidden="true" />
                {busy ? "Publicando..." : "Publicar"}
              </ActionButton>
            )}
            {page.status !== "ARCHIVED" && (
              <ActionButton
                size="sm"
                variant="danger"
                onClick={() => setArchiveTarget(page)}
                disabled={busy}
              >
                <Archive className="h-3 w-3" aria-hidden="true" />
                Archivar
              </ActionButton>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Páginas"
        subtitle={`Contenido y publicación del sitio ${site?.name ?? ""}`}
        action={
          <div className="flex items-center gap-2">
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() => void loadPages()}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Actualizar
            </ActionButton>
            <ActionButton size="sm" onClick={handleOpenCreate}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Nueva página
            </ActionButton>
          </div>
        }
      />

      <InfoBadge variant="info">
        Edita el borrador de cada página y publícalo explícitamente. Los cambios
        guardados sin publicar no se exponen en la API pública del sitio.
      </InfoBadge>

      {error && <InfoBadge variant="error">{error}</InfoBadge>}

      <Card hover={false}>
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6 dark:border-slate-800 dark:bg-slate-950">
          <label className="relative w-full sm:max-w-sm">
            <span className="sr-only">Buscar página</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por título o ruta..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
            />
          </label>

          <label className="w-full sm:w-48">
            <span className="sr-only">Filtrar por estado</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as "ALL" | PageStatus)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="ALL">Todos los estados</option>
              <option value="DRAFT">Borrador</option>
              <option value="PUBLISHED">Publicado</option>
              <option value="ARCHIVED">Archivado</option>
            </select>
          </label>
        </div>

        <div className="p-4 sm:p-5">
          {loading && pages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10">
              <LoadingSpinner size="md" />
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                Cargando páginas...
              </p>
            </div>
          ) : (
            <>
              <DataTable
                headers={headers}
                rows={pages}
                getRowKey={(page) => page.id}
                emptyMessage={
                  <span className="inline-flex flex-col items-center gap-2">
                    <FilePlus2 className="h-8 w-8 text-slate-300" aria-hidden="true" />
                    No hay páginas que coincidan con los filtros.
                  </span>
                }
              />
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                Mostrando <span className="font-bold">{pages.length}</span> página(s)
              </p>
            </>
          )}
        </div>
      </Card>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nueva página"
        size="md"
      >
        <div className="space-y-4">
          <InputField
            label="Título"
            value={createForm.title}
            onChange={(event) => {
              const title = event.target.value;
              setCreateForm((current) => ({
                ...current,
                title,
                slug: slugTouched ? current.slug : slugify(title),
              }));
            }}
            placeholder="Inicio"
            required
          />

          <InputField
            label="Ruta (slug)"
            value={createForm.slug}
            onChange={(event) => {
              setSlugTouched(true);
              setCreateForm((current) => ({
                ...current,
                slug: event.target.value.toLowerCase().replace(/\s+/g, "-"),
              }));
            }}
            placeholder="inicio"
            inputClassName="font-mono"
            required
          />

          <div className="space-y-2">
            <label
              htmlFor="page-template"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Plantilla inicial
            </label>
            <select
              id="page-template"
              value={createForm.template}
              onChange={(event) =>
                setCreateForm((current) => ({
                  ...current,
                  template: event.target.value as "hero" | "blank",
                }))
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="hero">Hero (sección inicial editable)</option>
              <option value="blank">Página vacía</option>
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              La página se crea como borrador; las secciones disponibles se
              incorporan desde el registro de componentes aprobados.
            </p>
          </div>

          {createError && <InfoBadge variant="error">{createError}</InfoBadge>}

          <div className="flex justify-end gap-2 pt-2">
            <ActionButton variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </ActionButton>
            <ActionButton onClick={() => void handleCreate()} disabled={creating}>
              {creating ? "Creando..." : "Crear página"}
            </ActionButton>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        title="Archivar página"
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            La página <span className="font-semibold text-slate-900 dark:text-slate-100">{archiveTarget?.title}</span>{" "}
            dejará de exponerse en la API pública y no podrá editarse mientras
            permanezca archivada. Su historial se conserva.
          </p>
          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setArchiveTarget(null)}>
              Cancelar
            </ActionButton>
            <ActionButton
              variant="danger"
              onClick={() => void handleArchive()}
              disabled={archiving}
            >
              {archiving ? "Archivando..." : "Archivar página"}
            </ActionButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
