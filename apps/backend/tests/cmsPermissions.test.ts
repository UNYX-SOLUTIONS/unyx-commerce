import { describe, expect, it } from "vitest";
import {
  assertCmsPermission,
  hasCmsPermission,
} from "../src/modules/cms/authorization.js";

describe("permisos CMS por rol", () => {
  it("permite lectura, escritura y publicación a los administradores autorizados", () => {
    expect(hasCmsPermission("SUPER_ADMIN", "cms:read")).toBe(true);
    expect(hasCmsPermission("SUPER_ADMIN", "cms:write")).toBe(true);
    expect(hasCmsPermission("SUPER_ADMIN", "cms:publish")).toBe(true);
    expect(hasCmsPermission("CLIENT_ADMIN", "cms:read")).toBe(true);
    expect(hasCmsPermission("CLIENT_ADMIN", "cms:write")).toBe(true);
    expect(hasCmsPermission("CLIENT_ADMIN", "cms:publish")).toBe(true);
  });

  it("deniega acciones a roles no contemplados en la matriz", () => {
    expect(hasCmsPermission("EDITOR_CMS" as never, "cms:write")).toBe(false);
    expect(() =>
      assertCmsPermission({ role: "EDITOR_CMS" as never }, "cms:publish")
    ).toThrowError(/permisos/i);
  });
});
