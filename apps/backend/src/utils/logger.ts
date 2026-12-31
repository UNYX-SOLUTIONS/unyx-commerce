import pino from "pino";
import { env } from "../config/env.js";

export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: "unyx-backend", environment: env.APP_ENV },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers['set-cookie']",
      "authorization",
      "password",
      "token",
      "secret",
      "webhookSecret",
      "credentials",
      "req.headers['x-sandbox-signature']",
    ],
    censor: "[REDACTED]",
  },
});
