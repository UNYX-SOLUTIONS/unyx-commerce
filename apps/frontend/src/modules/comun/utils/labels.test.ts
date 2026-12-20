import { describe, expect, it } from "vitest";
import {
  ROLE_LABELS,
  SITE_STATUS_LABELS,
  TENANT_STATUS_LABELS,
  formatDateTime,
  roleLabel,
} from "./labels";

describe("etiquetas de UNYX Commerce", () => {
  it("traduce los roles de la plataforma", () => {
    expect(roleLabel("SUPER_ADMIN")).toBe(ROLE_LABELS.SUPER_ADMIN);
    expect(roleLabel("CLIENT_ADMIN")).toBe(ROLE_LABELS.CLIENT_ADMIN);
  });

  it("mapea los estados de cliente y sitio a etiquetas compatibles con StatusBadge", () => {
    expect(TENANT_STATUS_LABELS.ACTIVE).toBe("Activo");
    expect(TENANT_STATUS_LABELS.PENDING).toBe("Pendiente");
    expect(TENANT_STATUS_LABELS.SUSPENDED).toBe("Inactivo");
    expect(SITE_STATUS_LABELS.PENDING).toBe("Pendiente");
  });

  it("formatea fechas ISO y tolera valores inválidos", () => {
    expect(formatDateTime("2026-12-20T10:00:00.000Z")).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(formatDateTime("no-es-fecha")).toBe("");
  });
});
