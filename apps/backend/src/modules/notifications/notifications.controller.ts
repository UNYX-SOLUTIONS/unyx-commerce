import { type Request, type Response } from "express";
import { AppError } from "../../middleware/errorHandler.js";
import { getActor, getParam } from "../cms/cms.utils.js";
import { resolveSiteScope } from "../cms/scope.js";
import * as service from "./notifications.service.js";
import { templateDataSchema } from "./notifications.templates.js";
import type { PaymentScope } from "../payments/payments.service.js";

async function adminScope(req: Request): Promise<PaymentScope> {
  const siteId = typeof req.query.siteId === "string" ? req.query.siteId : "";
  if (!siteId) throw new AppError(400, "SITE_REQUIRED", "Debe indicar el sitio web");
  const scope = await resolveSiteScope(getActor(req), { siteId, tenantId: req.query.tenantId });
  return { tenantId: scope.tenantId, siteId: scope.siteId };
}
export async function listTemplates(req: Request, res: Response) { res.json({ data: await service.listTemplates(await adminScope(req)), events: service.TEMPLATE_EVENTS }); }
export async function getTemplate(req: Request, res: Response) { res.json(await service.getTemplate(await adminScope(req), getParam(req, "id"))); }
export async function saveDraft(req: Request, res: Response) { const actor = getActor(req); res.json(await service.saveTemplateDraft(await adminScope(req), actor.id, getParam(req, "id"), req.body?.data ?? req.body)); }
export async function publish(req: Request, res: Response) { const actor = getActor(req); res.json(await service.publishTemplate(await adminScope(req), actor.id, getParam(req, "id"), req.body?.data)); }
export async function restore(req: Request, res: Response) { const actor = getActor(req); res.json(await service.restoreTemplateRevision(await adminScope(req), actor.id, getParam(req, "id"), getParam(req, "revisionId"))); }
export async function preview(req: Request, res: Response) { res.json(await service.previewTemplate(await adminScope(req), req.body?.data ? templateDataSchema.parse(req.body.data) : req.body)); }
export async function sendTest(req: Request, res: Response) { const to = typeof req.body?.to === "string" && req.body.to ? req.body.to : "prueba@demo.invalid"; res.json(await service.sendTemplateTest(await adminScope(req), getParam(req, "id"), to)); }
export async function rules(req: Request, res: Response) { res.json({ data: await service.listRules(await adminScope(req)) }); }
export async function updateRule(req: Request, res: Response) { const actor = getActor(req); res.json(await service.updateRule(await adminScope(req), actor.id, getParam(req, "event"), { enabled: typeof req.body?.enabled === "boolean" ? req.body.enabled : undefined, config: req.body?.config && typeof req.body.config === "object" ? req.body.config : undefined })); }
export async function getMail(req: Request, res: Response) { res.json({ config: await service.getMailConfig(await adminScope(req)) }); }
export async function saveMail(req: Request, res: Response) { const actor = getActor(req); res.json(await service.saveMailConfig(await adminScope(req), actor.id, req.body)); }
export async function testMail(req: Request, res: Response) { const to = typeof req.body?.to === "string" && req.body.to ? req.body.to : "prueba@demo.invalid"; res.json(await service.testMailConfig(await adminScope(req), to)); }
export async function deliveries(req: Request, res: Response) {
  const q = { status: typeof req.query.status === "string" ? req.query.status : undefined, search: typeof req.query.search === "string" ? req.query.search : undefined, page: Math.max(1, Number(req.query.page ?? 1)), pageSize: Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20))) };
  res.json(await service.listDeliveries(await adminScope(req), q));
}
