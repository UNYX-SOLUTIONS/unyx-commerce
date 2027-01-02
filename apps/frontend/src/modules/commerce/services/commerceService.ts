import { api } from "@/config/api";
import { uploadFileWithProgress, type UploadRequestContext } from "@/utils/upload";
import { downloadAuthenticatedFile, type DownloadedFile, type DownloadProgressUpdate } from "@/utils/download";
export interface CmsScope { tenantId: string; siteId: string }
const params = (s: CmsScope) => ({ siteId: s.siteId, tenantId: s.tenantId });

export interface ProductDto {
  id: string; name: string; slug: string; sku: string | null; type: "DIGITAL"|"PHYSICAL"|"SERVICE"|"BOOKABLE_SERVICE";
  shortDescription: string; description: string; primaryImageId: string | null;
  priceCents: number | null; compareAtPriceCents: number | null; currency: string;
  taxConfig: { taxable: boolean; taxClass: string; taxRateBps?: number | null; pricesIncludeTax?: boolean } | null; status: "DRAFT"|"PUBLISHED"|"ARCHIVED";
  availability: "AVAILABLE"|"COMING_SOON"|"OUT_OF_STOCK"|"UNAVAILABLE"; visible: boolean; featured: boolean;
  sortOrder: number; attributes: Record<string, unknown>; seo?: { title: string; description: string; ogImageMediaId: string | null; canonicalUrl: string; indexable: boolean };
  categoryIds: string[]; categories?: Array<{ categoryId: string; category: { id: string; name: string; slug: string; status: string } }>;
  images: Array<{ id?: string; mediaAssetId: string; altText: string; position: number }>;
  variants: Array<{ name: string; sku: string | null; priceCents: number | null; stock: number | null; attributes?: Record<string, unknown> }>;
  relatedProductIds: string[]; relatedFrom?: Array<{ relatedProductId: string; position: number }>; hasUnpublishedChanges?: boolean; updatedAt?: string; publishedAt?: string | null;
  digitalAssets?: Array<{ id: string; originalName: string; mimeType: string; sizeBytes: number; version: number; active: boolean; maxDownloads: number | null; accessPeriodDays: number | null; createdAt: string }>;
}
export interface CategoryDto {
  id: string; name: string; slug: string; description: string; imageMediaId: string | null; parentId: string | null;
  order: number; visible: boolean; status: "DRAFT"|"PUBLISHED"|"ARCHIVED"; productsCount: number;
  seo?: { title: string; description: string; ogImageMediaId: string | null; canonicalUrl: string; indexable: boolean };
  hasUnpublishedChanges?: boolean; updatedAt?: string;
}
export interface ProductInput {
  name: string; slug: string; sku?: string | null; type: ProductDto["type"]; shortDescription: string; description: string;
  primaryImageId: string | null; priceCents: number | null; compareAtPriceCents: number | null; currency: string;
  taxConfig: { taxable: boolean; taxClass: string; taxRateBps?: number | null; pricesIncludeTax?: boolean } | null; availability: ProductDto["availability"]; visible: boolean;
  featured: boolean; sortOrder: number; attributes: Record<string, unknown>; categoryIds: string[];
  images: Array<{ mediaAssetId: string; altText: string }>; variants: ProductDto["variants"];
  relatedProductIds: string[]; seo?: ProductDto["seo"];
}

