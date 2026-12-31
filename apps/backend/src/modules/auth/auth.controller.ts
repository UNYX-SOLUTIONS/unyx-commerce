import { type Request, type Response } from "express";
import { adminAccessAcceptSchema, changePasswordSchema, loginSchema } from "@unyx-commerce/shared-schemas";
import * as authService from "./auth.service.js";

export async function login(req: Request, res: Response) {
  const credentials = loginSchema.parse(req.body);
  res.json(await authService.login(credentials));
}

export async function me(req: Request, res: Response) {
  res.json({ user: req.user });
}

export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
  res.json(await authService.changePassword(req.user!.id, currentPassword, newPassword));
}

export async function acceptAdminAccess(req: Request, res: Response) {
  const input = adminAccessAcceptSchema.parse(req.body);
  res.json(await authService.acceptAdminAccessLink(input));
}
