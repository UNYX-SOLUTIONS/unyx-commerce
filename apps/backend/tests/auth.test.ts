import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../src/config/env.js", () => ({
  env: { JWT_SECRET: "test-secret-for-unyx-commerce-very-long-enough" },
}));

vi.mock("../src/config/prisma.js", () => {
  const prisma = { user: { findUnique: vi.fn() } };
  return { prisma };
});

import { requireAuth, requireRole, signToken } from "../src/middleware/auth.js";
import { prisma } from "../src/config/prisma.js";

function mockRes() {
  const res: Record<string, unknown> = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe("requireAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rechaza peticiones sin token", async () => {
    const req = { headers: {} };
    const res = mockRes();
    const next = vi.fn();

    await requireAuth(req as never, res as never, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rechaza tokens inválidos", async () => {
    const req = { headers: { authorization: "Bearer token-falso" } };
    const res = mockRes();
    const next = vi.fn();

    await requireAuth(req as never, res as never, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rechaza usuarios inactivos", async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      email: "admin@pao-barzallo.demo",
      name: "Admin",
      role: "CLIENT_ADMIN",
      tenantId: "tenant-1",
      tenant: { id: "tenant-1", name: "Pao Barzallo", slug: "pao-barzallo" },
      passwordHash: "hash",
      active: false,
    });
    const token = signToken({
      id: "user-1",
      email: "admin@pao-barzallo.demo",
      role: "CLIENT_ADMIN",
      tenantId: "tenant-1",
    });
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = mockRes();
    const next = vi.fn();

    await requireAuth(req as never, res as never, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("adjunta el usuario y su tenant sin exponer el hash", async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      email: "admin@pao-barzallo.demo",
      name: "Admin",
      role: "CLIENT_ADMIN",
      tenantId: "tenant-1",
      tenant: { id: "tenant-1", name: "Pao Barzallo", slug: "pao-barzallo" },
      passwordHash: "hash-secreto",
      active: true,
    });
    const token = signToken({
      id: "user-1",
      email: "admin@pao-barzallo.demo",
      role: "CLIENT_ADMIN",
      tenantId: "tenant-1",
    });
    const req: Record<string, unknown> = {
      headers: { authorization: `Bearer ${token}` },
    };
    const res = mockRes();
    const next = vi.fn();

    await requireAuth(req as never, res as never, next);

    expect(next).toHaveBeenCalled();
    expect(req.user).toEqual({
      id: "user-1",
      email: "admin@pao-barzallo.demo",
      name: "Admin",
      role: "CLIENT_ADMIN",
      tenantId: "tenant-1",
      tenant: { id: "tenant-1", name: "Pao Barzallo", slug: "pao-barzallo" },
    });
    expect((req.user as Record<string, unknown>).passwordHash).toBeUndefined();
  });
});

describe("requireRole", () => {
  it("permite el acceso con el rol requerido", () => {
    const middleware = requireRole("SUPER_ADMIN");
    const req = { user: { role: "SUPER_ADMIN" } };
    const res = mockRes();
    const next = vi.fn();

    middleware(req as never, res as never, next);

    expect(next).toHaveBeenCalled();
  });

  it("deniega el acceso con un rol distinto", () => {
    const middleware = requireRole("SUPER_ADMIN");
    const req = { user: { role: "CLIENT_ADMIN" } };
    const res = mockRes();
    const next = vi.fn();

    middleware(req as never, res as never, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
