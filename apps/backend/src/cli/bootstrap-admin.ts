import { pathToFileURL } from "node:url";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BootstrapAdminInput {
  email: string;
  password: string;
  name?: string;
}

export function validateBootstrapPassword(password: string): string | null {
  if (password.length < 12 || password.length > 128) return "La contraseña debe tener entre 12 y 128 caracteres";
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) return "La contraseña debe incluir mayúscula, minúscula y número";
  return null;
}

export async function createInitialSuperAdmin(client: PrismaClient, data: BootstrapAdminInput): Promise<{ created: boolean; email: string; reason?: string }> {
  const email = data.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error("Correo electrónico inválido");
  const passwordError = validateBootstrapPassword(data.password);
  if (passwordError) throw new Error(passwordError);
  const passwordHash = await bcrypt.hash(data.password, 12);
  const name = (data.name?.trim() || "Superadministrador UNYX").slice(0, 120);
  return client.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('unyx-commerce-bootstrap-admin'))");
    const existingSuper = await tx.user.findFirst({ where: { role: "SUPER_ADMIN" }, select: { id: true, email: true } });
    if (existingSuper) {
      return { created: false, email: existingSuper.email, reason: "Ya existe un SUPER_ADMIN; no se sobrescribe ni se crea otro" };
    }
    const existingEmail = await tx.user.findUnique({ where: { email }, select: { id: true, role: true } });
    if (existingEmail) throw new Error("El correo ya está registrado con otro rol; usa otro correo o revisa la cuenta existente");
    await tx.user.create({ data: { email, passwordHash, name, role: "SUPER_ADMIN", active: true, tenantId: null } });
    return { created: true, email };
  });
}

async function promptVisible(question: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function promptHidden(question: string): Promise<string> {
  if (!input.isTTY) throw new Error("Se requiere TTY para el prompt oculto o usar ADMIN_PASSWORD en un entorno seguro no persistente");
  return new Promise((resolve, reject) => {
    let value = "";
    const wasRaw = input.isRaw;
    input.setRawMode(true);
    input.resume();
    output.write(question);
    const cleanup = () => {
      input.off("data", onData);
      if (input.isTTY) input.setRawMode(Boolean(wasRaw));
      input.pause();
      output.write("\n");
    };
    const onData = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      if (text === "\u0003") { cleanup(); reject(new Error("Cancelado")); return; }
      if (text === "\r" || text === "\n") { cleanup(); resolve(value); return; }
      if (text === "\u007f" || text === "\b") { value = value.slice(0, -1); output.write("\b \b"); return; }
      let hasControl = false;
      for (let index = 0; index < text.length; index += 1) {
        if (text.charCodeAt(index) < 32) { hasControl = true; break; }
      }
      if (text.length > 0 && !hasControl) { value += text; output.write("*"); }
    };
    input.on("data", onData);
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--confirm")) {
    console.error("Uso: node apps/backend/dist/cli/bootstrap-admin.js --confirm");
    console.error("Este comando crea el primer SUPER_ADMIN de forma idempotente y nunca sobrescribe uno existente.");
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase() || (await promptVisible("Correo del SUPER_ADMIN: ")).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new Error("Correo electrónico inválido");
    const password = process.env.ADMIN_PASSWORD || (await promptHidden("Contraseña (mín. 12, mayúscula, minúscula y número): "));
    const result = await createInitialSuperAdmin(prisma, { email, password, name: process.env.ADMIN_NAME });
    if (result.created) {
      console.log(`SUPER_ADMIN creado: ${result.email}`);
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
