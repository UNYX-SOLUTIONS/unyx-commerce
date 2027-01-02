import { Prisma } from "@prisma/client";
import {
  footerGlobalSchema,
  headerGlobalSchema,
  seoSchema,
  type FooterGlobalInput,
  type HeaderGlobalInput,
  type SeoInput,
} from "@unyx-commerce/shared-schemas";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { SiteScope } from "./scope.js";

export type GlobalKey = "HEADER" | "FOOTER" | "SEO";

export const GLOBAL_DEFAULTS: {
  HEADER: HeaderGlobalInput;
  FOOTER: FooterGlobalInput;
  SEO: SeoInput;
} = {
  HEADER: { brandText: "Pao Barzallo.", logoMediaId: null, showAccount: true, showCart: true, showMenuButton: true },
  FOOTER: {
    brandTagline: "Viajes, negocios y una vida llena de posibilidades.",
    contactEmail: "info@paobarzallo.com",
    instagramUrl: "https://www.instagram.com/paobazallomerino/",
    tiktokUrl: "https://www.tiktok.com/@paobarzallomerino",
    exploreTitle: "Explorar",
    connectTitle: "Conectar",
    signatureText: "Pao Barzallo.",
    copyrightText: "© 2026 Pao Barzallo. Todos los derechos reservados",
    legalLinks: [
      { label: "Políticas de privacidad", href: "/politica-de-privacidad" },
      { label: "Términos y condiciones", href: "/terminos-y-condiciones" },
    ],
    developerName: "UNYX SOLUTIONS",
    developerUrl: "https://www.unyxsolutions.com/",
    showDeveloperCredit: true,
  },
  SEO: { title: "Pao Barzallo", description: "Viajes, negocios y una vida llena de posibilidades.", ogImageMediaId: null, canonicalUrl: "https://www.paobarzallo.com", indexable: true },
};

const globalInclude = {
  draftRevision: { include: { createdBy: { select: { id: true, name: true } } } },
  publishedRevision: { include: { createdBy: { select: { id: true, name: true } } } },
  revisions: { orderBy: { version: "desc" as const }, include: { createdBy: { select: { id: true, name: true } } } },
} satisfies Prisma.GlobalContentInclude;
type GlobalRecord = Prisma.GlobalContentGetPayload<{ include: typeof globalInclude }>;

export function parseGlobalData(key: GlobalKey, data: unknown) {
  if (key === "HEADER") return headerGlobalSchema.parse(data);
  if (key === "FOOTER") return footerGlobalSchema.parse(data);
  return seoSchema.parse(data);
}

async function ensureGlobal(scope: SiteScope, key: GlobalKey): Promise<GlobalRecord> {
  const existing = await prisma.globalContent.findUnique({
    where: { siteId_key: { siteId: scope.siteId, key } },
    include: globalInclude,
  });
  if (existing) {
    if (existing.tenantId !== scope.tenantId) {
      throw new AppError(403, "FORBIDDEN_TENANT", "El contenido global no pertenece al cliente indicado");
    }
    return existing;
  }
  return prisma.$transaction(async (tx) => {
    const created = await tx.globalContent.create({
      data: { tenantId: scope.tenantId, siteId: scope.siteId, key },
    });
    const revision = await tx.globalContentRevision.create({
      data: {
        globalContentId: created.id,
        tenantId: scope.tenantId,
        siteId: scope.siteId,
        version: 1,
        data: GLOBAL_DEFAULTS[key] as unknown as Prisma.InputJsonValue,
      },
    });
    return tx.globalContent.update({
      where: { id: created.id },
      data: { draftRevisionId: revision.id },
      include: globalInclude,
    });
  });
}

function serialize(record: GlobalRecord) {
  return {
    key: record.key as GlobalKey,
    draft: record.draftRevision?.data ?? GLOBAL_DEFAULTS[record.key as GlobalKey],
    published: record.publishedRevision?.data ?? null,
    hasUnpublishedChanges: Boolean(record.draftRevisionId && record.draftRevisionId !== record.publishedRevisionId),
    draftRevisionId: record.draftRevisionId,
    publishedRevisionId: record.publishedRevisionId,
    revisions: record.revisions.map((revision) => ({
      id: revision.id,
      version: revision.version,
      isDraft: revision.id === record.draftRevisionId,
      isPublished: revision.id === record.publishedRevisionId,
      createdAt: revision.createdAt.toISOString(),
      createdByName: revision.createdBy?.name ?? null,
    })),
  };
}

