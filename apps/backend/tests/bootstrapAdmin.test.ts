import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { login } from "../src/modules/auth/auth.service.js";
import { applyHiddenInputChunk, validateAdminPassword } from "../src/cli/admin-cli-utils.js";
import { createInitialSuperAdmin, validateBootstrapPassword } from "../src/cli/bootstrap-admin.js";
import { resetAdminPassword } from "../src/cli/reset-admin-password.js";

const createdTenantIds: string[] = [];
const createdEmails: string[] = [];

afterAll(async () => {
  if (createdEmails.length) {
    await prisma.adminAuditLog.deleteMany({ where: { targetUserId: { in: await prisma.user.findMany({ where: { email: { in: createdEmails } }, select: { id: true } }).then((rows) => rows.map((r) => r.id)) } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { email: { in: createdEmails } } }).catch(() => undefined);
  }
  if (createdTenantIds.length) await prisma.tenant.deleteMany({ where: { id: { in: createdTenantIds } } }).catch(() => undefined);
  await prisma.$disconnect();
});

function createFakePrisma() {
  const byId = new Map<string, { id: string; email: string; passwordHash: string; name: string; role: string; active: boolean; sessionVersion: number }>();
  const audits: Array<{ action: string; targetUserId?: string; metadata?: unknown }> = [];
  const fake = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(fake),
    $executeRawUnsafe: async () => undefined,
    user: {
      findFirst: async ({ where }: { where?: { role?: string } }) => [...byId.values()].find((u) => !where?.role || u.role === where.role) ?? null,
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return byId.get(where.id) ?? null;
        if (where.email) return [...byId.values()].find((u) => u.email === where.email) ?? null;
        return null;
      },
      create: async ({ data }: { data: { email: string; passwordHash: string; name: string; role: string; active: boolean } }) => {
        const id = `fake-${randomUUID().slice(0, 8)}`;
        byId.set(id, { id, sessionVersion: 0, ...data });
        return { id };
      },
      delete: async ({ where }: { where: { id: string } }) => { byId.delete(where.id); return { id: where.id }; },
    },
    adminAuditLog: {
      create: async ({ data }: { data: { action: string; targetUserId?: string; metadata?: unknown } }) => { audits.push(data); return data; },
    },
  };
  return { fake, byId, audits };
}

