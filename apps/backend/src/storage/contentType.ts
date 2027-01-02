const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
};

/**
 * Determina el Content-Type a partir del contenido binario real.
 * Si los bytes no coinciden con una firma conocida, usa la extensión como respaldo.
 */
export function detectContentType(buffer: Buffer | Uint8Array | undefined | null, fallbackName = ""): string {
  const bytes = buffer ?? Buffer.alloc(0);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes.length >= 12 &&
    Buffer.from(bytes.subarray(0, 4)).toString("ascii") === "RIFF" &&
    Buffer.from(bytes.subarray(8, 12)).toString("ascii") === "WEBP"
  ) return "image/webp";
  if (bytes.length >= 6) {
    const signature = Buffer.from(bytes.subarray(0, 6)).toString("ascii");
    if (signature === "GIF87a" || signature === "GIF89a") return "image/gif";
  }
  if (bytes.length >= 5 && Buffer.from(bytes.subarray(0, 5)).toString("ascii") === "%PDF-") return "application/pdf";
  const lower = fallbackName.toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot >= 0) {
    const byExt = MIME_BY_EXT[lower.slice(dot)];
    if (byExt) return byExt;
  }
  return "application/octet-stream";
}

export async function detectFileContentType(filePath: string, fallbackName = ""): Promise<string> {
  const { open } = await import("node:fs/promises");
  const handle = await open(filePath, "r");
  try {
    const header = Buffer.alloc(32);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return detectContentType(header.subarray(0, bytesRead), fallbackName);
  } finally {
    await handle.close();
  }
}

export function extensionForContentType(contentType: string): string {
  const entry = Object.entries(MIME_BY_EXT).find(([, mime]) => mime === contentType);
  return entry?.[0] ?? "";
}
