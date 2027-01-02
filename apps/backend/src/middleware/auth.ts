import jwt, { type JwtPayload } from "jsonwebtoken";
import { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import type { User, UserRole } from "@prisma/client";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";

export function signToken(
  user: Pick<User, "id" | "email" | "role" | "tenantId"> & { sessionVersion?: number }
): string {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, tenantId: user.tenantId, sv: user.sessionVersion ?? 0 },
    env.JWT_SECRET,
    { expiresIn: "8h", audience: "admin" }
  );
}

const SENSITIVE_QUERY_KEYS = ["token", "access_token", "refresh_token", "jwt", "auth", "authorization", "id_token"] as const;

function hasTokenInQuery(req: Request): boolean {
  const query = req.query as Record<string, unknown> | undefined;
  if (!query || typeof query !== "object") return false;
  return SENSITIVE_QUERY_KEYS.some((key) => {
    const value = query[key];
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.some((item) => typeof item === "string" && item.trim().length > 0);
    return false;
  });
}

function bearerTokenFromHeader(req: Request): string {
  const header = req.headers.authorization;
  if (typeof header !== "string") return "";
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1]!.trim() : "";
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  // Un JWT de sesión administrativa nunca se acepta en la URL (logs/Referer/historial).
  if (hasTokenInQuery(req)) {
    return res.status(401).json({
      error: "No autorizado: no se aceptan tokens en la URL; usa el encabezado Authorization: Bearer",
      message: "No autorizado: no se aceptan tokens en la URL; usa el encabezado Authorization: Bearer",
      code: "TOKEN_IN_QUERY_NOT_ALLOWED",
    });
  }

  const token = bearerTokenFromHeader(req);
  if (!token) {
    return res.status(401).json({ error: "No autorizado", message: "No autorizado", code: "UNAUTHORIZED" });
  }

  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { audience: "admin" }) as JwtPayload;
  } catch {
    return res.status(401).json({ error: "Token inválido o expirado", message: "Token inválido o expirado", code: "INVALID_TOKEN" });
  }

  if (typeof payload.sub !== "string" || payload.aud !== "admin") {
    return res.status(401).json({ error: "Token inválido", message: "Token inválido", code: "INVALID_TOKEN" });
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    include: { tenant: { select: { id: true, name: true, slug: true } } },
  });

  if (!user || !user.active) {
    return res.status(401).json({ error: "Usuario no encontrado o inactivo", message: "Usuario no encontrado o inactivo", code: "USER_INACTIVE" });
  }

  const currentSessionVersion = typeof (user as { sessionVersion?: number }).sessionVersion === "number" ? (user as { sessionVersion: number }).sessionVersion : 0;
  if ((typeof payload.sv === "number" ? payload.sv : 0) !== currentSessionVersion) {
    return res.status(401).json({ error: "Sesión administrativa invalidada; inicia sesión nuevamente", message: "Sesión administrativa invalidada; inicia sesión nuevamente", code: "SESSION_INVALIDATED" });
  }

  req.user = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tenantId: user.tenantId,
    tenant: user.tenant,
  };
  next();
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: "No tienes permisos para esta acción" });
    }
    next();
  };
}

export const requireSuperAdmin = requireRole("SUPER_ADMIN");
