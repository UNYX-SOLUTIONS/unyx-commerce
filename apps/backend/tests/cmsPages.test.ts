import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => {
  const mock = {
    page: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    pageRevision: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    mediaAsset: { findMany: vi.fn() },
    site: { findFirst: vi.fn(), findUnique: vi.fn() },
    theme: { findUnique: vi.fn() },
    menu: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  };

  mock.$transaction.mockImplementation(async (arg: unknown) => {
    if (typeof arg === "function") {
      return (arg as (tx: typeof mock) => unknown)(mock);
    }
    return Promise.all(arg as Promise<unknown>[]);
  });

  return mock;
});

vi.mock("../src/config/prisma.js", () => ({ prisma: prismaMock }));

import { archivePage, publishPage, savePageDraft } from "../src/modules/cms/pages.service.js";
import { applyStorefrontSeoPolicy, getStorefrontPage } from "../src/modules/storefront/storefront.service.js";
import { AppError } from "../src/middleware/errorHandler.js";

const now = new Date("2026-12-20T12:00:00.000Z");

const scope = {
  tenantId: "tenant-pao",
  siteId: "site-pao",
  site: {
    id: "site-pao",
    name: "Sitio principal",
    slug: "pao-barzallo",
    domain: "pao-barzallo.demo",
    locale: "es-EC",
    timezone: "America/Guayaquil",
    status: "ACTIVE" as const,
    tenantId: "tenant-pao",
    createdAt: now,
    updatedAt: now,
  },
};

function heroBlocks(headline: string, desktopImageId: string | null = null) {
  return [
    {
      id: "hero-1",
      type: "hero" as const,
      schemaVersion: 1 as const,
      position: 0,
      visible: true,
      props: {
        headline,
        description: "Descripción",
        desktopImageId,
        mobileImageId: null,
        focalPoint: { x: 0.4, y: 0.45 },
        imageFit: "cover" as const,
        decorativeStar: true,
        cta: { label: "Agenda ya", target: { type: "section" as const, sectionKey: "asesorias" } },
        backgroundColor: "#390c0e",
        gradient: { enabled: true, from: "#390c0e", to: "#282322", angle: 135 },
      },
    },
  ];
}

function makeRevision(id: string, version: number, headline = "Pao Barzallo.") {
  return {
    id,
    pageId: "page-1",
    tenantId: "tenant-pao",
    siteId: "site-pao",
    version,
    schemaVersion: 1,
    title: "Inicio",
    blocks: heroBlocks(headline),
    createdById: "user-1",
    createdAt: now,
    createdBy: { id: "user-1", name: "Admin" },
  };
}

function makePage(options: {
  draft: ReturnType<typeof makeRevision>;
  published: ReturnType<typeof makeRevision> | null;
  status?: "DRAFT" | "PUBLISHED" | "ARCHIVED";
}) {
  const status = options.status ?? "PUBLISHED";
  return {
    id: "page-1",
    tenantId: "tenant-pao",
    siteId: "site-pao",
    title: options.draft.title,
    slug: "inicio",
    status,
    draftRevisionId: options.draft.id,
    publishedRevisionId: options.published?.id ?? null,
    publishedAt: status === "PUBLISHED" ? now : null,
    archivedAt: status === "ARCHIVED" ? now : null,
    createdAt: now,
    updatedAt: now,
    draftRevision: options.draft,
    publishedRevision: options.published,
    revisions: [
      options.draft,
      ...(options.published && options.published.id !== options.draft.id
        ? [options.published]
        : []),
    ],
  };
}

