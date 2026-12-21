import { type Request, type Response } from "express";
import { footerGlobalSchema, headerGlobalSchema, seoSchema } from "@unyx-commerce/shared-schemas";
import { resolveSiteScope } from "./scope.js";
import { getActor, getParam } from "./cms.utils.js";
import * as service from "./globals.service.js";
import type { GlobalKey } from "./globals.service.js";
import { AppError } from "../../middleware/errorHandler.js";

function parseKey(value: string): GlobalKey {
  const key = value.toUpperCase();
  if (key === "HEADER" || key === "FOOTER" || key === "SEO") return key;
  throw new AppError(404, "GLOBAL_NOT_FOUND", "Contenido global no encontrado");
}
function queryScope(req: Request) {
  return resolveSiteScope(getActor(req), { siteId: req.query.siteId, tenantId: req.query.tenantId });
}
function parseData(key: GlobalKey, body: unknown) {
  const data = (body as { data?: unknown } | undefined)?.data;
  if (key === "HEADER") return headerGlobalSchema.parse(data);
  if (key === "FOOTER") return footerGlobalSchema.parse(data);
  return seoSchema.parse(data);
}

export async function list(req: Request, res: Response) {
  res.json(await service.listGlobals(await queryScope(req)));
}
export async function get(req: Request, res: Response) {
  res.json(await service.getGlobal(await queryScope(req), parseKey(getParam(req, "key"))));
}
export async function update(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await queryScope(req);
  const key = parseKey(getParam(req, "key"));
  const data = parseData(key, req.body);
  const expected = (req.body as { expectedDraftRevisionId?: string } | undefined)?.expectedDraftRevisionId;
  res.json(await service.saveGlobalDraft(scope, actor.id, key, data, expected));
}
export async function publish(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await queryScope(req);
  const key = parseKey(getParam(req, "key"));
  const body = (req.body ?? {}) as { data?: unknown; expectedDraftRevisionId?: string };
  const data = body.data !== undefined ? parseData(key, body) : undefined;
  res.json(await service.publishGlobal(scope, actor.id, key, data, body.expectedDraftRevisionId));
}
export async function restore(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await queryScope(req);
  const key = parseKey(getParam(req, "key"));
  res.json(await service.restoreGlobalRevision(scope, actor.id, key, getParam(req, "revisionId")));
}
