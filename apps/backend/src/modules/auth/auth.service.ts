import bcrypt from "bcryptjs";
import { prisma } from "../../config/prisma.js";
import { signToken } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { acceptAdminAccess } from "../provisioning/admins.service.js";

export interface LoginCredentials {
  email: string;
  password: string;
}

export async function login(credentials: LoginCredentials) {
  const user = await prisma.user.findUnique({
    where: { email: credentials.email },
    include: { tenant: { select: { id: true, name: true, slug: true } } },
  });

  const passwordOk = user
    ? await bcrypt.compare(credentials.password, user.passwordHash)
    : false;

  if (!user || !passwordOk || !user.active) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Credenciales inválidas");
  }

  const token = signToken(user);

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tenantId: user.tenantId,
      tenant: user.tenant,
    },
    token,
  };
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "Usuario no encontrado");
  }

  const passwordOk = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!passwordOk) {
    throw new AppError(400, "INVALID_PASSWORD", "La contraseña actual no es correcta");
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash, sessionVersion: { increment: 1 } } });

  return { ok: true };
}

export async function acceptAdminAccessLink(input: { token: string; password: string }) {
  return acceptAdminAccess(input);
}