describe("Fase 9A.2 - bootstrap/reset administrativo y captura segura de contraseña", () => {
  it("valida política, longitud bcrypt (72 bytes), y procesa entrada oculta con CRLF/backspace/UTF-8", () => {
    expect(validateAdminPassword("corta")).toBeTruthy();
    expect(validateAdminPassword("solominusculas123")).toBeTruthy();
    expect(validateAdminPassword(`A1${"x".repeat(72)}`)).toMatch(/72 bytes/);
    expect(validateAdminPassword("ValidaAdmin2026!")).toBeNull();
    expect(validateBootstrapPassword("ValidaAdmin2026!")).toBeNull();

    const state = { chars: [] as string[], done: false, cancelled: false, previousWasCR: false };
    applyHiddenInputChunk(state, "Abc\bX");
    expect(state.chars.join("")).toBe("AbX");
    const done = applyHiddenInputChunk(state, "\r\n");
    expect(done.done).toBe(true);
    expect(state.chars.join("")).toBe("AbX");

    // UTF-8 multibyte dividido en chunks no se corrompe.
    const utfState = { chars: [] as string[], done: false, cancelled: false, previousWasCR: false };
    const bytes = Buffer.from("ClaveÑ2026!Segura\r", "utf8");
    applyHiddenInputChunk(utfState, bytes.subarray(0, 6));
    applyHiddenInputChunk(utfState, bytes.subarray(6));
    expect(utfState.chars.join("")).toBe("ClaveÑ2026!Segura");
    expect(utfState.done).toBe(true);
  });

  it("bootstrap crea hash verificable con bcrypt, audita y es idempotente sin sobrescribir", async () => {
    const { fake, byId, audits } = createFakePrisma();
    const first = await createInitialSuperAdmin(fake as unknown as PrismaClient, { email: "Bootstrap.Test@demo.invalid", password: "ValidaAdmin2026!" });
    expect(first.created).toBe(true);
    const user = [...byId.values()][0]!;
    expect(user.role).toBe("SUPER_ADMIN");
    expect(user.email).toBe("bootstrap.test@demo.invalid");
    expect(user.passwordHash).not.toBe("ValidaAdmin2026!");
    expect(await bcrypt.compare("ValidaAdmin2026!", user.passwordHash)).toBe(true);
    expect(audits.some((a) => a.action === "ADMIN_BOOTSTRAPPED" && a.targetUserId === user.id)).toBe(true);
    const previousHash = user.passwordHash;
    const second = await createInitialSuperAdmin(fake as unknown as PrismaClient, { email: "otro@demo.invalid", password: "OtraClave2026!" });
    expect(second.created).toBe(false);
    expect([...byId.values()]).toHaveLength(1);
    expect([...byId.values()][0]!.passwordHash).toBe(previousHash);
  });

  it("reset administrativo actualiza contraseña, invalida sesiones previas y audita sin secretos", async () => {
    const suffix = randomUUID().slice(0, 8);
    const tenant = await prisma.tenant.create({ data: { name: `Reset Test ${suffix}`, slug: `reset-test-${suffix}`, status: "ACTIVE", contactEmail: "reset@demo.invalid" } });
    createdTenantIds.push(tenant.id);
    const email = `reset-admin-${suffix}@demo.invalid`;
    createdEmails.push(email);
    const oldPassword = "TempAdmin2026!";
    const newPassword = "NuevaAdmin2026!";
    const user = await prisma.user.create({ data: { email, passwordHash: await bcrypt.hash(oldPassword, 10), name: "Reset Test", role: "CLIENT_ADMIN", active: true, tenantId: tenant.id } });
    const oldLogin = await login({ email, password: oldPassword });
    const oldToken = oldLogin.token;
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${oldToken}`)).status).toBe(200);

    // Confirmación diferente y contraseña débil se rechazan sin modificar el hash.
    await expect(resetAdminPassword(prisma, { email, newPassword, confirmPassword: "OtraCosa2026!" })).rejects.toThrow(/no coinciden/i);
    await expect(resetAdminPassword(prisma, { email, newPassword: "debil", confirmPassword: "debil" })).rejects.toThrow(/contraseña/i);
    await expect(resetAdminPassword(prisma, { email: `noexiste-${suffix}@demo.invalid`, newPassword, confirmPassword: newPassword })).rejects.toThrow(/No existe/i);
    expect(await bcrypt.compare(oldPassword, (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash)).toBe(true);

    const reset = await resetAdminPassword(prisma, { email, newPassword, confirmPassword: newPassword });
    expect(reset.sessionVersion).toBe(1);
    const persisted = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(persisted.sessionVersion).toBe(1);
    expect(await bcrypt.compare(newPassword, persisted.passwordHash)).toBe(true);
    expect(await bcrypt.compare(oldPassword, persisted.passwordHash)).toBe(false);

    // Token previo invalidado; login anterior falla; login nuevo funciona.
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${oldToken}`)).status).toBe(401);
    await expect(login({ email, password: oldPassword })).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    const newLogin = await login({ email, password: newPassword });
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${newLogin.token}`)).status).toBe(200);

    // Auditoría sin contraseña ni hash.
    const audit = await prisma.adminAuditLog.findFirst({ where: { targetUserId: user.id, action: "ADMIN_PASSWORD_RESET" } });
    expect(audit).toBeTruthy();
    const serializedAudit = JSON.stringify(audit);
    expect(serializedAudit).not.toContain(newPassword);
    expect(serializedAudit).not.toContain(oldPassword);
    expect(serializedAudit).not.toContain(persisted.passwordHash);
    expect(audit?.metadata).toMatchObject({ role: "CLIENT_ADMIN", sessionsInvalidated: true, previousSessionVersion: 0, newSessionVersion: 1 });

    // Usuario deshabilitado no se activa ni se le cambia contraseña.
    const inactiveEmail = `inactive-admin-${suffix}@demo.invalid`;
    createdEmails.push(inactiveEmail);
    await prisma.user.create({ data: { email: inactiveEmail, passwordHash: await bcrypt.hash(oldPassword, 10), name: "Inactivo", role: "CLIENT_ADMIN", active: false, tenantId: tenant.id } });
    await expect(resetAdminPassword(prisma, { email: inactiveEmail, newPassword, confirmPassword: newPassword })).rejects.toThrow(/deshabilitado/i);
  });
});
