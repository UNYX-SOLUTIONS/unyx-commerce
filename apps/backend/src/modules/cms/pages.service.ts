import { Prisma } from "@prisma/client";
import type {
  CmsBlockInput,
  PageCreateInput,
  PageDraftInput,
  PagePublishInput,
  PageQueryInput,
  PageUpdateMetaInput,
} from "@unyx-commerce/shared-schemas";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "./scope.js";
import { createHeroBlock, extractMediaIds, normalizeBlocks, validateBlockReferences } from "./blocks.js";
import { resolveMediaAssetMap } from "./media.service.js";
import type { PageRevisionDto, PageRevisionSummaryDto, PageStatus } from "@unyx-commerce/shared-types";

const revisionInclude = {
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.PageRevisionInclude;

const pageDetailInclude = {
  draftRevision: { include: revisionInclude },
  publishedRevision: { include: revisionInclude },
  revisions: {
    orderBy: { version: "desc" as const },
    include: revisionInclude,
  },
} satisfies Prisma.PageInclude;

type PageDetailRecord = Prisma.PageGetPayload<{ include: typeof pageDetailInclude }>;

interface RevisionLike {
  id: string;
  pageId: string;
  version: number;
  schemaVersion: number;
  title: string;
  blocks: Prisma.JsonValue;
  createdAt: Date;
  createdBy?: { id: string; name: string } | null;
}

function blocksOfRevision(revision: { blocks: Prisma.JsonValue } | null | undefined): CmsBlockInput[] {
  if (!revision || !Array.isArray(revision.blocks)) return [];
  return revision.blocks as unknown as CmsBlockInput[];
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

const VERSION_CONFLICT_MESSAGE =
  "La página fue modificada por otro usuario. Recarga el editor e intenta nuevamente.";

function versionConflictError(): AppError {
  return new AppError(409, "PAGE_VERSION_CONFLICT", VERSION_CONFLICT_MESSAGE);
}

function isPrismaVersionConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === "P2002" || code === "P2034";
}

const serializableTransaction = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
} as const;

function toRevisionDto(revision: RevisionLike): PageRevisionDto {
  return {
    id: revision.id,
    pageId: revision.pageId,
    version: revision.version,
    schemaVersion: revision.schemaVersion,
    title: revision.title,
    blocks: blocksOfRevision(revision),
    createdAt: revision.createdAt.toISOString(),
    createdByName: revision.createdBy?.name ?? null,
  };
}

function summaryOfPage(page: PageDetailRecord) {
  const hasUnpublishedChanges = page.draftRevisionId !== page.publishedRevisionId;
  const sectionsCount = blocksOfRevision(page.draftRevision).length;

  return {
    id: page.id,
    title: page.title,
    slug: page.slug,
    path: `/${page.slug}`,
    status: page.status as PageStatus,
    publishedAt: page.publishedAt ? page.publishedAt.toISOString() : null,
    archivedAt: page.archivedAt ? page.archivedAt.toISOString() : null,
    updatedAt: page.updatedAt.toISOString(),
    hasUnpublishedChanges,
    sectionsCount,
  };
}

async function toPageDetail(scope: SiteScope, page: PageDetailRecord) {
  if (!page.draftRevision) {
    throw new AppError(409, "PAGE_WITHOUT_DRAFT", "La página no tiene una revisión de borrador");
  }

  const mediaIds = [
    ...extractMediaIds(blocksOfRevision(page.draftRevision)),
    ...extractMediaIds(blocksOfRevision(page.publishedRevision)),
  ];
  const assets = await resolveMediaAssetMap(scope, mediaIds);

  const revisions: PageRevisionSummaryDto[] = page.revisions.map((revision) => ({
    id: revision.id,
    version: revision.version,
    title: revision.title,
    createdAt: revision.createdAt.toISOString(),
    createdByName: revision.createdBy?.name ?? null,
    isDraft: revision.id === page.draftRevisionId,
    isPublished: revision.id === page.publishedRevisionId,
  }));

  return {
    page: summaryOfPage(page),
    draftRevision: toRevisionDto(page.draftRevision),
    publishedRevision: page.publishedRevision ? toRevisionDto(page.publishedRevision) : null,
    hasUnpublishedChanges: page.draftRevisionId !== page.publishedRevisionId,
    revisions,
    assets,
  };
}

