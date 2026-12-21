import "dotenv/config";
import { z } from "zod";

// Carga el .env de apps/backend/.env.
// En Docker las variables llegan por el entorno del contenedor.

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
  UPLOAD_DIR: z.string().default("uploads"),
  PRIVATE_UPLOAD_DIR: z.string().optional(),
  PAYMENT_ENCRYPTION_KEY: z.string().min(16).default("dev-only-payment-encryption-key-change-me-32chars"),
  PAYMENTS_SANDBOX_ENABLED: z.string().default("false").transform((value) => value === "true"),
  NOTIFICATIONS_SANDBOX_ENABLED: z.string().default("false").transform((value) => value === "true"),
  SMTP_ALLOWED_HOSTS: z.string().default("mailpit,localhost,127.0.0.1"),
  STOREFRONT_PUBLIC_URL: z.string().default("http://localhost:5174"),
  WORKER_POLL_MS: z.coerce.number().int().min(200).max(60000).default(2000),
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(100).default(15),
});

export const env = envSchema.parse(process.env);
