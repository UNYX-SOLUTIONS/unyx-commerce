import type { Request } from "express";
import { AppError } from "../../middleware/errorHandler.js";

export function getActor(req: Request) {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "No autorizado");
  }
  return req.user;
}

export function getParam(req: Request, name: string): string {
  const value = req.params[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}
