import { env } from "./env.js";

export function isDevTestAttributes(attributes: unknown): boolean {
  return Boolean(attributes && typeof attributes === "object" && !Array.isArray(attributes) && (attributes as Record<string, unknown>).devTest === true);
}

export function isDevTestBlockedForEnvironment(attributes: unknown, appEnv: string): boolean {
  return appEnv === "production" && isDevTestAttributes(attributes);
}

export function isDevTestBlocked(attributes: unknown): boolean {
  return isDevTestBlockedForEnvironment(attributes, env.APP_ENV);
}
