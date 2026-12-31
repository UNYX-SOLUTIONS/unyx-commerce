import { type Request, type Response } from "express";
import {
  tenantCreateSchema,
  tenantQuerySchema,
  tenantUpdateSchema,
} from "@unyx-commerce/shared-schemas";
import { AppError } from "../../middleware/errorHandler.js";
import * as tenantsService from "./tenants.service.js";

function getParam(req: Request, name: string): string {
  const value = req.params[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function getActor(req: Request) {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "No autorizado");
  }
  return req.user;
}

export async function list(req: Request, res: Response) {
  const query = tenantQuerySchema.parse(req.query);
  const data = await tenantsService.listTenants(getActor(req), query);
  res.json({ data });
}

export async function get(req: Request, res: Response) {
  res.json(await tenantsService.getTenant(getActor(req), getParam(req, "id")));
}

export async function create(req: Request, res: Response) {
  const parsed = tenantCreateSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  res.status(201).json(await tenantsService.createTenant(parsed.data, getActor(req).id));
}

export async function update(req: Request, res: Response) {
  const parsed = tenantUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  res.json(await tenantsService.updateTenant(getActor(req), getParam(req, "id"), parsed.data, getActor(req).id));
}