export async function listGlobals(scope: SiteScope) {
  const keys: GlobalKey[] = ["HEADER", "FOOTER", "SEO"];
  const results = [];
  for (const key of keys) results.push(serialize(await ensureGlobal(scope, key)));
  return results;
}

export async function getGlobal(scope: SiteScope, key: GlobalKey) {
  return serialize(await ensureGlobal(scope, key));
}

export async function saveGlobalDraft(
  scope: SiteScope,
  actorId: string,
  key: GlobalKey,
  rawData: unknown,
  expectedDraftRevisionId?: string
) {
  const data = parseGlobalData(key, rawData);
  await ensureGlobal(scope, key);
  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        const fresh = await tx.globalContent.findUnique({
          where: { siteId_key: { siteId: scope.siteId, key } },
        });
        if (!fresh) throw new AppError(404, "GLOBAL_NOT_FOUND", "Contenido global no encontrado");
        if (expectedDraftRevisionId && fresh.draftRevisionId !== expectedDraftRevisionId) {
          throw new AppError(409, "PAGE_VERSION_CONFLICT", "El contenido fue modificado por otro usuario. Recarga e intenta nuevamente.");
        }
        const latest = await tx.globalContentRevision.findFirst({
          where: { globalContentId: fresh.id },
          orderBy: { version: "desc" },
          select: { version: true },
        });
        const revision = await tx.globalContentRevision.create({
          data: {
            globalContentId: fresh.id,
            tenantId: scope.tenantId,
            siteId: scope.siteId,
            version: (latest?.version ?? 0) + 1,
            data: data as unknown as Prisma.InputJsonValue,
            createdById: actorId,
          },
        });
        return tx.globalContent.update({
          where: { id: fresh.id },
          data: { draftRevisionId: revision.id },
          include: globalInclude,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
    return serialize(updated);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (typeof error === "object" && error && "code" in error && ["P2002", "P2034"].includes(String(error.code))) {
      throw new AppError(409, "PAGE_VERSION_CONFLICT", "Conflicto de edición concurrente");
    }
    throw error;
  }
}

export async function publishGlobal(
  scope: SiteScope,
  actorId: string,
  key: GlobalKey,
  data?: unknown,
  expectedDraftRevisionId?: string
) {
  if (data !== undefined) {
    const parsed = parseGlobalData(key, data);
    const current = await ensureGlobal(scope, key);
    if (!(current.draftRevisionId && current.revisions.find((r) => r.id === current.draftRevisionId && JSON.stringify(r.data) === JSON.stringify(parsed)))) {
      await saveGlobalDraft(scope, actorId, key, parsed, expectedDraftRevisionId);
    }
  }
  const record = await ensureGlobal(scope, key);
  if (!record.draftRevisionId) throw new AppError(409, "GLOBAL_WITHOUT_DRAFT", "No hay borrador para publicar");
  if (record.publishedRevisionId === record.draftRevisionId) return serialize(record);
  const updated = await prisma.globalContent.update({
    where: { id: record.id },
    data: { publishedRevisionId: record.draftRevisionId },
    include: globalInclude,
  });
  return serialize(updated);
}

export async function restoreGlobalRevision(scope: SiteScope, actorId: string, key: GlobalKey, revisionId: string) {
  const record = await ensureGlobal(scope, key);
  const source = record.revisions.find((r) => r.id === revisionId);
  if (!source) throw new AppError(404, "REVISION_NOT_FOUND", "Revisión no encontrada");
  const parsed = parseGlobalData(key, source.data);
  return saveGlobalDraft(scope, actorId, key, parsed);
}

export async function getStorefrontGlobals(scope: SiteScope) {
  const rows = await prisma.globalContent.findMany({
    where: { tenantId: scope.tenantId, siteId: scope.siteId },
    include: { publishedRevision: true },
  });
  const byKey = new Map(rows.map((row) => [row.key, row.publishedRevision?.data ?? null]));
  const fallback = (key: GlobalKey) => byKey.get(key) ?? GLOBAL_DEFAULTS[key];
  return {
    header: parseGlobalData("HEADER", fallback("HEADER")),
    footer: parseGlobalData("FOOTER", fallback("FOOTER")),
    seo: parseGlobalData("SEO", fallback("SEO")),
  };
}