async function getScopedPage(scope: SiteScope, pageId: string): Promise<PageDetailRecord> {
  const page = await prisma.page.findFirst({
    where: { id: pageId, tenantId: scope.tenantId, siteId: scope.siteId },
    include: pageDetailInclude,
  });
  if (!page) {
    throw new AppError(404, "PAGE_NOT_FOUND", "Página no encontrada");
  }
  return page;
}

export async function listPages(scope: SiteScope, query: PageQueryInput) {
  const where: Prisma.PageWhereInput = {
    tenantId: scope.tenantId,
    siteId: scope.siteId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: "insensitive" } },
            { slug: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const pages = await prisma.page.findMany({
    where,
    include: {
      draftRevision: { select: { blocks: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return {
    data: pages.map((page) => ({
      id: page.id,
      title: page.title,
      slug: page.slug,
      path: `/${page.slug}`,
      status: page.status as PageStatus,
      publishedAt: page.publishedAt ? page.publishedAt.toISOString() : null,
      archivedAt: page.archivedAt ? page.archivedAt.toISOString() : null,
      updatedAt: page.updatedAt.toISOString(),
      hasUnpublishedChanges: page.draftRevisionId !== page.publishedRevisionId,
      sectionsCount: blocksOfRevision(page.draftRevision).length,
    })),
  };
}

export async function getPageDetail(scope: SiteScope, pageId: string) {
  const page = await getScopedPage(scope, pageId);
  return toPageDetail(scope, page);
}

export async function createPage(
  scope: SiteScope,
  actorId: string,
  input: PageCreateInput
) {
  const existing = await prisma.page.findUnique({
    where: { siteId_slug: { siteId: scope.siteId, slug: input.slug } },
  });
  if (existing) {
    throw new AppError(409, "PAGE_SLUG_EXISTS", "Ya existe una página con ese slug en este sitio");
  }

  const blocks: CmsBlockInput[] =
    input.template === "hero" ? [createHeroBlock(0)] : [];

  const created = await prisma.$transaction(async (tx) => {
    const page = await tx.page.create({
      data: {
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        title: input.title,
        slug: input.slug,
        status: "DRAFT",
      },
    });

    const revision = await tx.pageRevision.create({
      data: {
        pageId: page.id,
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        version: 1,
        schemaVersion: 1,
        title: input.title,
        blocks: blocks as unknown as Prisma.InputJsonValue,
        createdById: actorId,
      },
    });

    return tx.page.update({
      where: { id: page.id },
      data: { draftRevisionId: revision.id },
      include: pageDetailInclude,
    });
  });

  return toPageDetail(scope, created);
}

export async function updatePageSeo(scope: SiteScope, pageId: string, seo: unknown) {
  const page = await getScopedPage(scope, pageId);
  const updated = await prisma.page.update({
    where: { id: page.id },
    data: { seo: seo as Prisma.InputJsonValue },
    include: pageDetailInclude,
  });
  return toPageDetail(scope, updated);
}

export async function updatePageMeta(
  scope: SiteScope,
  pageId: string,
  input: PageUpdateMetaInput
) {
  const page = await getScopedPage(scope, pageId);

  if (input.slug && input.slug !== page.slug) {
    const existing = await prisma.page.findUnique({
      where: { siteId_slug: { siteId: scope.siteId, slug: input.slug } },
    });
    if (existing && existing.id !== page.id) {
      throw new AppError(409, "PAGE_SLUG_EXISTS", "Ya existe una página con ese slug en este sitio");
    }
  }

  const updated = await prisma.page.update({
    where: { id: page.id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
    },
    include: pageDetailInclude,
  });

  return toPageDetail(scope, updated);
}

export async function savePageDraft(
  scope: SiteScope,
  actorId: string,
  pageId: string,
  input: PageDraftInput
) {
  const page = await getScopedPage(scope, pageId);
  if (page.status === "ARCHIVED") {
    throw new AppError(409, "PAGE_ARCHIVED", "No se puede editar una página archivada");
  }

  const blocks = normalizeBlocks(input.blocks);
  await validateBlockReferences(blocks, {
    tenantId: scope.tenantId,
    siteId: scope.siteId,
    pageId,
  });

  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        const fresh = await tx.page.findFirst({
          where: { id: page.id, tenantId: scope.tenantId, siteId: scope.siteId },
          select: { id: true, draftRevisionId: true, title: true, status: true },
        });
        if (!fresh) {
          throw new AppError(404, "PAGE_NOT_FOUND", "Página no encontrada");
        }
        if (fresh.status === "ARCHIVED") {
          throw new AppError(409, "PAGE_ARCHIVED", "No se puede editar una página archivada");
        }
        if (
          input.expectedDraftRevisionId &&
          fresh.draftRevisionId !== input.expectedDraftRevisionId
        ) {
          throw versionConflictError();
        }

        const latest = await tx.pageRevision.findFirst({
          where: { pageId: page.id, tenantId: scope.tenantId, siteId: scope.siteId },
          orderBy: { version: "desc" },
          select: { version: true },
        });

        const nextVersion = (latest?.version ?? 0) + 1;
        const title = input.title ?? fresh.title;

        const revision = await tx.pageRevision.create({
          data: {
            pageId: page.id,
            tenantId: scope.tenantId,
            siteId: scope.siteId,
            version: nextVersion,
            schemaVersion: 1,
            title,
            blocks: blocks as unknown as Prisma.InputJsonValue,
            createdById: actorId,
          },
        });

        return tx.page.update({
          where: { id: page.id },
          data: {
            draftRevisionId: revision.id,
            title,
          },
          include: pageDetailInclude,
        });
      },
      serializableTransaction
    );

    return toPageDetail(scope, updated);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isPrismaVersionConflict(error)) throw versionConflictError();
    throw error;
  }
}

export async function publishPage(
  scope: SiteScope,
  actorId: string,
  pageId: string,
  input: PagePublishInput = {}
) {
  const page = await getScopedPage(scope, pageId);

  if (page.status === "ARCHIVED") {
    throw new AppError(409, "PAGE_ARCHIVED", "No se puede publicar una página archivada");
  }
  if (!page.draftRevisionId || !page.draftRevision) {
    throw new AppError(409, "PAGE_WITHOUT_DRAFT", "La página no tiene una revisión para publicar");
  }

  const payloadBlocks = input.blocks ? normalizeBlocks(input.blocks) : null;
  await validateBlockReferences(
    payloadBlocks ?? normalizeBlocks(blocksOfRevision(page.draftRevision)),
    {
      tenantId: scope.tenantId,
      siteId: scope.siteId,
      pageId,
    }
  );

  try {
    const published = await prisma.$transaction(
      async (tx) => {
        const fresh = await tx.page.findFirst({
          where: { id: page.id, tenantId: scope.tenantId, siteId: scope.siteId },
          include: pageDetailInclude,
        });
        if (!fresh) {
          throw new AppError(404, "PAGE_NOT_FOUND", "Página no encontrada");
        }
        if (fresh.status === "ARCHIVED") {
          throw new AppError(409, "PAGE_ARCHIVED", "No se puede publicar una página archivada");
        }
        if (!fresh.draftRevisionId || !fresh.draftRevision) {
          throw new AppError(
            409,
            "PAGE_WITHOUT_DRAFT",
            "La página no tiene una revisión para publicar"
          );
        }
        if (
          input.expectedDraftRevisionId &&
          fresh.draftRevisionId !== input.expectedDraftRevisionId
        ) {
          throw versionConflictError();
        }

        let revisionId = fresh.draftRevisionId;
        let finalTitle = fresh.title;

        if (payloadBlocks) {
          const desiredTitle = input.title ?? fresh.title;
          const currentDraftBlocks = normalizeBlocks(blocksOfRevision(fresh.draftRevision));
          const sameAsCurrentDraft =
            fresh.draftRevision.title === desiredTitle &&
            stableJson(currentDraftBlocks) === stableJson(payloadBlocks);

          if (!sameAsCurrentDraft) {
            const latest = await tx.pageRevision.findFirst({
              where: { pageId: page.id, tenantId: scope.tenantId, siteId: scope.siteId },
              orderBy: { version: "desc" },
              select: { version: true },
            });

            const revision = await tx.pageRevision.create({
              data: {
                pageId: page.id,
                tenantId: scope.tenantId,
                siteId: scope.siteId,
                version: (latest?.version ?? 0) + 1,
                schemaVersion: 1,
                title: desiredTitle,
                blocks: payloadBlocks as unknown as Prisma.InputJsonValue,
                createdById: actorId,
              },
            });
            revisionId = revision.id;
          }
          finalTitle = desiredTitle;
        }

        const alreadyPublished =
          fresh.status === "PUBLISHED" &&
          fresh.draftRevisionId === revisionId &&
          fresh.publishedRevisionId === revisionId &&
          fresh.title === finalTitle;

        if (alreadyPublished) {
          return fresh;
        }

        return tx.page.update({
          where: { id: fresh.id },
          data: {
            status: "PUBLISHED",
            draftRevisionId: revisionId,
            publishedRevisionId: revisionId,
            title: finalTitle,
            publishedAt: new Date(),
            archivedAt: null,
          },
          include: pageDetailInclude,
        });
      },
      serializableTransaction
    );

    return toPageDetail(scope, published);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isPrismaVersionConflict(error)) throw versionConflictError();
    throw error;
  }
}