describe("ciclo editorial CMS: borradores y publicación", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.mediaAsset.findMany.mockResolvedValue([]);
    prismaMock.pageRevision.create.mockImplementation(async ({ data }: { data: { version: number; title: string; blocks: unknown } }) => ({
      ...makeRevision("rev-new", data.version, (data.blocks as ReturnType<typeof heroBlocks>)[0]?.props.headline),
      title: data.title,
      blocks: data.blocks,
    }));
  });

  it("guardar borrador crea nueva revisión sin modificar la revisión publicada", async () => {
    const rev1 = makeRevision("rev-1", 1, "Original");
    const rev2 = makeRevision("rev-2", 2, "Actualizado");
    prismaMock.page.findFirst.mockResolvedValue(makePage({ draft: rev1, published: rev1 }));
    prismaMock.pageRevision.findFirst.mockResolvedValue({ version: 1 });
    prismaMock.page.update.mockResolvedValue(makePage({ draft: rev2, published: rev1 }));

    const result = await savePageDraft(scope, "user-1", "page-1", {
      title: "Inicio",
      blocks: heroBlocks("Actualizado"),
    });

    expect(prismaMock.pageRevision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          version: 2,
          tenantId: "tenant-pao",
          siteId: "site-pao",
          createdById: "user-1",
        }),
      })
    );
    expect(prismaMock.page.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ draftRevisionId: "rev-new" }),
      })
    );
    expect(prismaMock.page.update.mock.calls[0]?.[0]?.data.publishedRevisionId).toBeUndefined();
    expect(result.hasUnpublishedChanges).toBe(true);
    expect(result.draftRevision.version).toBe(2);
    expect(result.publishedRevision?.version).toBe(1);
    expect(result.publishedRevision?.blocks[0]?.props.headline).toBe("Original");
  });

  it("publicar un borrador existente reutiliza su revisión sin duplicarla", async () => {
    const rev1 = makeRevision("rev-1", 1, "Original");
    const rev2 = makeRevision("rev-2", 2, "Actualizado");
    const pageWithDraft = makePage({ draft: rev2, published: rev1 });
    prismaMock.page.findFirst.mockResolvedValue(pageWithDraft);
    prismaMock.pageRevision.findFirst.mockResolvedValue({ version: 2 });
    prismaMock.page.update.mockResolvedValue(makePage({ draft: rev2, published: rev2 }));

    const result = await publishPage(scope, "user-1", "page-1", {
      expectedDraftRevisionId: "rev-2",
    });

    expect(prismaMock.pageRevision.create).not.toHaveBeenCalled();
    expect(prismaMock.page.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "PUBLISHED",
          draftRevisionId: "rev-2",
          publishedRevisionId: "rev-2",
          archivedAt: null,
        }),
      })
    );
    expect(prismaMock.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: "Serializable" })
    );
    expect(result.publishedRevision?.id).toBe("rev-2");
    expect(result.hasUnpublishedChanges).toBe(false);
  });

  it("publicar directamente con cambios locales crea y publica la revisión en una transacción", async () => {
    const rev1 = makeRevision("rev-1", 1, "Original");
    const pageWithDraft = makePage({ draft: rev1, published: rev1 });
    const rev2 = makeRevision("rev-2", 2, "Publicado directo");
    prismaMock.page.findFirst.mockResolvedValue(pageWithDraft);
    prismaMock.pageRevision.findFirst.mockResolvedValue({ version: 1 });
    prismaMock.pageRevision.create.mockResolvedValueOnce(rev2);
    prismaMock.page.update.mockResolvedValueOnce(makePage({ draft: rev2, published: rev2 }));

    const result = await publishPage(scope, "user-1", "page-1", {
      title: "Inicio actualizado",
      blocks: heroBlocks("Publicado directo"),
      expectedDraftRevisionId: "rev-1",
    });

    expect(prismaMock.pageRevision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          version: 2,
          title: "Inicio actualizado",
          createdById: "user-1",
          tenantId: "tenant-pao",
          siteId: "site-pao",
        }),
      })
    );
    expect(prismaMock.page.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "PUBLISHED",
          draftRevisionId: "rev-2",
          publishedRevisionId: "rev-2",
          title: "Inicio actualizado",
          archivedAt: null,
        }),
      })
    );
    expect(result.publishedRevision?.version).toBe(2);
    expect(result.draftRevision.id).toBe("rev-2");
    expect(result.hasUnpublishedChanges).toBe(false);
  });

  it("si el contenido enviado ya coincide con el borrador guardado reutiliza la revisión", async () => {
    const rev1 = makeRevision("rev-1", 1, "Mismo contenido");
    const draftPage = makePage({ draft: rev1, published: null, status: "DRAFT" });
    prismaMock.page.findFirst.mockResolvedValue(draftPage);
    prismaMock.page.update.mockResolvedValueOnce(makePage({ draft: rev1, published: rev1 }));

    const result = await publishPage(scope, "user-1", "page-1", {
      title: "Inicio",
      blocks: heroBlocks("Mismo contenido"),
      expectedDraftRevisionId: "rev-1",
    });

    expect(prismaMock.pageRevision.create).not.toHaveBeenCalled();
    expect(prismaMock.page.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          draftRevisionId: "rev-1",
          publishedRevisionId: "rev-1",
          status: "PUBLISHED",
        }),
      })
    );
    expect(result.publishedRevision?.id).toBe("rev-1");
  });

  it("rechaza la publicación con conflicto de versión sin crear revisiones ni modificar la página", async () => {
    const rev1 = makeRevision("rev-1", 1, "Original");
    const rev2 = makeRevision("rev-2", 2, "Otro admin");
    const freshPage = makePage({ draft: rev2, published: rev1 });
    prismaMock.page.findFirst
      .mockResolvedValueOnce(makePage({ draft: rev1, published: rev1 }))
      .mockResolvedValueOnce(freshPage);

    await expect(
      publishPage(scope, "user-1", "page-1", {
        title: "Inicio",
        blocks: heroBlocks("Mío"),
        expectedDraftRevisionId: "rev-1",
      })
    ).rejects.toMatchObject({ status: 409, code: "PAGE_VERSION_CONFLICT" });

    expect(prismaMock.pageRevision.create).not.toHaveBeenCalled();
    expect(prismaMock.page.update).not.toHaveBeenCalled();
  });

  it("rechaza referencias inválidas al publicar directamente sin modificar la revisión pública", async () => {
    const rev1 = makeRevision("rev-1", 1, "Original");
    prismaMock.page.findFirst.mockResolvedValue(makePage({ draft: rev1, published: rev1 }));
    prismaMock.mediaAsset.findMany.mockResolvedValue([]);

    await expect(
      publishPage(scope, "user-1", "page-1", {
        blocks: heroBlocks("Con imagen inválida", "media-ajena"),
        expectedDraftRevisionId: "rev-1",
      })
    ).rejects.toMatchObject({ status: 400, code: "INVALID_MEDIA_REFERENCE" });

    expect(prismaMock.pageRevision.create).not.toHaveBeenCalled();
    expect(prismaMock.page.update).not.toHaveBeenCalled();
  });

  it("publicar dos veces la misma revisión publicada es idempotente", async () => {
    const rev1 = makeRevision("rev-1", 1, "Original");
    const page = makePage({ draft: rev1, published: rev1 });
    prismaMock.page.findFirst.mockResolvedValue(page);

    const result = await publishPage(scope, "user-1", "page-1", {
      expectedDraftRevisionId: "rev-1",
    });

    expect(prismaMock.pageRevision.create).not.toHaveBeenCalled();
    expect(prismaMock.page.update).not.toHaveBeenCalled();
    expect(result.publishedRevision?.id).toBe("rev-1");
    expect(result.hasUnpublishedChanges).toBe(false);
  });

  it("guardar borrador rechaza conflictos si otro administrador cambió el borrador", async () => {
    const rev1 = makeRevision("rev-1", 1, "Original");
    const rev2 = makeRevision("rev-2", 2, "Otro admin");
    prismaMock.page.findFirst
      .mockResolvedValueOnce(makePage({ draft: rev1, published: rev1 }))
      .mockResolvedValueOnce(makePage({ draft: rev2, published: rev1 }));

    await expect(
      savePageDraft(scope, "user-1", "page-1", {
        title: "Inicio",
        blocks: heroBlocks("Mío"),
        expectedDraftRevisionId: "rev-1",
      })
    ).rejects.toMatchObject({ status: 409, code: "PAGE_VERSION_CONFLICT" });

    expect(prismaMock.pageRevision.create).not.toHaveBeenCalled();
    expect(prismaMock.page.update).not.toHaveBeenCalled();
  });

  it("rechaza referencias a imágenes de otro sitio antes de guardar borrador", async () => {
    const rev1 = makeRevision("rev-1", 1);
    prismaMock.page.findFirst.mockResolvedValue(makePage({ draft: rev1, published: rev1 }));
    prismaMock.mediaAsset.findMany.mockResolvedValue([]);

    await expect(
      savePageDraft(scope, "user-1", "page-1", {
        blocks: heroBlocks("Con imagen", "media-de-otro-cliente"),
      })
    ).rejects.toMatchObject({ status: 400, code: "INVALID_MEDIA_REFERENCE" });

    expect(prismaMock.pageRevision.create).not.toHaveBeenCalled();
  });

  it("no permite editar ni publicar páginas archivadas", async () => {
    const rev1 = makeRevision("rev-1", 1);
    prismaMock.page.findFirst.mockResolvedValue(
      makePage({ draft: rev1, published: rev1, status: "ARCHIVED" })
    );

    await expect(
      savePageDraft(scope, "user-1", "page-1", { blocks: heroBlocks("Nuevo") })
    ).rejects.toMatchObject({ status: 409, code: "PAGE_ARCHIVED" });

    await expect(publishPage(scope, "user-1", "page-1")).rejects.toMatchObject({
      status: 409,
      code: "PAGE_ARCHIVED",
    });

    await expect(archivePage(scope, "page-1")).resolves.toMatchObject({
      page: expect.objectContaining({ status: "ARCHIVED" }),
    });
  });
});

