import { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";
import { redactSensitiveText, sanitizeRequestUrl } from "../utils/redact.js";

export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function getErrorStatus(error: unknown): number {
  if (error instanceof AppError) return error.status;
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return 500;
}

export function notFound(req: Request, res: Response) {
  res.status(404).json({
    error: `Ruta no encontrada: ${req.method} ${sanitizeRequestUrl(req.originalUrl ?? req.url ?? "")}`,
    code: "NOT_FOUND",
  });
}

function safeErrorForLog(error: unknown): unknown {
  if (error instanceof AppError) {
    return { name: error.name, code: error.code, status: error.status, message: redactSensitiveText(error.message) };
  }
  if (error instanceof Error) {
    return {
      name: error.name,
      message: redactSensitiveText(error.message),
      stack: error.stack ? redactSensitiveText(error.stack) : undefined,
    };
  }
  return redactSensitiveText(String(error));
}

function requestIdOf(req: Request): string | undefined {
  const id = (req as Request & { id?: unknown }).id;
  if (typeof id === "string" && id) return id;
  const header = req.headers["x-request-id"];
  return typeof header === "string" && header ? header : undefined;
}

export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  const requestId = requestIdOf(req);
  const meta = { err: safeErrorForLog(error), requestId, url: sanitizeRequestUrl(req.originalUrl ?? req.url ?? "") };
  if (error instanceof AppError && error.status < 500) logger.warn(meta, "solicitud rechazada");
  else logger.error(meta, "error no controlado");
  if (requestId) {
    res.setHeader("x-request-id", requestId);
    res.setHeader("x-correlation-id", requestId);
  }
  const withRequestId = (payload: Record<string, unknown>) => (requestId ? { ...payload, requestId, correlationId: requestId } : payload);

  if (error instanceof ZodError) {
    return res.status(400).json(withRequestId({
      error: "Datos inválidos",
      code: "VALIDATION_ERROR",
      details: error.issues,
    }));
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "MulterError"
  ) {
    const code = (error as { code?: unknown }).code;
    return res.status(400).json(withRequestId({
      error:
        code === "LIMIT_FILE_SIZE"
          ? "El archivo supera el tamaño máximo permitido por el servidor. Revisa el límite vigente (multimedia o PDF digital)."
          : "No fue posible procesar el archivo adjunto",
      code: "UPLOAD_ERROR",
    }));
  }

  if (isPrismaError(error, "P2002")) {
    return res.status(409).json(withRequestId({ error: "Registro duplicado", code: "CONFLICT" }));
  }

  if (isPrismaError(error, "P2025")) {
    return res.status(404).json(withRequestId({ error: "Registro no encontrado", code: "NOT_FOUND" }));
  }

  if (error instanceof AppError) {
    return res.status(error.status).json(withRequestId({ error: redactSensitiveText(error.message), code: error.code }));
  }

  const status = getErrorStatus(error);
  if (env.NODE_ENV === "production") {
    return res.status(status).json(withRequestId({
      error: "Error interno del servidor",
      code: "INTERNAL_ERROR",
    }));
  }

  const message = error instanceof Error ? redactSensitiveText(error.message) : "Error interno del servidor";
  const stack = error instanceof Error && error.stack ? redactSensitiveText(error.stack) : undefined;

  res.status(status).json(withRequestId({ error: message, code: "INTERNAL_ERROR", stack }));
}
