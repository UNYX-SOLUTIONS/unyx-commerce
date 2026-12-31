import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/config/prisma.js";
import { createInitialSuperAdmin, validateBootstrapPassword } from "../src/cli/bootstrap-admin.js";

const createdEmails: string[] = [];

afterAll(async () => {
  if (createdEmails.length) await prisma.user.deleteMany({ where: { email: { in: createdEmails } } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("Fase 9A.2 - bootstrap seguro de superadministrador", () => {
  it("valida política de contraseña y crea un único SUPER_ADMIN de forma idempotente", async () => {
    expect(validateBootstrapPassword("corta")).toBeTruthy();
    expect(validateBootstrapPassword("solominusculas123")).toBeTruthy();
    expect(validateBootstrapPassword("ValidaAdmin2026!")).toBeNull();
    // Aislar de SUPER_ADMIN existentes del entorno local: se prueba la lógica con una transacción que solo crea si no existe;
    // si la base ya tiene un SUPER_ADMIN, el CLI debe ser idempotente y no crear otro.
    const existing = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" }, select: { id: true, email: true } });
    const email = `bootstrap-${randomUUID().slice(0, 8)}@demo.invalid`;
    createdEmails.push(email);
    if (existing) {
      const result = await createInitialSuperAdmin(prisma, { email, password: "ValidaAdmin2026!", name: "Bootstrap Test" });
      expect(result.created).toBe(false);
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    } else {
      const result = await createInitialSuperAdmin(prisma, { email, password: "ValidaAdmin2026!", name: "Bootstrap Test" });
      expect(result.created).toBe(true);
      const again = await createInitialSuperAdmin(prisma, { email: `bootstrap-${randomUUID().slice(0, 8)}@demo.invalid`, password: "ValidaAdmin2026!" });
      expect(again.created).toBe(false);
      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(user.role).toBe("SUPER_ADMIN");
      expect(user.passwordHash).not.toContain("ValidaAdmin2026!");
    }
  });

  it("rechaza correos inválidos y contraseñas débiles", async () => {
    await expect(createInitialSuperAdmin(prisma, { email: "no-es-correo", password: "ValidaAdmin2026!" })).rejects.toThrow(/Correo/);
    await expect(createInitialSuperAdmin(prisma, { email: `bootstrap-${randomUUID().slice(0, 8)}@demo.invalid`, password: "debil" })).rejects.toThrow(/contraseña/i);
  });
});