describe("storefront público", () => {
  it("solo expone páginas publicadas y no borradores", async () => {
    prismaMock.site.findFirst.mockResolvedValue(scope.site);
    prismaMock.theme.findUnique.mockResolvedValue(null);
    prismaMock.page.findFirst.mockResolvedValue(null);

    await expect(getStorefrontPage("pao-barzallo", "inicio")).rejects.toBeInstanceOf(AppError);
    expect(prismaMock.page.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "PUBLISHED", slug: "inicio" }),
      })
    );
  });

  it("devuelve la revisión publicada con sus bloques y recursos", async () => {
    prismaMock.site.findFirst.mockResolvedValue(scope.site);
    prismaMock.theme.findUnique.mockResolvedValue(null);
    prismaMock.page.findFirst.mockResolvedValue({
      id: "page-1",
      title: "Inicio",
      slug: "inicio",
      publishedAt: now,
      publishedRevision: {
        version: 2,
        schemaVersion: 1,
        title: "Inicio publicado",
        blocks: heroBlocks("Publicado"),
        createdAt: now,
      },
    });

    const result = await getStorefrontPage("pao-barzallo", "inicio");
    expect(result.page.revision.version).toBe(2);
    expect(result.page.title).toBe("Inicio publicado");
    expect(result.page.revision.blocks[0]?.props.headline).toBe("Publicado");
  });

  it("excluye las secciones ocultas y ordena por posición en el storefront", async () => {
    prismaMock.site.findFirst.mockResolvedValue(scope.site);
    prismaMock.theme.findUnique.mockResolvedValue(null);
    const hidden = {
      ...heroBlocks("Oculta")[0]!,
      id: "hero-hidden",
      position: 0,
      visible: false,
    };
    const visible = {
      ...heroBlocks("Visible")[0]!,
      id: "hero-visible",
      position: 1,
      visible: true,
    };
    prismaMock.page.findFirst.mockResolvedValue({
      id: "page-1",
      title: "Inicio",
      slug: "inicio",
      publishedAt: now,
      publishedRevision: {
        version: 2,
        schemaVersion: 1,
        title: "Inicio publicado",
        blocks: [visible, hidden],
        createdAt: now,
      },
    });

    const result = await getStorefrontPage("pao-barzallo", "inicio");
    expect(result.page.revision.blocks).toHaveLength(1);
    expect(result.page.revision.blocks[0]?.id).toBe("hero-visible");
    expect(result.page.revision.blocks[0]?.props.headline).toBe("Visible");
  });
});

