import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";

function keyBytes(): Buffer {
  return createHash("sha256").update(env.PAYMENT_ENCRYPTION_KEY).digest();
}
export function encryptSecretJson(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}
export function decryptSecretJson(ciphertext: string | null | undefined): Record<string, unknown> {
  if (!ciphertext) return {};
  const [ivPart, tagPart, dataPart] = ciphertext.split(".");
  if (!ivPart || !tagPart || !dataPart) throw new Error("Credenciales cifradas inválidas");
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(dataPart, "base64url")), decipher.final()]).toString("utf8");
  return JSON.parse(plaintext) as Record<string, unknown>;
}
export function maskCredentialFields(credentials: Record<string, unknown>): { configured: boolean; fields: string[] } {
  return { configured: Object.keys(credentials).length > 0, fields: Object.keys(credentials).sort() };
}
export function sanitizeForStorage(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeForStorage);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (/secret|password|token|card|cvv|pan|authorization|signature/i.test(key)) out[key] = "[redacted]";
      else out[key] = sanitizeForStorage(item);
    }
    return out;
  }
  return value;
}
