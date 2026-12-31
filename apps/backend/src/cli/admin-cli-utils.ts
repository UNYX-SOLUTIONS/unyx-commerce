import { StringDecoder } from "node:string_decoder";
import { stdin as input, stdout as output } from "node:process";
import readline from "node:readline/promises";
import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const ADMIN_ROLES = ["SUPER_ADMIN", "CLIENT_ADMIN"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export function normalizeAdminEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidAdminEmail(email: string): boolean {
  return EMAIL_RE.test(normalizeAdminEmail(email));
}

/** Política de contraseña administrativa. No normaliza ni recorta la contraseña. */
export function validateAdminPassword(password: string): string | null {
  if (typeof password !== "string") return "Contraseña inválida";
  if (password.length < 12) return "La contraseña debe tener al menos 12 caracteres";
  const byteLength = Buffer.byteLength(password, "utf8");
  if (byteLength > 72) return "La contraseña excede el límite de bcrypt de 72 bytes UTF-8; usa una contraseña más corta";
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return "La contraseña debe incluir al menos una mayúscula, una minúscula y un número";
  }
  for (const char of password) {
    if (char.codePointAt(0)! < 32 || char.codePointAt(0) === 127) return "La contraseña no puede contener caracteres de control";
  }
  return null;
}

/** Procesa bytes de entrada oculta carácter por carácter (sin shell/eco). Exportado para pruebas. */
export function applyHiddenInputChunk(
  state: { chars: string[]; done: boolean; cancelled: boolean; previousWasCR: boolean; decoder?: StringDecoder },
  chunk: Buffer | string,
  onBackspace: () => void = () => undefined
): { accepted: string[]; done: boolean; cancelled: boolean } {
  const decoder = state.decoder ?? (state.decoder = new StringDecoder("utf8"));
  const text = typeof chunk === "string" ? chunk : decoder.write(chunk);
  const accepted: string[] = [];
  for (const char of text) {
    if (state.done || state.cancelled) break;
    if (char === "\u0003") { state.cancelled = true; break; }
    if (char === "\r" || char === "\n") {
      if (char === "\n" && state.previousWasCR) { state.previousWasCR = false; continue; }
      state.previousWasCR = char === "\r";
      state.done = true;
      break;
    }
    state.previousWasCR = false;
    const code = char.codePointAt(0)!;
    if (char === "\u007f" || char === "\b") {
      if (state.chars.length > 0) {
        state.chars.pop();
        onBackspace();
      }
      continue;
    }
    if (code < 32) continue;
    state.chars.push(char);
    accepted.push(char);
  }
  return { accepted, done: state.done, cancelled: state.cancelled };
}

export async function promptVisible(question: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

export function assertInteractiveTty(): void {
  if (!input.isTTY || !output.isTTY) {
    throw new Error("Se requiere una terminal interactiva (TTY) para el prompt oculto seguro. No se aceptan contraseñas por variables de entorno ni argumentos CLI.");
  }
}

export async function promptHidden(question: string): Promise<string> {
  assertInteractiveTty();
  return new Promise((resolve, reject) => {
    const state = { chars: [] as string[], done: false, cancelled: false, previousWasCR: false, decoder: undefined as StringDecoder | undefined };
    const wasRaw = input.isRaw;
    const onData = (chunk: Buffer) => {
      const { accepted, done, cancelled } = applyHiddenInputChunk(state, chunk, () => output.write("\b \b"));
      if (accepted.length > 0) output.write("*".repeat(accepted.length));
      if (cancelled) { cleanup(); reject(new Error("Operación cancelada")); return; }
      if (done) { cleanup(); resolve(state.chars.join("")); return; }
    };
    const onEnd = () => { state.decoder?.end(); cleanup(); reject(new Error("Entrada terminada antes de completar la contraseña")); };
    const cleanup = () => {
      input.off("data", onData);
      input.off("end", onEnd);
      if (input.isTTY) input.setRawMode(Boolean(wasRaw));
      input.pause();
      output.write("\n");
    };
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
    input.on("end", onEnd);
    output.write(question);
  });
}

export async function promptPasswordWithConfirmation(label = "Contraseña"): Promise<string> {
  const password = await promptHidden(`${label} (mín. 12, mayúscula, minúscula y número; máx. 72 bytes): `);
  const error = validateAdminPassword(password);
  if (error) throw new Error(error);
  const confirmation = await promptHidden("Confirmar contraseña: ");
  if (password !== confirmation) throw new Error("Las contraseñas no coinciden exactamente; no se realizaron cambios");
  return password;
}

export async function assertPasswordMatchesPersisted(client: PrismaClient, userId: string, password: string): Promise<void> {
  const persisted = await client.user.findUnique({ where: { id: userId }, select: { passwordHash: true, active: true, role: true } });
  if (!persisted) throw new Error("Verificación fallida: el usuario no existe tras persistir");
  const ok = await bcrypt.compare(password, persisted.passwordHash);
  if (!ok) throw new Error("Verificación fallida: bcrypt.compare no coincide con el hash persistido");
}
