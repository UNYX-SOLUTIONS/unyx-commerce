import pino from "pino";
import { env } from "../config/env.js";

export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: "unyx-backend", environment: env.APP_ENV },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers['x-download-token']",
      "req.headers['x-cart-token']",
      "req.headers['x-order-token']",
      "req.headers['x-booking-token']",
      "req.headers['x-storefront-key']",
      "req.headers['x-api-key']",
      "req.headers['x-sandbox-signature']",
      "res.headers['set-cookie']",
      "authorization",
      "password",
      "token",
      "secret",
      "webhookSecret",
      "apiKey",
      "credentials",
      "*.authorization",
      "*.password",
      "*.token",
      "*.accessToken",
      "*.refreshToken",
      "*.apiKey",
      "*.secret",
      "*.credentials",
    ],
    censor: "[REDACTED]",
  },
});
