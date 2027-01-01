import "dotenv/config";
import { z } from "zod";

// Carga el .env de apps/backend/.env.
// En Docker las variables llegan por el entorno del contenedor.

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["development", "staging", "production"]).default("development"),
  ADMIN_DOMAIN: z.string().default(""),
  API_DOMAIN: z.string().default(""),
  STOREFRONT_DOMAIN: z.string().default(""),
  STOREFRONT_ALLOWED_ORIGINS: z.string().default(""),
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
  TZ: z.string().default("America/Guayaquil"),
  WORKER_POLL_MS: z.coerce.number().int().min(200).max(60000).default(2000),
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(100).default(15),
  MEDIA_MAX_UPLOAD_MB: z.coerce.number().min(1).max(100).optional(),
  DIGITAL_MAX_UPLOAD_MB: z.coerce.number().min(1).max(100).default(100),
  BOOKING_HOLD_TTL_MINUTES: z.coerce.number().int().min(1).max(240).default(15),
  STORAGE_PROVIDER: z.enum(["local", "s3", "unyx"]).default("local"),
  STORAGE_S3_ENDPOINT: z.string().default(""),
  STORAGE_S3_REGION: z.string().default("us-east-1"),
  STORAGE_S3_BUCKET: z.string().default(""),
  STORAGE_S3_ACCESS_KEY: z.string().default(""),
  STORAGE_S3_SECRET_KEY: z.string().default(""),
  STORAGE_S3_FORCE_PATH_STYLE: z.string().default("true").transform((value) => value !== "false"),
  STORAGE_S3_PREFIX: z.string().default("unyx-commerce"),
  UNYX_STORAGE_API_URL: z.string().default(""),
  UNYX_STORAGE_API_KEY: z.string().default(""),
  UNYX_STORAGE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
});

const validatedEnv = envSchema.superRefine((data, ctx) => {
  if (data.NODE_ENV !== "production") return;
  const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  if (data.JWT_SECRET.length < 32 || /change_this|change-me|cambiar/i.test(data.JWT_SECRET)) {
    issue("JWT_SECRET", "JWT_SECRET de producción debe ser un secreto aleatorio de al menos 32 caracteres");
  }
  if (data.PAYMENT_ENCRYPTION_KEY.length < 24 || /change_this|change-me|cambiar/i.test(data.PAYMENT_ENCRYPTION_KEY)) {
    issue("PAYMENT_ENCRYPTION_KEY", "PAYMENT_ENCRYPTION_KEY de producción debe ser una clave segura de al menos 24 caracteres");
  }
  if (!/^https:\/\//i.test(data.CORS_ORIGIN)) {
    issue("CORS_ORIGIN", "CORS_ORIGIN de producción debe usar HTTPS");
  }
  if (data.STORAGE_PROVIDER === "s3" && (!data.STORAGE_S3_ENDPOINT || !data.STORAGE_S3_BUCKET || !data.STORAGE_S3_ACCESS_KEY || !data.STORAGE_S3_SECRET_KEY)) {
    issue("STORAGE_PROVIDER", "STORAGE_PROVIDER=s3 requiere endpoint, bucket, access key y secret key");
  }
  if (data.STORAGE_PROVIDER === "unyx" && !/^https?:\/\//i.test(data.UNYX_STORAGE_API_URL)) {
    issue("UNYX_STORAGE_API_URL", "STORAGE_PROVIDER=unyx requiere UNYX_STORAGE_API_URL válido");
  }
  if (data.STORAGE_PROVIDER === "unyx" && data.APP_ENV === "production" && !/^https:\/\//i.test(data.UNYX_STORAGE_API_URL)) {
    issue("UNYX_STORAGE_API_URL", "UNYX_STORAGE_API_URL debe usar HTTPS en producción");
  }
  if (data.APP_ENV === "production") {
    if (!/^https:\/\//i.test(data.CORS_ORIGIN)) issue("CORS_ORIGIN", "CORS_ORIGIN de producción debe usar HTTPS");
    if (data.PAYMENTS_SANDBOX_ENABLED) issue("PAYMENTS_SANDBOX_ENABLED", "Sandbox de pagos debe permanecer deshabilitado en producción");
    if (data.NOTIFICATIONS_SANDBOX_ENABLED) issue("NOTIFICATIONS_SANDBOX_ENABLED", "Sandbox de notificaciones debe permanecer deshabilitado en producción");
    if (/mailpit|localhost|127\.0\.0\.1/i.test(data.SMTP_ALLOWED_HOSTS)) issue("SMTP_ALLOWED_HOSTS", "Los hosts SMTP de producción no pueden incluir Mailpit/localhost");
    if (data.STOREFRONT_ALLOWED_ORIGINS && data.STOREFRONT_ALLOWED_ORIGINS.split(",").some((origin) => !/^https:\/\//i.test(origin.trim()) || /localhost|127\.0\.0\.1/i.test(origin))) {
      issue("STOREFRONT_ALLOWED_ORIGINS", "Los orígenes de Storefront en producción deben ser HTTPS públicos");
    }
  }
});

const parsedEnv = validatedEnv.parse(process.env);

export const env = {
  ...parsedEnv,
  MEDIA_MAX_UPLOAD_MB: parsedEnv.MEDIA_MAX_UPLOAD_MB ?? parsedEnv.MAX_UPLOAD_MB,
};
