import { createHash, createHmac, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";

export function generateOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function deriveOrderAccessToken(siteId: string, idempotencyKey: string): string {
  return createHmac("sha256", env.JWT_SECRET).update(`order:${siteId}:${idempotencyKey}`).digest("base64url");
}
