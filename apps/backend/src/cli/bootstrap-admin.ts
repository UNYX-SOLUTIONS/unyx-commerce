import { pathToFileURL } from "node:url";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import {
  assertPasswordMatchesPersisted,
  isValidAdminEmail,
  normalizeAdminEmail,
  promptPasswordWithConfirmation,
  promptVisible,
  validateAdminPassword,
} from "./admin-cli-utils.js";

export interface BootstrapAdminInput {
  email: string;
  password: string;
  name?: string;
}

/** Alias compatible con pruebas existentes. */
export function validateBootstrapPassword(password: string): string | null {
  return validateAdminPassword(password);
}

export async function hasSuperAdmin(client: PrismaClient): Promise<{ exists: boolean; id?: string; email?: string }> {
  const existing = await client.user.findFirst({ where: { role: "SUPER_ADMIN" }, select: { id: true, email: true } });
  return existing ? { exists: true, id: existing.id, email: existing.email } : { exists: false };
}

export async function createInitialSuperAdmin(client: PrismaClient, data: BootstrapAdminInput): Promise<{ created: boolean; email: string; reason?: string }> {
  const email = normalizeAdminEmail(data.email);
  if (!isValidAdminEmail(email)) throw new Error("Correo electrónico inválido");
  const passwordError = validateAdminPassword(data.password);
  if (passwordError) throw new Error(passwordError);
  const passwordHash = await bcrypt.hash(data.password, 12);
  if (!(await bcrypt.compare(data.password, passwordHash))) {
    throw new Error("No fue posible verificar el hash generado antes de persistir");
  }
  const name = (data.name?.trim() || "Superadministrador UNYX").slice(0, 120);

  const created = await client.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('unyx-commerce-bootstrap-admin'))");
    const existingSuper = await tx.user.findFirst({ where: { role: "SUPER_ADMIN" }, select: { id: true, email: true } });
    if (existingSuper) {
      return { created: false as const, email: existingSuper.email, reason: "Ya existe un SUPER_ADMIN; no se sobrescribe ni se crea otro" };
    }
    const existingEmail = await tx.user.findUnique({ where: { email }, select: { id: true, role: true } });
    if (existingEmail) throw new Error("El correo ya está registrado con otro rol; usa otro correo o revisa la cuenta existente");
    const user = await tx.user.create({ data: { email, passwordHash, name, role: "SUPER_ADMIN", active: true, tenantId: null }, select: { id: true } });
    await tx.adminAuditLog.create({
      data: { action: "ADMIN_BOOTSTRAPPED", targetUserId: user.id, actor: "cli", metadata: { role: "SUPER_ADMIN", sessionVersion: 0 } },
    });
    return { created: true as const, email, userId: user.id };
  });

  if (!created.created) return { created: false, email: created.email, reason: created.reason };
  try {
    await assertPasswordMatchesPersisted(client, created.userId, data.password);
  } catch (error) {
    // Compensación: no dejar una cuenta con hash no verificable.
    await client.user.delete({ where: { id: created.userId } }).catch(() => undefined);
    await client.adminAuditLog.create({ data: { action: "ADMIN_BOOTSTRAP_VERIFICATION_FAILED", targetUserId: created.userId, actor: "cli", metadata: { role: "SUPER_ADMIN" } } }).catch(() => undefined);
    throw error;
  }
  return { created: true, email: created.email };
}

async function main() {
  const args = process.argv.slice(2);
  const isCheck = args.includes("--check");
  const prisma = new PrismaClient();
  try {
    if (isCheck) {
      const status = await hasSuperAdmin(prisma);
      console.log(status.exists ? "SUPERADMIN_EXISTS=yes" : "SUPERADMIN_EXISTS=no");
      return;
    }
    if (!args.includes("--confirm")) {
      console.error("Uso: node apps/backend/dist/cli/bootstrap-admin.js --confirm | --check");
      console.error("Este comando crea el primer SUPER_ADMIN de forma idempotente y nunca sobrescribe uno existente.");
      console.error("Para restablecer una contraseña administrativa usa reset-admin-password.js --confirm.");
      process.exitCode = 1;
      return;
    }
    const existing = await hasSuperAdmin(prisma);
    if (existing.exists) {
      console.log("No se crean cambios: ya existe un SUPER_ADMIN; no se sobrescribe ni se crea otro. Usa reset-admin-password.js para recuperación autorizada.");
      return;
    }
    const email = normalizeAdminEmail(process.env.ADMIN_EMAIL ?? "") || normalizeAdminEmail(await promptVisible("Correo del SUPER_ADMIN: "));
    if (!isValidAdminEmail(email)) throw new Error("Correo electrónico inválido");
    const password = await promptPasswordWithConfirmation("Contraseña del SUPER_ADMIN");
    const result = await createInitialSuperAdmin(prisma, { email, password, name: process.env.ADMIN_NAME });
    if (result.created) {
      console.log(`SUPER_ADMIN creado y verificado con bcrypt.compare: ${result.email}`);
      console.log("Guarda la contraseña en un gestor seguro; no se muestra ni se registra en logs.");
    } else {
      console.log(`No se crean cambios: ${result.reason}.`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Error en bootstrap del superadministrador");
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
