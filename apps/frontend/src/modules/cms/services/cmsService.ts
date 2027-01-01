import { api } from "@/config/api";
import { uploadFileWithProgress, type UploadRequestContext } from "@/utils/upload";
import type {
  MediaAssetDto,
  MediaKind,
  MediaReference,
  MenusByLocationDto,
  PageDetailDto,
  PageRevisionDto,
  PageStatus,
  PageSummaryDto,
  ThemeDto,
} from "@unyx-commerce/shared-types";
import type {
  MenuItemInput,
  PageCreateInput,
  PageDraftInput,
  PagePublishInput,
  PageUpdateMetaInput,
  ThemeUpdateInput,
} from "@unyx-commerce/shared-schemas";

export interface CmsScope {
  tenantId: string | null;
  siteId: string | null;
}

function scopeParams(scope: CmsScope): { siteId: string; tenantId?: string } {
  if (!scope.siteId) {
    throw new Error("No hay un sitio web seleccionado.");
  }
  return {
    siteId: scope.siteId,
    ...(scope.tenantId ? { tenantId: scope.tenantId } : {}),
  };
}

export async function listPages(
  scope: CmsScope,
  filters: { search?: string; status?: PageStatus } = {}
): Promise<PageSummaryDto[]> {
  const { data } = await api.get<{ data: PageSummaryDto[] }>("/v1/admin/pages", {
    params: {
      ...scopeParams(scope),
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.status ? { status: filters.status } : {}),
    },
  });
  return data.data;
}

export async function getPageDetail(scope: CmsScope, pageId: string): Promise<PageDetailDto> {
  const { data } = await api.get<PageDetailDto>(`/v1/admin/pages/${pageId}`, {
    params: scopeParams(scope),
  });
  return data;
}

export async function createPage(
  scope: CmsScope,
  input: PageCreateInput
): Promise<PageDetailDto> {
  const { data } = await api.post<PageDetailDto>("/v1/admin/pages", input, {
    params: scopeParams(scope),
  });
  return data;
}

export async function updatePageMeta(
  scope: CmsScope,
  pageId: string,
  input: PageUpdateMetaInput
): Promise<PageDetailDto> {
  const { data } = await api.patch<PageDetailDto>(`/v1/admin/pages/${pageId}`, input, {
    params: scopeParams(scope),
  });
  return data;
}

export async function savePageDraft(
  scope: CmsScope,
  pageId: string,
  input: PageDraftInput
): Promise<PageDetailDto> {
  const { data } = await api.put<PageDetailDto>(`/v1/admin/pages/${pageId}/draft`, input, {
    params: scopeParams(scope),
  });
  return data;
}

export async function publishPage(
  scope: CmsScope,
  pageId: string,
  input: PagePublishInput = {}
): Promise<PageDetailDto> {
  const { data } = await api.post<PageDetailDto>(
    `/v1/admin/pages/${pageId}/publish`,
    input,
    { params: scopeParams(scope) }
  );
  return data;
}

export async function archivePage(scope: CmsScope, pageId: string): Promise<PageDetailDto> {
  const { data } = await api.post<PageDetailDto>(
    `/v1/admin/pages/${pageId}/archive`,
    undefined,
    { params: scopeParams(scope) }
  );
  return data;
}

export async function restoreRevision(
  scope: CmsScope,
  pageId: string,
  revisionId: string
): Promise<PageDetailDto> {
  const { data } = await api.post<PageDetailDto>(
    `/v1/admin/pages/${pageId}/revisions/${revisionId}/restore`,
    undefined,
    { params: scopeParams(scope) }
  );
  return data;
}

export async function getRevisionDetail(
  scope: CmsScope,
  pageId: string,
  revisionId: string
): Promise<{ revision: PageRevisionDto; assets: Record<string, MediaAssetDto> }> {
  const { data } = await api.get<{ revision: PageRevisionDto; assets: Record<string, MediaAssetDto> }>(
    `/v1/admin/pages/${pageId}/revisions/${revisionId}`,
    { params: scopeParams(scope) }
  );
  return data;
}

export async function listMedia(
  scope: CmsScope,
  filters: { search?: string; kind?: MediaKind } = {}
): Promise<MediaAssetDto[]> {
  const { data } = await api.get<{ data: MediaAssetDto[] }>("/v1/admin/media", {
    params: {
      ...scopeParams(scope),
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.kind ? { kind: filters.kind } : {}),
    },
  });
  return data.data;
}

