import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://unyx_commerce:test_password@localhost:5434/unyx_commerce",
      JWT_SECRET: "test-secret-for-unyx-commerce-very-long-enough",
      CORS_ORIGIN: "http://localhost:5173",
    },
  },
});
