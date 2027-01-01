import { type Request, type Response } from "express";
import {
  mediaAltSchema,
  mediaQuerySchema,
} from "@unyx-commerce/shared-schemas";
import { resolveSiteScope } from "./scope.js";
import { getActor, getParam } from "./cms.utils.js";
import * as mediaService from "./media.service.js";

async function scopeFrom(req: Request) {
  return resolveSiteScope(getActor(req), {
    siteId: req.query.siteId,
    tenantId: req.query.tenantId,
  });
}

export async function list(req: Request, res: Response) {
  const actor = getActor(req);
  const query = mediaQuerySchema.parse(req.query);
  const scope = await resolveSiteScope(actor, {
    siteId: query.siteId,
    tenantId: query.tenantId,
  });
  res.json(await mediaService.listMedia(scope, query));
}

export async function references(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  res.json(await mediaService.getMediaReferences(scope, getParam(req, "id")));
}

export async function upload(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  const { altText } = mediaAltSchema.parse({
    altText: typeof req.body?.altText === "string" ? req.body.altText : "",
  });
  res.status(201).json(await mediaService.createMedia(scope, req.file, altText));
}

export async function updateAlt(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  const { altText } = mediaAltSchema.parse(req.body);
  res.json(await mediaService.updateMediaAlt(scope, getParam(req, "id"), altText));
}

export async function replace(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  res.json(await mediaService.replaceMedia(scope, getParam(req, "id"), req.file));
}

export async function remove(req: Request, res: Response) {
  const scope = await scopeFrom(req);
  res.json(await mediaService.deleteMedia(scope, getParam(req, "id"), getActor(req).id));
}
