import { describe, expect, it } from "vitest";
import {
  MODULE_KEYS,
  MODULE_PROFILES,
  modulesToColumns,
  validateModuleDependencies,
} from "../src/modules/provisioning/siteModules.js";
import { validateAdminPassword } from "../src/utils/adminPassword.js";
import { resolveSiteModulesInput } from "../src/modules/tenants/tenants.service.js";

const allTrue = Object.fromEntries(MODULE_KEYS.map((key) => [key, true])) as Record<(typeof MODULE_KEYS)[number], boolean>;
const allFalse = Object.fromEntries(MODULE_KEYS.map((key) => [key, false])) as Record<(typeof MODULE_KEYS)[number], boolean>;

describe("Fase 9B - perfiles modulares y política de contraseña", () => {
  it("define los seis perfiles iniciales sin dependencias inválidas", () => {
    expect(MODULE_PROFILES.map((profile) => profile.id)).toEqual([
      "INFORMATIONAL",
      "DIGITAL_STORE",
      "PHYSICAL_STORE",
      "SERVICES",
      "BOOKINGS",
      "MIXED",
    ]);
    for (const profile of MODULE_PROFILES) {
      expect(validateModuleDependencies(profile.modules)).toEqual([]);
      expect(profile.label).toBeTruthy();
      expect(profile.description).toBeTruthy();
    }
    const informational = MODULE_PROFILES.find((profile) => profile.id === "INFORMATIONAL")!;
    expect(informational.modules.CMS).toBe(true);
    expect(informational.modules.CATALOG).toBe(false);
    expect(informational.modules.PAYMENTS).toBe(false);
    const mixed = MODULE_PROFILES.find((profile) => profile.id === "MIXED")!;
    for (const key of MODULE_KEYS) expect(mixed.modules[key]).toBe(true);
    const digital = MODULE_PROFILES.find((profile) => profile.id === "DIGITAL_STORE")!;
    expect(digital.modules.DIGITAL_DELIVERY).toBe(true);
    expect(digital.modules.DIGITAL_PRODUCTS).toBe(true);
    expect(digital.modules.BOOKINGS).toBe(false);
    const bookings = MODULE_PROFILES.find((profile) => profile.id === "BOOKINGS")!;
    expect(bookings.modules.BOOKINGS).toBe(true);
    expect(bookings.modules.SERVICES).toBe(true);
  });

  it("rechaza combinaciones que violan dependencias entre módulos", () => {
    expect(validateModuleDependencies({ ...allFalse, CMS: true, DIGITAL_PRODUCTS: true }).length).toBe(1);
    expect(validateModuleDependencies({ ...allFalse, CMS: true, CATALOG: true, PHYSICAL_PRODUCTS: true }).length).toBe(0);
    expect(validateModuleDependencies({ ...allFalse, CMS: true, CATALOG: true, DIGITAL_PRODUCTS: true }).length).toBe(0);
    expect(validateModuleDependencies({ ...allFalse, CMS: true, CATALOG: true, DIGITAL_DELIVERY: true }).length).toBe(1);
  });

  it("normaliza módulos a columnas Prisma y valida perfiles al crear/actualizar configuración", () => {
    const columns = modulesToColumns(allTrue);
    expect(columns).toMatchObject({
      cmsEnabled: true,
      catalogEnabled: true,
      digitalProductsEnabled: true,
      physicalProductsEnabled: true,
      servicesEnabled: true,
      bookingsEnabled: true,
      paymentsEnabled: true,
      notificationsEnabled: true,
      buyerManagementEnabled: true,
      digitalDeliveryEnabled: true,
    });
    expect(Object.keys(columns)).toHaveLength(MODULE_KEYS.length);
    const resolved = resolveSiteModulesInput({ moduleProfile: "DIGITAL_STORE" });
    expect(resolved.profile).toBe("DIGITAL_STORE");
    expect(resolved.modules.CATALOG).toBe(true);
    expect(resolved.modules.BOOKINGS).toBe(false);
    expect(() => resolveSiteModulesInput({ moduleProfile: "CUSTOM", modules: { CATALOG: true, BOOKINGS: true, SERVICES: false } })).toThrowError(/Reservas requiere habilitar Servicios/);
    expect(() => resolveSiteModulesInput({ moduleProfile: "INFORMATIONAL" })).not.toThrow();
  });

  it("aplica la política administrativa: 12+, mayúscula/minúscula/número, máximo 72 bytes UTF-8", () => {
    expect(validateAdminPassword("AdminFase9B2026!")).toBeNull();
    expect(validateAdminPassword("corta1A")).toMatch(/12 caracteres/);
    expect(validateAdminPassword("sinmayusculas2026!")).toMatch(/mayúscula/);
    expect(validateAdminPassword("SINMINUSCULAS2026!")).toMatch(/mayúscula/);
    expect(validateAdminPassword("SinNumerosSolamente!")).toMatch(/número/);
    expect(validateAdminPassword(`${"Aa1".repeat(25)}`)).toMatch(/72 bytes/);
    expect(validateAdminPassword("AdminFase9B2026!\u0001")).toMatch(/control/);
  });
});
