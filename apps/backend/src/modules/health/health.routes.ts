import { Router } from "express";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { getStorageProvider } from "../../storage/storage.provider.js";

let processStartedAt = Date.now();
export function resetHealthProcessStartedAtForTests() { processStartedAt = Date.now(); }

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    status: "ok",
    service: "unyx-commerce-backend",
    environment: env.APP_ENV,
    version: process.env.APP_VERSION ?? "0.1.0",
    uptimeSeconds: Math.floor((Date.now() - processStartedAt) / 1000),
    timestamp: new Date().toISOString(),
  });
});

healthRouter.get("/ready", async (_req, res) => {
  const databaseStarted = Date.now();
  let databaseOk = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    databaseOk = true;
  } catch {
    databaseOk = false;
  }
  const databaseMs = Date.now() - databaseStarted;
  let storage: { ok: boolean; provider: string; detail?: string } = { ok: false, provider: "unknown", detail: "No verificado" };
  try {
    storage = await getStorageProvider().healthCheck();
  } catch {
    storage = { ok: false, provider: getStorageProvider().name, detail: "Error verificando almacenamiento" };
  }
  const ready = databaseOk && storage.ok;
  res.status(ready ? 200 : 503);
  res.setHeader("Cache-Control", "no-store");
  res.json({
    status: ready ? "ok" : "degraded",
    service: "unyx-commerce-backend",
    environment: env.APP_ENV,
    timestamp: new Date().toISOString(),
    checks: {
      database: { status: databaseOk ? "up" : "down", latencyMs: databaseMs },
      storage: { status: storage.ok ? "up" : "down", provider: storage.provider, detail: storage.detail ?? null },
    },
  });
});