export async function listProducts(scope: CmsScope, query: Record<string, unknown> = {}) {
  const merged = { ...params(scope), ...query };
  const clean = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== "" && value !== null && value !== undefined));
  const { data } = await api.get("/v1/admin/commerce/products", { params: clean });
  return data as { data: ProductDto[]; total: number; page: number; pageSize: number; assets?: Record<string, { id: string; url: string; altText?: string }>; stats: { total: number; DIGITAL: number; PHYSICAL: number; SERVICE: number; BOOKABLE_SERVICE: number } };
}
export async function getProduct(scope: CmsScope, id: string) {
  const { data } = await api.get(`/v1/admin/commerce/products/${id}`, { params: params(scope) });
  return data as ProductDto;
}
export async function createProduct(scope: CmsScope, input: ProductInput) {
  const { data } = await api.post("/v1/admin/commerce/products", input, { params: params(scope) });
  return data as ProductDto;
}
export async function updateProduct(scope: CmsScope, id: string, input: ProductInput) {
  const { data } = await api.put(`/v1/admin/commerce/products/${id}`, input, { params: params(scope) });
  return data as ProductDto;
}
export async function publishProduct(scope: CmsScope, id: string, input?: ProductInput) {
  const { data } = await api.post(`/v1/admin/commerce/products/${id}/publish`, input ?? {}, { params: params(scope) });
  return data as ProductDto;
}
export async function archiveProduct(scope: CmsScope, id: string) {
  const { data } = await api.post(`/v1/admin/commerce/products/${id}/archive`, {}, { params: params(scope) });
  return data as ProductDto;
}
export async function duplicateProduct(scope: CmsScope, id: string) {
  const { data } = await api.post(`/v1/admin/commerce/products/${id}/duplicate`, {}, { params: params(scope) });
  return data as ProductDto;
}
export async function listCategories(scope: CmsScope) {
  const { data } = await api.get("/v1/admin/commerce/categories", { params: params(scope) });
  return data.data as CategoryDto[];
}
export async function createCategory(scope: CmsScope, input: Record<string, unknown>) {
  const { data } = await api.post("/v1/admin/commerce/categories", input, { params: params(scope) });
  return data as CategoryDto;
}
export async function updateCategory(scope: CmsScope, id: string, input: Record<string, unknown>) {
  const { data } = await api.put(`/v1/admin/commerce/categories/${id}`, input, { params: params(scope) });
  return data as CategoryDto;
}
export async function publishCategory(scope: CmsScope, id: string, input?: Record<string, unknown>) {
  const { data } = await api.post(`/v1/admin/commerce/categories/${id}/publish`, input ?? {}, { params: params(scope) });
  return data as CategoryDto;
}
export async function deleteCategory(scope: CmsScope, id: string) {
  await api.delete(`/v1/admin/commerce/categories/${id}`, { params: params(scope) });
}
export async function listDigitalAssets(scope: CmsScope, productId: string) {
  const { data } = await api.get(`/v1/admin/commerce/products/${productId}/assets`, { params: params(scope) });
  return data.data as NonNullable<ProductDto["digitalAssets"]>;
}
export async function uploadDigitalAsset(
  scope: CmsScope,
  productId: string,
  file: File,
  meta: { maxDownloads?: number | null; accessPeriodDays?: number | null },
  context?: Partial<UploadRequestContext>
) {
  const form = new FormData();
  form.append("file", file);
  if (meta.maxDownloads !== undefined && meta.maxDownloads !== null) form.append("maxDownloads", String(meta.maxDownloads));
  if (meta.accessPeriodDays !== undefined && meta.accessPeriodDays !== null) form.append("accessPeriodDays", String(meta.accessPeriodDays));
  const controller = new AbortController();
  const signal = context?.signal ?? controller.signal;
  if (context?.onProgress) {
    return uploadFileWithProgress<NonNullable<ProductDto["digitalAssets"]>[number]>({
      url: `/v1/admin/commerce/products/${productId}/assets`,
      params: params(scope),
      form,
      file,
      signal,
      correlationId: context.correlationId,
      onProgress: context.onProgress,
    });
  }
  const { data } = await api.post(`/v1/admin/commerce/products/${productId}/assets`, form, { params: params(scope), signal, timeout: 900000 });
  return data as NonNullable<ProductDto["digitalAssets"]>[number];
}
export async function deleteDigitalAsset(scope: CmsScope, productId: string, assetId: string) {
  const { data } = await api.delete<{ id: string; deletionJobId?: string }>(`/v1/admin/commerce/products/${productId}/assets/${assetId}`, { params: params(scope) });
  return data;
}
export async function downloadDigitalAssetAdmin(
  scope: CmsScope,
  productId: string,
  assetId: string,
  options: { fallbackFileName: string; expectedSizeBytes?: number; signal?: AbortSignal; onProgress?: (update: DownloadProgressUpdate) => void }
): Promise<DownloadedFile> {
  return downloadAuthenticatedFile({
    url: `/v1/admin/commerce/products/${productId}/assets/${assetId}/download`,
    params: params(scope),
    fallbackFileName: options.fallbackFileName,
    expectedSizeBytes: options.expectedSizeBytes,
    signal: options.signal,
    onProgress: options.onProgress,
  });
}
