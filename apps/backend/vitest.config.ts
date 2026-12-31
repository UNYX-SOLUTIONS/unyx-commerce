import { defineConfig } from "vitest/config";
import "dotenv/config";

export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unyx_commerce_user:DevLocalPostgres2026_Commerce@localhost:5434/unyx_commerce",
      JWT_SECRET: process.env.JWT_SECRET ?? "test-secret-for-unyx-commerce-very-long-enough",
      CORS_ORIGIN: process.env.CORS_ORIGIN ?? "http://localhost:5173",
      PAYMENTS_SANDBOX_ENABLED: process.env.PAYMENTS_SANDBOX_ENABLED ?? "true",
      PAYMENT_ENCRYPTION_KEY: process.env.PAYMENT_ENCRYPTION_KEY ?? "test-payment-encryption-key-unyx-commerce-2026",
      NOTIFICATIONS_SANDBOX_ENABLED: process.env.NOTIFICATIONS_SANDBOX_ENABLED ?? "true",
      SMTP_ALLOWED_HOSTS: process.env.SMTP_ALLOWED_HOSTS ?? "mailpit,localhost,127.0.0.1",
    },
  },
});
