import { describe, expect, it } from "vitest";
import { AppError } from "../src/middleware/errorHandler.js";
import { resolveTenantId } from "../src/middleware/tenantScope.js";

describe("resolveTenantId (aislamiento multicliente)", () => {
  it("exige tenant explícito al superadministrador", () => {
    expect(() =>
      resolveTenantId({ role: "SUPER_ADMIN", tenantId: null })
    ).toThrow(AppError);
  });

  it("permite al superadministrador operar sobre cualquier tenant indicado", () => {
    expect(
      resolveTenantId({ role: "SUPER_ADMIN", tenantId: null }, "tenant-pao")
    ).toBe("tenant-pao");
  });

  it("fuerza el tenant propio del administrador de cliente", () => {
    expect(
      resolveTenantId({ role: "CLIENT_ADMIN", tenantId: "tenant-pao" })
    ).toBe("tenant-pao");
  });

  it("bloquea al administrador de cliente cuando intenta acceder a otro tenant", () => {
    try {
      resolveTenantId(
        { role: "CLIENT_ADMIN", tenantId: "tenant-pao" },
        "tenant-otro"
      );
      throw new Error("debía lanzar error");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).status).toBe(403);
      expect((error as AppError).code).toBe("FORBIDDEN_TENANT");
    }
  });

  it("bloquea usuarios de cliente sin tenant asignado", () => {
    expect(() =>
      resolveTenantId({ role: "CLIENT_ADMIN", tenantId: null })
    ).toThrow(AppError);
  });
});
