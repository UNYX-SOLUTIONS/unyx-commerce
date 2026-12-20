import { createHash, randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MediaAsset, MediaKind, Prisma } from "@prisma/client";
import { imageSize } from "image-size";
import type { HeroBlockInput, MediaQueryInput } from "@unyx-commerce/shared-schemas";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { getUploadRoot } from "../../config/uploads.js";
import { AppError } from "../../middleware/errorHandler.js";
import { BLOCK_REGISTRY } from "./blocks.js";
import type { SiteScope } from "./scope.js";
import type { MediaReference } from "@unyx-commerce/shared-types";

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

function validateFile(file: Express.Multer.File | undefined): ValidatedUpload {
  if (!file) {
    throw new AppError(400, "FILE_REQUIRED", "Debe adjuntar un archivo");
  }
  if (!file.buffer?.length) {
    throw new AppError(400, "FILE_EMPTY", "El archivo está vacío");
  }
  if (file.size > env.MAX_UPLOAD_MB * 1024 * 1024) {
    throw new AppError(
      400,
      "FILE_TOO_LARGE",
      `El archivo supera el máximo permitido de ${env.MAX_UPLOAD_MB} MB`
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

function safeFilePath(tenantId: string, siteId: string, fileName: string): string {
  const root = getUploadRoot();
  const resolved = path.resolve(root, tenantId, siteId, fileName);
  const relative = path.relative(root, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new AppError(400, "INVALID_PATH", "Ruta de archivo inválida");
  }
  return resolved;
}

async function writeStoredFile(
  scope: SiteScope,
  buffer: Buffer,
  ext: string
): Promise<{ fileName: string; fullPath: string }> {
  const fileName = `${randomUUID()}${ext}`;
  const fullPath = safeFilePath(scope.tenantId, scope.siteId, fileName);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buffer, { flag: "wx" });
  return { fileName, fullPath };
}

async function removeStoredFile(
  tenantId: string,
  siteId: string,
  fileName: string
): Promise<void> {
  try {
    await unlink(safeFilePath(tenantId, siteId, fileName));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
}

export function mediaUrl(asset: Pick<MediaAsset, "tenantId" | "siteId" | "fileName">): string {
  return `/api/uploads/${asset.tenantId}/${asset.siteId}/${asset.fileName}`;
}

export function toMediaAssetDto(
  asset: MediaAsset,
  references?: MediaReference[]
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
    ...(references !== undefined ? { references } : {}),
  };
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

  return {
    data: assets.map((asset) =>
      toMediaAssetDto(asset, referencesMap.get(asset.id) ?? [])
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

  return Object.fromEntries(assets.map((asset) => [asset.id, toMediaAssetDto(asset)]));
}

export async function createMedia(
  scope: SiteScope,
  file: Express.Multer.File | undefined,
  altText: string
) {
  const validated = validateFile(file);
  const stored = await writeStoredFile(scope, file!.buffer, validated.ext);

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
    return toMediaAssetDto(asset, []);
  } catch (error) {
    await removeStoredFile(scope.tenantId, scope.siteId, stored.fileName);
    throw error;
  }
}

export async function updateMediaAlt(scope: SiteScope, mediaId: string, altText: string) {
  await getScopedAsset(scope, mediaId);
  const asset = await prisma.mediaAsset.update({
    where: { id: mediaId },
    data: { altText },
  });
  return toMediaAssetDto(asset, undefined);
}

export async function replaceMedia(
  scope: SiteScope,
  mediaId: string,
  file: Express.Multer.File | undefined
) {
  const existing = await getScopedAsset(scope, mediaId);
  const validated = validateFile(file);

  if (validated.kind !== existing.kind) {
    throw new AppError(
      400,
      "REPLACE_KIND_MISMATCH",
      "El archivo de reemplazo debe ser del mismo tipo (imagen o documento)"
    );
  }

  const stored = await writeStoredFile(scope, file!.buffer, validated.ext);

  try {
    const asset = await prisma.mediaAsset.update({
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
    await removeStoredFile(existing.tenantId, existing.siteId, existing.fileName);
    const referencesMap = await buildMediaReferencesMap(scope);
    return toMediaAssetDto(asset, referencesMap.get(asset.id) ?? []);
  } catch (error) {
    await removeStoredFile(scope.tenantId, scope.siteId, stored.fileName);
    throw error;
  }
}

export async function deleteMedia(scope: SiteScope, mediaId: string) {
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

  await prisma.mediaAsset.delete({ where: { id: asset.id } });
  await removeStoredFile(asset.tenantId, asset.siteId, asset.fileName);
  return { id: asset.id };
}
