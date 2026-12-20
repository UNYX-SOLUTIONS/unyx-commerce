import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  site: { findUnique: vi.fn() },
}));

vi.mock("../src/config/prisma.js", () => ({ prisma: prismaMock }));

import { resolveSiteScope } from "../src/modules/cms/scope.js";
import { AppError } from "../src/middleware/errorHandler.js";

const baseSite = {
  id: "site-pao",
  name: "Sitio principal",
  slug: "pao-barzallo",
  domain: "pao-barzallo.demo",
  locale: "es-EC",
  timezone: "America/Guayaquil",
  status: "ACTIVE",
  tenantId: "tenant-pao",
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("resolveSiteScope (aislamiento CMS por cliente y sitio)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.site.findUnique.mockResolvedValue(baseSite);
  });

  it("exige siteId", async () => {
    await expect(
      resolveSiteScope({ role: "SUPER_ADMIN", tenantId: null }, {})
    ).rejects.toMatchObject({ status: 400, code: "SITE_REQUIRED" });
  });

  it("permite al administrador de cliente operar sobre su propio sitio", async () => {
    const scope = await resolveSiteScope(
      { role: "CLIENT_ADMIN", tenantId: "tenant-pao" },
      { siteId: "site-pao", tenantId: "tenant-pao" }
    );
    expect(scope).toMatchObject({ tenantId: "tenant-pao", siteId: "site-pao" });
  });

  it("bloquea al administrador de cliente si el sitio pertenece a otro cliente", async () => {
    prismaMock.site.findUnique.mockResolvedValue({ ...baseSite, tenantId: "tenant-otro" });
    try {
      await resolveSiteScope(
        { role: "CLIENT_ADMIN", tenantId: "tenant-pao" },
        { siteId: "site-pao" }
      );
      throw new Error("debía lanzar error");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).status).toBe(403);
      expect((error as AppError).code).toBe("FORBIDDEN_TENANT");
    }
  });

  it("bloquea al administrador de cliente si intenta declarar otro tenant", async () => {
    await expect(
      resolveSiteScope(
        { role: "CLIENT_ADMIN", tenantId: "tenant-pao" },
        { siteId: "site-pao", tenantId: "tenant-otro" }
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_TENANT" });
  });

  it("deriva el tenant del sitio para el superadministrador", async () => {
    const scope = await resolveSiteScope(
      { role: "SUPER_ADMIN", tenantId: null },
      { siteId: "site-pao" }
    );
    expect(scope).toMatchObject({ tenantId: "tenant-pao", siteId: "site-pao" });
  });

  it("rechaza al superadministrador si el tenant indicado no coincide con el sitio", async () => {
    await expect(
      resolveSiteScope(
        { role: "SUPER_ADMIN", tenantId: null },
        { siteId: "site-pao", tenantId: "tenant-otro" }
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_TENANT" });
  });

  it("responde 404 si el sitio no existe", async () => {
    prismaMock.site.findUnique.mockResolvedValue(null);
    await expect(
      resolveSiteScope(
        { role: "SUPER_ADMIN", tenantId: null },
        { siteId: "site-inexistente" }
      )
    ).rejects.toMatchObject({ status: 404, code: "SITE_NOT_FOUND" });
  });
});
