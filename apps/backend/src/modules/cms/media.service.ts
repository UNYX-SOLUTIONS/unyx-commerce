import { createHash, randomUUID } from "node:crypto";
import type { MediaAsset, MediaKind, Prisma, StorageObject } from "@prisma/client";
import { imageSize } from "image-size";
import type { HeroBlockInput, MediaQueryInput } from "@unyx-commerce/shared-schemas";
import { prisma } from "../../config/prisma.js";
import { putObject, getEffectiveUploadLimits } from "../../storage/storage.service.js";
import { deleteStoredResource } from "../../storage/storage.deletion.js";
import { AppError } from "../../middleware/errorHandler.js";
import { BLOCK_REGISTRY } from "./blocks.js";
import type { SiteScope } from "./scope.js";
import type { MediaOptimizationDto, MediaReference } from "@unyx-commerce/shared-types";

interface MimeRule {
  ext: string;
  kind: MediaKind;
  magic: (buffer: Buffer) => boolean;
}

const MIME_RULES: Record<string, MimeRule> = {
  "image/jpeg": {
    ext: ".jpg",
    kind: "IMAGE",
    magic: (buffer) =>
      buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  "image/png": {
    ext: ".png",
    kind: "IMAGE",
    magic: (buffer) =>
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a,
  },
  "image/webp": {
    ext: ".webp",
    kind: "IMAGE",
    magic: (buffer) =>
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP",
  },
  "image/gif": {
    ext: ".gif",
    kind: "IMAGE",
    magic: (buffer) => {
      if (buffer.length < 6) return false;
      const signature = buffer.subarray(0, 6).toString("ascii");
      return signature === "GIF87a" || signature === "GIF89a";
    },
  },
  "application/pdf": {
    ext: ".pdf",
    kind: "DOCUMENT",
    magic: (buffer) => buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-",
  },
};

export const ALLOWED_UPLOAD_MIME_TYPES = Object.keys(MIME_RULES);

export function isAllowedUploadMime(mimeType: string): boolean {
  return Boolean(MIME_RULES[mimeType]);
}

interface ValidatedUpload {
  kind: MediaKind;
  ext: string;
  width: number | null;
  height: number | null;
  checksum: string;
}

function validateFile(file: Express.Multer.File | undefined, maxUploadMb: number): ValidatedUpload {
  if (!file) {
    throw new AppError(400, "FILE_REQUIRED", "Debe adjuntar un archivo");
  }
  if (!file.buffer?.length) {
    throw new AppError(400, "FILE_EMPTY", "El archivo está vacío");
  }
  if (file.size > maxUploadMb * 1024 * 1024) {
    throw new AppError(
      400,
      "FILE_TOO_LARGE",
      `El archivo supera el máximo permitido de ${maxUploadMb} MB para multimedia`
    );
  }

  const rule = MIME_RULES[file.mimetype];
  if (!rule) {
    throw new AppError(
      400,
      "UNSUPPORTED_FILE_TYPE",
      "Tipo de archivo no permitido. Use JPG, PNG, WebP, GIF o PDF"
    );
  }
  if (!rule.magic(file.buffer)) {
    throw new AppError(
      400,
      "INVALID_FILE_CONTENT",
      "El contenido del archivo no coincide con su tipo"
    );
  }

  let width: number | null = null;
  let height: number | null = null;

  if (rule.kind === "IMAGE") {
    try {
      const dimensions = imageSize(file.buffer);
      if (!dimensions.width || !dimensions.height) throw new Error("sin dimensiones");
      width = dimensions.width;
      height = dimensions.height;
    } catch {
      throw new AppError(400, "INVALID_IMAGE", "No fue posible leer las dimensiones de la imagen");
    }
  }

  return {
    kind: rule.kind,
    ext: rule.ext,
    width,
    height,
    checksum: createHash("sha256").update(file.buffer).digest("hex"),
  };
}

async function writeStoredFile(
  scope: SiteScope,
  buffer: Buffer,
  ext: string,
  options?: { contentType?: string; originalName?: string }
): Promise<{ fileName: string }> {
  const fileName = `${randomUUID()}${ext}`;
  await putObject(scope, "public", `${scope.tenantId}/${scope.siteId}/${fileName}`, buffer, {
    contentType: options?.contentType,
    originalName: options?.originalName,
    category: options?.contentType?.startsWith("image/") ? "catalog" : "general_document",
    externalEntityType: "media_asset",
    metadata: { kind: "cms_media" },
  });
  return { fileName };
}

async function removeStoredFile(
  scope: SiteScope,
  fileName: string,
  actorId?: string | null,
  entityType: "media_asset_replaced" | "media_asset" = "media_asset_replaced",
  entityId = fileName
): Promise<{ cleanupPending: boolean; message?: string }> {
  try {
    await deleteStoredResource({
      scope,
      entityType,
      entityId,
      visibility: "public",
      objectKey: `${scope.tenantId}/${scope.siteId}/${fileName}`,
      requestedById: actorId ?? null,
    });
    return { cleanupPending: false };
  } catch (error) {
    if (error instanceof AppError) {
      return { cleanupPending: true, message: "No fue posible eliminar el archivo anterior del almacenamiento; la operación quedó registrada para reconciliación." };
    }
    return { cleanupPending: true, message: "No fue posible eliminar el archivo anterior del almacenamiento; la operación quedó registrada para reconciliación." };
  }
}

export function mediaUrl(asset: Pick<MediaAsset, "tenantId" | "siteId" | "fileName">): string {
  return `/api/uploads/${asset.tenantId}/${asset.siteId}/${asset.fileName}`;
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function numOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null;
}
function strOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function buildMediaOptimization(asset: MediaAsset, object: StorageObject | null | undefined): MediaOptimizationDto {
  const provider = object?.provider ?? "local";
  const meta = recordOf(object?.metadata);
  const originalSizeBytes = numOf(meta.originalSizeBytes) ?? asset.sizeBytes;
  const optimizedSizeBytes = numOf(meta.storedSizeBytes) ?? originalSizeBytes;
  const originalWidth = numOf(meta.originalWidth) ?? asset.width;
  const originalHeight = numOf(meta.originalHeight) ?? asset.height;
  const optimizedWidth = numOf(meta.storedWidth) ?? originalWidth;
  const optimizedHeight = numOf(meta.storedHeight) ?? originalHeight;
  const originalMimeType = strOf(meta.originalMimeType) ?? asset.mimeType;
  const deliveredMimeType = strOf(meta.storedMimeType) ?? strOf(meta.mimeType) ?? object?.mimeType ?? asset.mimeType;
  const rawStatus = (strOf(meta.optimizationStatus) ?? "").toUpperCase();
  const primaryRepresentation = strOf(meta.primaryRepresentation);
  const primaryUpper = (primaryRepresentation ?? "").toUpperCase();
  const originalRetained = typeof meta.originalRetained === "boolean" ? meta.originalRetained : provider === "local";
  const compressionPercent = numOf(meta.compressionPercent);

  let status: MediaOptimizationDto["status"];
  let fallbackReason: string | null = null;
  let fallbackUsed = false;
  if (object && object.status !== "ACTIVE") {
    status = object.status === "ERROR" ? "ERROR" : "PENDING";
    fallbackReason = object.status === "ERROR" ? "El almacenamiento registró un error al procesar el archivo" : "El almacenamiento aún está procesando el archivo";
  } else if (provider === "local" || !object) {
    status = "NOT_AVAILABLE";
    fallbackReason = "El almacenamiento local no genera representación optimizada";
  } else if (["FAILED", "SKIPPED", "ERROR", "FALLBACK"].includes(rawStatus) || strOf(meta.optimizationError)) {
    status = "FALLBACK";
    fallbackUsed = true;
    fallbackReason = strOf(meta.optimizationError) ?? `La optimización no estuvo disponible (${rawStatus || "sin estado"}); se entrega el original`;
  } else if (["PENDING", "PROCESSING", "QUEUED"].includes(rawStatus)) {
    status = "PENDING";
    fallbackReason = "Optimización en proceso";
  } else {
    const isOptimized = optimizedSizeBytes < originalSizeBytes
      || deliveredMimeType.toLowerCase() !== originalMimeType.toLowerCase()
      || primaryUpper === "OPTIMIZED"
      || primaryUpper === "PRIMARY_OPTIMIZED"
      || rawStatus === "COMPLETED";
    status = isOptimized ? "OPTIMIZED" : "ORIGINAL_ONLY";
    if (!isOptimized) fallbackReason = "El archivo se entrega sin transformación";
  }

  const physicalSizeBytes = provider === "local" || !object
    ? originalSizeBytes
    : (numOf(meta.storedPhysicalBytes) && (numOf(meta.storedPhysicalBytes) as number) > 0
        ? numOf(meta.storedPhysicalBytes) as number
        : (originalRetained ? originalSizeBytes + optimizedSizeBytes : optimizedSizeBytes));
  const reductionPercent = originalSizeBytes > 0
    ? Math.max(0, Math.round((1 - optimizedSizeBytes / originalSizeBytes) * 10000) / 100)
    : 0;
  const effectiveReduction = compressionPercent !== null && optimizedSizeBytes === originalSizeBytes ? compressionPercent : reductionPercent;

  return {
    status,
    provider,
    originalSizeBytes,
    optimizedSizeBytes,
    originalWidth,
    originalHeight,
    optimizedWidth,
    optimizedHeight,
    originalMimeType,
    deliveredMimeType,
    reductionPercent: effectiveReduction,
    physicalSizeBytes,
    physicalSavingsBytes: originalSizeBytes - physicalSizeBytes,
    originalRetained,
    fallbackReason,
    primaryRepresentation,
    fallbackUsed,
  };
}

export function toMediaAssetDto(
  asset: MediaAsset,
  references?: MediaReference[],
  storageObject?: StorageObject | null
) {
  return {
    id: asset.id,
    fileName: asset.fileName,
    originalName: asset.originalName,
    url: mediaUrl(asset),
    mimeType: asset.mimeType,
    kind: asset.kind,
    sizeBytes: asset.sizeBytes,
    width: asset.width,
    height: asset.height,
    altText: asset.altText,
    checksum: asset.checksum,
    createdAt: asset.createdAt.toISOString(),
    updatedAt: asset.updatedAt.toISOString(),
    optimization: buildMediaOptimization(asset, storageObject),
    ...(references !== undefined ? { references } : {}),
  };
}

async function publicStorageObjectFor(scope: Pick<SiteScope, "tenantId" | "siteId">, fileName: string): Promise<StorageObject | null> {
  return prisma.storageObject.findUnique({
    where: { tenantId_siteId_visibility_key: { tenantId: scope.tenantId, siteId: scope.siteId, visibility: "public", key: `${scope.tenantId}/${scope.siteId}/${fileName}` } },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Recorre las revisiones (borrador y publicada) y la identidad visual del
 * sitio para identificar qué secciones utilizan cada archivo.
 */
export async function buildMediaReferencesMap(
  scope: SiteScope
): Promise<Map<string, MediaReference[]>> {
  const map = new Map<string, MediaReference[]>();
  const add = (mediaId: string, reference: MediaReference) => {
    const current = map.get(mediaId) ?? [];
    if (
      !current.some(
        (item) =>
          item.kind === reference.kind &&
          item.pageId === reference.pageId &&
          item.revision === reference.revision &&
          item.sectionId === reference.sectionId
      )
    ) {
      current.push(reference);
      map.set(mediaId, current);
    }
  };

  const pages = await prisma.page.findMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId },
    select: {
      id: true,
      title: true,
      slug: true,
      draftRevisionId: true,
      publishedRevisionId: true,
      draftRevision: { select: { id: true, title: true, blocks: true } },
      publishedRevision: { select: { id: true, title: true, blocks: true } },
    },
  });

  for (const page of pages) {
    const revisions: Array<{ revision: "draft" | "published"; blocks: unknown }> = [];

    if (page.draftRevision && page.draftRevision.id !== page.publishedRevision?.id) {
      revisions.push({ revision: "draft", blocks: page.draftRevision.blocks });
    }
    if (page.publishedRevision) {
      revisions.push({ revision: "published", blocks: page.publishedRevision.blocks });
    }
    if (revisions.length === 0 && page.draftRevision) {
      revisions.push({ revision: "draft", blocks: page.draftRevision.blocks });
    }

    for (const item of revisions) {
      if (!Array.isArray(item.blocks)) continue;

      for (const rawBlock of item.blocks) {
        if (!isRecord(rawBlock) || rawBlock.type !== "hero") continue;
        const block = rawBlock as unknown as HeroBlockInput;
        const mediaIds = BLOCK_REGISTRY.hero.mediaIds(block);
        const sectionLabel = block.props?.headline?.trim() || "Hero";
        for (const mediaId of mediaIds) {
          add(mediaId, {
            kind: "page",
            label: `${item.revision === "draft" ? "Borrador" : "Publicado"} · ${page.title} · ${sectionLabel}`,
            revision: item.revision,
            pageId: page.id,
            pageTitle: page.title,
            pageSlug: page.slug,
            sectionId: block.id,
            sectionLabel,
          });
        }
      }
    }
  }

  const theme = await prisma.theme.findFirst({
    where: { tenantId: scope.tenantId, siteId: scope.siteId },
    select: { logoMediaId: true, faviconMediaId: true },
  });

  if (theme?.logoMediaId) {
    add(theme.logoMediaId, {
      kind: "theme",
      label: "Identidad visual · Logotipo",
      revision: "theme",
    });
  }
  if (theme?.faviconMediaId) {
    add(theme.faviconMediaId, {
      kind: "theme",
      label: "Identidad visual · Favicon",
      revision: "theme",
    });
  }

  return map;
}

export async function listMedia(scope: SiteScope, query: MediaQueryInput) {
  const where: Prisma.MediaAssetWhereInput = {
    tenantId: scope.tenantId,
    siteId: scope.siteId,
    ...(query.kind ? { kind: query.kind as MediaKind } : {}),
    ...(query.search
      ? {
          OR: [
            { originalName: { contains: query.search, mode: "insensitive" } },
            { altText: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const assets = await prisma.mediaAsset.findMany({
    where,
    orderBy: { createdAt: "desc" },
  });

  const referencesMap = await buildMediaReferencesMap(scope);
  const keys = assets.map((asset) => `${asset.tenantId}/${asset.siteId}/${asset.fileName}`);
  const objectRows = keys.length
    ? await prisma.storageObject.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, visibility: "public", key: { in: keys } } })
    : [];
  const objectMap = new Map(objectRows.map((row) => [row.key, row]));

  return {
    data: assets.map((asset) =>
      toMediaAssetDto(asset, referencesMap.get(asset.id) ?? [], objectMap.get(`${asset.tenantId}/${asset.siteId}/${asset.fileName}`) ?? null)
    ),
  };
}

async function getScopedAsset(scope: SiteScope, mediaId: string): Promise<MediaAsset> {
  const asset = await prisma.mediaAsset.findFirst({
    where: { id: mediaId, tenantId: scope.tenantId, siteId: scope.siteId },
  });
  if (!asset) {
    throw new AppError(404, "MEDIA_NOT_FOUND", "Archivo no encontrado");
  }
  return asset;
}

export async function getMediaReferences(scope: SiteScope, mediaId: string) {
  await getScopedAsset(scope, mediaId);
  const referencesMap = await buildMediaReferencesMap(scope);
  return { data: referencesMap.get(mediaId) ?? [] };
}

export async function resolveMediaAssetMap(
  scope: Pick<SiteScope, "tenantId" | "siteId">,
  ids: string[]
): Promise<Record<string, ReturnType<typeof toMediaAssetDto>>> {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (uniqueIds.length === 0) return {};

  const assets = await prisma.mediaAsset.findMany({
    where: {
      id: { in: uniqueIds },
      tenantId: scope.tenantId,
      siteId: scope.siteId,
    },
  });
  const keys = assets.map((asset) => `${asset.tenantId}/${asset.siteId}/${asset.fileName}`);
  const objectRows = keys.length
    ? await prisma.storageObject.findMany({ where: { tenantId: scope.tenantId, siteId: scope.siteId, visibility: "public", key: { in: keys } } })
    : [];
  const objectMap = new Map(objectRows.map((row) => [row.key, row]));

  return Object.fromEntries(assets.map((asset) => [asset.id, toMediaAssetDto(asset, undefined, objectMap.get(`${asset.tenantId}/${asset.siteId}/${asset.fileName}`) ?? null)]));
}

export async function createMedia(
  scope: SiteScope,
  file: Express.Multer.File | undefined,
  altText: string,
  actorId?: string | null
) {
  const limits = await getEffectiveUploadLimits(scope);
  const validated = validateFile(file, limits.mediaMaxUploadMb);
  const stored = await writeStoredFile(scope, file!.buffer, validated.ext, { contentType: file!.mimetype, originalName: file!.originalname });

  try {
    const asset = await prisma.mediaAsset.create({
      data: {
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        fileName: stored.fileName,
        originalName: file!.originalname.slice(0, 255),
        mimeType: file!.mimetype,
        kind: validated.kind,
        sizeBytes: file!.size,
        width: validated.width,
        height: validated.height,
        altText,
        checksum: validated.checksum,
      },
    });
    void actorId;
    return toMediaAssetDto(asset, [], await publicStorageObjectFor(scope, stored.fileName));
  } catch (error) {
    await removeStoredFile(scope, stored.fileName, actorId);
    throw error;
  }
}

export async function updateMediaAlt(scope: SiteScope, mediaId: string, altText: string) {
  const existing = await getScopedAsset(scope, mediaId);
  const asset = await prisma.mediaAsset.update({
    where: { id: mediaId },
    data: { altText },
  });
  return toMediaAssetDto(asset, undefined, await publicStorageObjectFor(scope, existing.fileName));
}

export async function replaceMedia(
  scope: SiteScope,
  mediaId: string,
  file: Express.Multer.File | undefined,
  actorId?: string | null
) {
  const existing = await getScopedAsset(scope, mediaId);
  const limits = await getEffectiveUploadLimits(scope);
  const validated = validateFile(file, limits.mediaMaxUploadMb);

  if (validated.kind !== existing.kind) {
    throw new AppError(
      400,
      "REPLACE_KIND_MISMATCH",
      "El archivo de reemplazo debe ser del mismo tipo (imagen o documento)"
    );
  }

  const stored = await writeStoredFile(scope, file!.buffer, validated.ext, { contentType: file!.mimetype, originalName: file!.originalname });

  let asset;
  try {
    asset = await prisma.mediaAsset.update({
      where: { id: existing.id },
      data: {
        fileName: stored.fileName,
        originalName: file!.originalname.slice(0, 255),
        mimeType: file!.mimetype,
        sizeBytes: file!.size,
        width: validated.width,
        height: validated.height,
        checksum: validated.checksum,
      },
    });
  } catch (error) {
    await removeStoredFile(scope, stored.fileName, actorId);
    throw error;
  }

  // El reemplazo ya está persistido y apuntando al archivo nuevo. La limpieza del
  // archivo anterior no debe revertir el reemplazo; si falla queda un job recuperable.
  const cleanup = await removeStoredFile(scope, existing.fileName, actorId, "media_asset_replaced", existing.id);
  const referencesMap = await buildMediaReferencesMap(scope);
  return {
    ...toMediaAssetDto(asset, referencesMap.get(asset.id) ?? [], await publicStorageObjectFor(scope, stored.fileName)),
    ...(cleanup.cleanupPending ? { storageCleanupPending: true, storageCleanupMessage: cleanup.message } : {}),
  };
}

export async function deleteMedia(scope: SiteScope, mediaId: string, actorId?: string | null) {
  const asset = await getScopedAsset(scope, mediaId);
  const referencesMap = await buildMediaReferencesMap(scope);
  const references = referencesMap.get(asset.id) ?? [];

  if (references.length > 0) {
    throw new AppError(
      409,
      "MEDIA_IN_USE",
      "El archivo está en uso por secciones o identidad visual y no puede eliminarse"
    );
  }

  const result = await deleteStoredResource({
    scope,
    entityType: "media_asset",
    entityId: asset.id,
    visibility: "public",
    objectKey: `${asset.tenantId}/${asset.siteId}/${asset.fileName}`,
    requestedById: actorId ?? null,
    metadata: { originalName: asset.originalName, fileName: asset.fileName },
  });
  return { id: asset.id, deletionJobId: result.jobId };
}
