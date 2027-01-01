import os from "node:os";
import path from "node:path";
import { env } from "./env.js";

export function getPrivateUploadRoot(): string {
  const configured = env.PRIVATE_UPLOAD_DIR;
  if (configured) return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
  return path.resolve(getUploadRoot(), "..", "commerce-private");
}

export function getUploadRoot(): string {
  return path.isAbsolute(env.UPLOAD_DIR)
    ? env.UPLOAD_DIR
    : path.resolve(process.cwd(), env.UPLOAD_DIR);
}

export function getUploadTempRoot(): string {
  return path.join(os.tmpdir(), "unyx-commerce-uploads");
}
