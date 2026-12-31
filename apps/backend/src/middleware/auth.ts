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

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return res.status(401).json({ message: "No autorizado" });

  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
  } catch {
    return res.status(401).json({ message: "Token inválido o expirado" });
  }

  if (typeof payload.sub !== "string" || (payload.aud !== undefined && payload.aud !== "admin")) {
    return res.status(401).json({ message: "Token inválido" });
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    include: { tenant: { select: { id: true, name: true, slug: true } } },
  });

  if (!user || !user.active) {
    return res.status(401).json({ message: "Usuario no encontrado o inactivo" });
  }

  const currentSessionVersion = typeof (user as { sessionVersion?: number }).sessionVersion === "number" ? (user as { sessionVersion: number }).sessionVersion : 0;
  if ((typeof payload.sv === "number" ? payload.sv : 0) !== currentSessionVersion) {
    return res.status(401).json({ message: "Sesión administrativa invalidada; inicia sesión nuevamente" });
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