export async function uploadMedia(
  scope: CmsScope,
  file: File,
  altText: string,
  context?: Partial<UploadRequestContext>
): Promise<MediaAssetDto> {
  const form = new FormData();
  form.append("file", file);
  form.append("altText", altText);
  const controller = new AbortController();
  const signal = context?.signal ?? controller.signal;
  if (context?.onProgress) {
    return uploadFileWithProgress<MediaAssetDto>({
      url: "/v1/admin/media",
      params: scopeParams(scope),
      form,
      file,
      signal,
      correlationId: context.correlationId,
      onProgress: context.onProgress,
    });
  }
  const { data } = await api.post<MediaAssetDto>("/v1/admin/media", form, {
    params: scopeParams(scope),
    signal,
    timeout: 120000,
  });
  return data;
}

export async function updateMediaAlt(
  scope: CmsScope,
  mediaId: string,
  altText: string
): Promise<MediaAssetDto> {
  const { data } = await api.put<MediaAssetDto>(
    `/v1/admin/media/${mediaId}`,
    { altText },
    { params: scopeParams(scope) }
  );
  return data;
}

export async function replaceMedia(
  scope: CmsScope,
  mediaId: string,
  file: File,
  context?: Partial<UploadRequestContext>
): Promise<MediaAssetDto> {
  const form = new FormData();
  form.append("file", file);
  const controller = new AbortController();
  const signal = context?.signal ?? controller.signal;
  if (context?.onProgress) {
    return uploadFileWithProgress<MediaAssetDto>({
      url: `/v1/admin/media/${mediaId}/replace`,
      params: scopeParams(scope),
      form,
      file,
      signal,
      correlationId: context.correlationId,
      onProgress: context.onProgress,
    });
  }
  const { data } = await api.post<MediaAssetDto>(
    `/v1/admin/media/${mediaId}/replace`,
    form,
    { params: scopeParams(scope), signal, timeout: 120000 }
  );
  return data;
}

export async function deleteMedia(scope: CmsScope, mediaId: string): Promise<{ id: string; deletionJobId?: string }> {
  const { data } = await api.delete<{ id: string; deletionJobId?: string }>(`/v1/admin/media/${mediaId}`, {
    params: scopeParams(scope),
  });
  return data;
}

export async function getMediaReferences(
  scope: CmsScope,
  mediaId: string
): Promise<MediaReference[]> {
  const { data } = await api.get<{ data: MediaReference[] }>(
    `/v1/admin/media/${mediaId}/references`,
    { params: scopeParams(scope) }
  );
  return data.data;
}

export async function getTheme(scope: CmsScope): Promise<ThemeDto> {
  const { data } = await api.get<ThemeDto>("/v1/admin/theme", {
    params: scopeParams(scope),
  });
  return data;
}

export async function updateTheme(
  scope: CmsScope,
  input: ThemeUpdateInput
): Promise<ThemeDto> {
  const { data } = await api.put<ThemeDto>("/v1/admin/theme", input, {
    params: scopeParams(scope),
  });
  return data;
}

export async function publishTheme(scope: CmsScope, input?: ThemeUpdateInput): Promise<ThemeDto> {
  const { data } = await api.post<ThemeDto>("/v1/admin/theme/publish", input ? { data: input } : {}, { params: scopeParams(scope) });
  return data;
}
export async function saveGlobal(scope: CmsScope, key: string, input: unknown, expectedDraftRevisionId?: string) {
  const { data } = await api.put(`/v1/admin/globals/${key}`, { data: input, expectedDraftRevisionId }, { params: scopeParams(scope) });
  return data;
}
export async function publishGlobal(scope: CmsScope, key: string, input?: unknown, expectedDraftRevisionId?: string) {
  const { data } = await api.post(`/v1/admin/globals/${key}/publish`, { data: input, expectedDraftRevisionId }, { params: scopeParams(scope) });
  return data;
}
export async function restoreGlobal(scope: CmsScope, key: string, revisionId: string) {
  const { data } = await api.post(`/v1/admin/globals/${key}/revisions/${revisionId}/restore`, {}, { params: scopeParams(scope) });
  return data;
}
export async function listGlobals(scope: CmsScope) {
  const { data } = await api.get("/v1/admin/globals", { params: scopeParams(scope) });
  return data;
}
export async function updatePageSeo(scope: CmsScope, pageId: string, seo: unknown) {
  const { data } = await api.put(`/v1/admin/pages/${pageId}/seo`, seo, { params: scopeParams(scope) });
  return data;
}

export async function getMenus(scope: CmsScope): Promise<MenusByLocationDto> {
  const { data } = await api.get<MenusByLocationDto>("/v1/admin/menus", {
    params: scopeParams(scope),
  });
  return data;
}

export async function updateMenuItems(
  scope: CmsScope,
  menuId: string,
  items: MenuItemInput[]
): Promise<MenusByLocationDto["header"]> {
  const { data } = await api.put<MenusByLocationDto["header"]>(
    `/v1/admin/menus/${menuId}/items`,
    { items },
    { params: scopeParams(scope) }
  );
  return data;
}
