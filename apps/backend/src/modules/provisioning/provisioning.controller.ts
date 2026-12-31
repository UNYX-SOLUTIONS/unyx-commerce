import { type Request, type Response } from "express";
import {
  adminInviteSchema,
  adminUpdateSchema,
  siteCreateSchema,
  siteModulesUpdateSchema,
  siteUpdateSchema,
  storefrontCredentialCreateSchema,
  storefrontCredentialRotateSchema,
} from "@unyx-commerce/shared-schemas";
import { AppError } from "../../middleware/errorHandler.js";
import { getActor, getParam } from "../cms/cms.utils.js";
import { MODULE_PROFILES } from "./siteModules.js";
import * as sitesService from "./sites.service.js";
import * as adminsService from "./admins.service.js";
import * as credentialsService from "./credentials.service.js";

export function profiles(_req: Request, res: Response) {
  res.json({ data: MODULE_PROFILES });
}

export async function listSites(req: Request, res: Response) {
  res.json({ data: await sitesService.listSites(getActor(req), getParam(req, "tenantId")) });
}

export async function getSite(req: Request, res: Response) {
  res.json(await sitesService.getSite(getActor(req), getParam(req, "tenantId"), getParam(req, "siteId")));
}

export async function createSite(req: Request, res: Response) {
  const parsed = siteCreateSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  const actor = getActor(req);
  res.status(201).json(await sitesService.createSite(actor, getParam(req, "tenantId"), parsed.data, actor.id));
}

export async function updateSite(req: Request, res: Response) {
  const parsed = siteUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  const actor = getActor(req);
  res.json(await sitesService.updateSite(actor, getParam(req, "tenantId"), getParam(req, "siteId"), parsed.data, actor.id));
}

export async function getSiteModules(req: Request, res: Response) {
  res.json(await sitesService.getSiteModulesForActor(getActor(req), getParam(req, "tenantId"), getParam(req, "siteId")));
}

export async function updateSiteModules(req: Request, res: Response) {
  const parsed = siteModulesUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  const actor = getActor(req);
  res.json(await sitesService.updateSiteModules(actor, getParam(req, "tenantId"), getParam(req, "siteId"), parsed.data, actor.id));
}

export async function listAdmins(req: Request, res: Response) {
  res.json({ data: await adminsService.listAdmins(getParam(req, "tenantId")) });
}

export async function inviteAdmin(req: Request, res: Response) {
  const parsed = adminInviteSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  res.status(201).json(await adminsService.inviteAdmin(getParam(req, "tenantId"), parsed.data, getActor(req).id));
}

export async function updateAdmin(req: Request, res: Response) {
  const parsed = adminUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  res.json(await adminsService.updateAdmin(getParam(req, "tenantId"), getParam(req, "userId"), parsed.data, getActor(req).id));
}

export async function resetAdminLink(req: Request, res: Response) {
  res.status(201).json(await adminsService.createResetLink(getParam(req, "tenantId"), getParam(req, "userId"), getActor(req).id));
}

export async function listCredentials(req: Request, res: Response) {
  res.json({ data: await credentialsService.listCredentials(getParam(req, "tenantId"), getParam(req, "siteId")) });
}

export async function createCredential(req: Request, res: Response) {
  const parsed = storefrontCredentialCreateSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  res.status(201).json(await credentialsService.createCredential(getParam(req, "tenantId"), getParam(req, "siteId"), parsed.data, getActor(req).id));
}

export async function rotateCredential(req: Request, res: Response) {
  const parsed = storefrontCredentialRotateSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues.map((issue) => issue.message).join("; "));
  res.json(await credentialsService.rotateCredential(getParam(req, "tenantId"), getParam(req, "siteId"), getParam(req, "credentialId"), parsed.data, getActor(req).id));
}

export async function revokeCredential(req: Request, res: Response) {
  res.json(await credentialsService.revokeCredential(getParam(req, "tenantId"), getParam(req, "siteId"), getParam(req, "credentialId"), getActor(req).id));
}