export async function archivePage(scope: SiteScope, pageId: string) {
  const page = await getScopedPage(scope, pageId);
  if (page.status === "ARCHIVED") {
    return toPageDetail(scope, page);
  }

  const archived = await prisma.page.update({
    where: { id: page.id },
    data: { status: "ARCHIVED", archivedAt: new Date() },
    include: pageDetailInclude,
  });

  return toPageDetail(scope, archived);
}

export async function restoreRevision(
  scope: SiteScope,
  actorId: string,
  pageId: string,
  revisionId: string
) {
  const page = await getScopedPage(scope, pageId);
  if (page.status === "ARCHIVED") {
    throw new AppError(409, "PAGE_ARCHIVED", "No se puede restaurar una página archivada");
  }

  const source = await prisma.pageRevision.findFirst({
    where: {
      id: revisionId,
      pageId: page.id,
      tenantId: scope.tenantId,
      siteId: scope.siteId,
    },
  });
  if (!source) {
    throw new AppError(404, "REVISION_NOT_FOUND", "Revisión no encontrada");
  }

  const blocks = normalizeBlocks(blocksOfRevision(source));
  await validateBlockReferences(blocks, {
    tenantId: scope.tenantId,
    siteId: scope.siteId,
    pageId,
  });

  const updated = await prisma.$transaction(async (tx) => {
    const latest = await tx.pageRevision.findFirst({
      where: { pageId: page.id, tenantId: scope.tenantId, siteId: scope.siteId },
      orderBy: { version: "desc" },
      select: { version: true },
    });

    const revision = await tx.pageRevision.create({
      data: {
        pageId: page.id,
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        version: (latest?.version ?? 0) + 1,
        schemaVersion: source.schemaVersion,
        title: source.title,
        blocks: blocks as unknown as Prisma.InputJsonValue,
        createdById: actorId,
      },
    });

    return tx.page.update({
      where: { id: page.id },
      data: {
        draftRevisionId: revision.id,
        title: source.title,
      },
      include: pageDetailInclude,
    });
  });

  return toPageDetail(scope, updated);
}

export async function getRevisionDetail(
  scope: SiteScope,
  pageId: string,
  revisionId: string
) {
  const page = await getScopedPage(scope, pageId);
  const revision = await prisma.pageRevision.findFirst({
    where: {
      id: revisionId,
      pageId: page.id,
      tenantId: scope.tenantId,
      siteId: scope.siteId,
    },
    include: revisionInclude,
  });
  if (!revision) {
    throw new AppError(404, "REVISION_NOT_FOUND", "Revisión no encontrada");
  }

  const assets = await resolveMediaAssetMap(scope, extractMediaIds(blocksOfRevision(revision)));
  return { revision: toRevisionDto(revision), assets };
}
