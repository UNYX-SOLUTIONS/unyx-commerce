import { type Request, type Response } from "express";
import {
  pageCreateSchema,
  pageDraftSchema,
  pagePublishSchema,
  pageQuerySchema,
  pageUpdateMetaSchema,
  seoSchema,
} from "@unyx-commerce/shared-schemas";
import { resolveSiteScope } from "./scope.js";
import { getActor, getParam } from "./cms.utils.js";
import * as pagesService from "./pages.service.js";

async function scopeFrom(req: Request) {
  return resolveSiteScope(getActor(req), {
    siteId: req.query.siteId,
    tenantId: req.query.tenantId,
  });
}

export async function list(req: Request, res: Response) {
  const actor = getActor(req);
  const query = pageQuerySchema.parse(req.query);
  const scope = await resolveSiteScope(actor, {
    siteId: query.siteId,
    tenantId: query.tenantId,
  });
  res.json(await pagesService.listPages(scope, query));
}

export async function get(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  res.json(await pagesService.getPageDetail(scope, getParam(req, "id")));
}

export async function create(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await scopeFrom(req);
  const input = pageCreateSchema.parse(req.body);
  res.status(201).json(await pagesService.createPage(scope, actor.id, input));
}

export async function updateMeta(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  const input = pageUpdateMetaSchema.parse(req.body);
  res.json(await pagesService.updatePageMeta(scope, getParam(req, "id"), input));
}

export async function saveDraft(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await scopeFrom(req);
  const input = pageDraftSchema.parse(req.body);
  res.json(
    await pagesService.savePageDraft(scope, actor.id, getParam(req, "id"), input)
  );
}

export async function publish(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await scopeFrom(req);
  const input = pagePublishSchema.parse(req.body ?? {});
  res.json(await pagesService.publishPage(scope, actor.id, getParam(req, "id"), input));
}

export async function archive(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  res.json(await pagesService.archivePage(scope, getParam(req, "id")));
}

export async function restoreRevision(req: Request, res: Response) {
  const actor = getActor(req);
  const scope = await scopeFrom(req);
  res.json(
    await pagesService.restoreRevision(
      scope,
      actor.id,
      getParam(req, "id"),
      getParam(req, "revisionId")
    )
  );
}

export async function getRevision(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  res.json(
    await pagesService.getRevisionDetail(
      scope,
      getParam(req, "id"),
      getParam(req, "revisionId")
    )
  );
}

export async function updateSeo(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  const input = seoSchema.parse(req.body);
  res.json(await pagesService.updatePageSeo(scope, getParam(req, "id"), input));
}