describe("INC-20 — política SEO por ambiente", () => {
  it("en ambientes no productivos fuerza indexable=false aunque el CMS publique indexable=true", () => {
    const payload = {
      site: { id: "site-pao" },
      globals: { seo: { title: "Pao", canonicalUrl: "https://www.paobarzallo.com", indexable: true } },
      page: { seo: { title: "Shop", canonicalUrl: "https://www.paobarzallo.com/shop", indexable: true } },
    };
    const dev = applyStorefrontSeoPolicy(payload, "staging");
    expect(dev.globals.seo).toMatchObject({ indexable: false, canonicalUrl: "https://www.paobarzallo.com", title: "Pao" });
    expect(dev.page.seo).toMatchObject({ indexable: false, canonicalUrl: "https://www.paobarzallo.com/shop" });
    const pageDev = applyStorefrontSeoPolicy({ page: { seo: null } }, "development");
    expect(pageDev.page.seo).toEqual({ indexable: false });
  });

  it("en producción respeta la configuración SEO publicada (indexable true/false)", () => {
    const indexable = applyStorefrontSeoPolicy({ globals: { seo: { indexable: true, canonicalUrl: "https://www.paobarzallo.com" } } }, "production");
    expect(indexable.globals.seo).toMatchObject({ indexable: true, canonicalUrl: "https://www.paobarzallo.com" });
    const noindex = applyStorefrontSeoPolicy({ page: { seo: { indexable: false, title: "Legal" } } }, "production");
    expect(noindex.page.seo).toEqual({ indexable: false, title: "Legal" });
  });
});
