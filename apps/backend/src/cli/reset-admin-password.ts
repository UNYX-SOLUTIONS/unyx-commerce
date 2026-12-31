import { pathToFileURL } from "node:url";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import {
  ADMIN_ROLES,
  assertPasswordMatchesPersisted,
  isValidAdminEmail,
  normalizeAdminEmail,
  promptPasswordWithConfirmation,
  promptVisible,
  validateAdminPassword,
} from "./admin-cli-utils.js";

export interface ResetAdminPasswordInput {
  email: string;
  newPassword: string;
  confirmPassword: string;
  actor?: string;
}

export async function resetAdminPassword(client: PrismaClient, input: ResetAdminPasswordInput): Promise<{ userId: string; email: string; role: string; sessionVersion: number }> {
  const email = normalizeAdminEmail(input.email);
  if (!isValidAdminEmail(email)) throw new Error("Correo electrónico inválido");
  const passwordError = validateAdminPassword(input.newPassword);
  if (passwordError) throw new Error(passwordError);
  if (input.newPassword !== input.confirmPassword) throw new Error("Las contraseñas no coinciden exactamente; no se realizaron cambios");
  const target = await client.user.findUnique({ where: { email }, select: { id: true, email: true, role: true, active: true, sessionVersion: true, passwordHash: true } });
  if (!target) throw new Error("No existe un usuario administrativo con ese correo; no se crean usuarios automáticamente");
  if (!ADMIN_ROLES.includes(target.role as (typeof ADMIN_ROLES)[number])) throw new Error("El usuario no tiene un rol administrativo permitido");
  if (!target.active) throw new Error("El usuario está deshabilitado; este comando no activa usuarios deshabilitados");

  const newHash = await bcrypt.hash(input.newPassword, 12);
  if (!(await bcrypt.compare(input.newPassword, newHash))) throw new Error("No fue posible verificar el nuevo hash antes de persistir");
  const actor = input.actor?.trim() || "cli";

  const updated = await client.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('unyx-commerce-reset-admin'))");
    const fresh = await tx.user.findUnique({ where: { email }, select: { id: true, role: true, active: true, sessionVersion: true } });
    if (!fresh) throw new Error("El usuario administrativo ya no existe");
    if (!ADMIN_ROLES.includes(fresh.role as (typeof ADMIN_ROLES)[number])) throw new Error("El usuario no tiene un rol administrativo permitido");
    if (!fresh.active) throw new Error("El usuario está deshabilitado; este comando no activa usuarios deshabilitados");
    const nextVersion = fresh.sessionVersion + 1;
    const row = await tx.user.update({
      where: { id: fresh.id },
      data: { passwordHash: newHash, sessionVersion: nextVersion },
      select: { id: true, email: true, role: true, sessionVersion: true },
    });
    await tx.adminAuditLog.create({
      data: {
        action: "ADMIN_PASSWORD_RESET",
        targetUserId: row.id,
        actor,
        metadata: { role: row.role, sessionsInvalidated: true, previousSessionVersion: fresh.sessionVersion, newSessionVersion: nextVersion },
      },
    });
    return { row, previousHash: target.passwordHash, previousVersion: fresh.sessionVersion };
  });

  try {
    await assertPasswordMatchesPersisted(client, updated.row.id, input.newPassword);
  } catch (error) {
    // Restaura el estado anterior si la verificación posterior falla.
    await client.user.update({ where: { id: updated.row.id }, data: { passwordHash: updated.previousHash, sessionVersion: updated.previousVersion } }).catch(() => undefined);
    await client.adminAuditLog.create({ data: { action: "ADMIN_PASSWORD_RESET_VERIFICATION_FAILED", targetUserId: updated.row.id, actor, metadata: { role: updated.row.role } } }).catch(() => undefined);
    throw error;
  }
  return { userId: updated.row.id, email: updated.row.email, role: updated.row.role, sessionVersion: updated.row.sessionVersion };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--confirm")) {
    console.error("Uso: node apps/backend/dist/cli/reset-admin-password.js --confirm");
    console.error("Recuperación administrativa autorizada: actualiza la contraseña del usuario indicado e invalida sus sesiones.");
    process.exitCode = 1;
    return;
  }
  const prisma = new PrismaClient();
  try {
    const email = normalizeAdminEmail(process.env.ADMIN_EMAIL ?? "") || normalizeAdminEmail(await promptVisible("Correo del administrador a recuperar: "));
    if (!isValidAdminEmail(email)) throw new Error("Correo electrónico inválido");
    const newPassword = await promptPasswordWithConfirmation("Nueva contraseña");
    const result = await resetAdminPassword(prisma, { email, newPassword, confirmPassword: newPassword });
    console.log(`Contraseña actualizada y verificada para ${result.email} (${result.role}). Sesiones administrativas anteriores invalidadas (sessionVersion=${result.sessionVersion}).`);
    console.log("Guarda la nueva contraseña en un gestor seguro; no se muestra ni se registra en logs.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Error en recuperación de contraseña administrativa");
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
