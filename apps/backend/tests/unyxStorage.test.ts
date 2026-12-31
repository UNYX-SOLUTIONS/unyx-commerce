import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UnyxStorageProvider } from "../src/storage/storage.provider.js";
import { startUnyxStorageMock, type UnyxMockState } from "./helpers/unyxStorageMock.js";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const KEY_A = "unyx_dev_contract_key_a";
let mock: UnyxMockState;

beforeAll(async () => {
  mock = await startUnyxStorageMock({ apiKeys: { [KEY_A]: PROJECT_A } });
});
afterAll(async () => {
  await mock.close();
});

describe("Fase 9A.1 - adaptador UNYX Storage según contrato real (mock contractual)", () => {
  it("sube por multipart con X-API-Key e Idempotency-Key, descarga, stats y elimina", async () => {
    const provider = new UnyxStorageProvider({ baseUrl: mock.url, apiKey: KEY_A, projectId: PROJECT_A, timeoutMs: 5000 });
    const bytes = Buffer.from("imagen-ficticia");
    const result = await provider.put("public", "tenant/site/img.png", bytes, {
      contentType: "image/png",
      originalName: "hero.png",
      externalEntityType: "media_asset",
      externalEntityId: "media-1",
      metadata: { alt: "Hero" },
    });
    expect(result.remoteId).toBeTruthy();
    expect(result.checksum).toMatch(/^[a-f0-9]{64}$/);
    const upload = mock.uploads.at(-1)!;
    expect(upload.headers["x-api-key"]).toBe(KEY_A);
    expect(String(upload.headers["idempotency-key"])).toMatch(/^uc-[a-f0-9]{48}$/);
    expect(upload.fields.category).toBe("catalog");
    expect(upload.fields.external_module).toBe("unyx-commerce");
    expect(upload.fields.external_entity_type).toBe("media_asset");
    expect(upload.fields.external_entity_id).toBe("media-1");
    expect(JSON.parse(upload.fields.metadata!)).toMatchObject({ logical_key: "tenant/site/img.png", visibility: "public", alt: "Hero" });
    expect(upload.filename).toBe("hero.png");
    expect(mock.requests.every((request) => !request.url.includes(KEY_A))).toBe(true);

    const downloaded = await provider.get("public", "tenant/site/img.png", { remoteId: result.remoteId });
    expect(downloaded).toEqual(bytes);
    const stats = await provider.stats();
    expect(stats).toMatchObject({ projectId: PROJECT_A, fileCount: 1, storedBytes: bytes.length });
    expect((await provider.healthCheck()).ok).toBe(true);
    expect(JSON.stringify(provider.describe())).not.toContain(KEY_A);

    await provider.delete("public", "tenant/site/img.png", { remoteId: result.remoteId });
    expect((await provider.stats())?.fileCount).toBe(0);
  });

  it("es idempotente en reintentos y mapea errores de autenticación, proyecto y disponibilidad", async () => {
    const provider = new UnyxStorageProvider({ baseUrl: mock.url, apiKey: KEY_A, projectId: PROJECT_A, timeoutMs: 5000 });
    const bytes = Buffer.from("pdf-privado");
    const first = await provider.put("private", "tenant/site/product/doc.pdf", bytes, { contentType: "application/pdf", originalName: "doc.pdf" });
    const uploadsBefore = mock.uploads.length;
    const replay = await provider.put("private", "tenant/site/product/doc.pdf", bytes, { contentType: "application/pdf", originalName: "doc.pdf" });
    expect(replay.remoteId).toBe(first.remoteId);
    expect(mock.uploads.length).toBe(uploadsBefore);
    const upload = mock.uploads.at(-1)!;
    expect(upload.fields.category).toBe("general_document");

    const badKey = new UnyxStorageProvider({ baseUrl: mock.url, apiKey: "unyx_dev_wrong_key", projectId: PROJECT_A, timeoutMs: 5000 });
    await expect(badKey.put("public", "t/s/x.png", bytes, { contentType: "image/png" })).rejects.toMatchObject({ code: "UNYX_STORAGE_AUTH_ERROR" });

    const wrongProject = new UnyxStorageProvider({ baseUrl: mock.url, apiKey: KEY_A, projectId: "22222222-2222-4222-8222-222222222222", timeoutMs: 5000 });
    await expect(wrongProject.stats()).rejects.toMatchObject({ code: "UNYX_STORAGE_PROJECT_MISMATCH" });
    expect((await wrongProject.healthCheck()).ok).toBe(false);

    mock.failNextUploads = 1;
    await expect(provider.put("public", "t/s/retry.png", Buffer.from("retry"), { contentType: "image/png" })).rejects.toMatchObject({ code: "UNYX_STORAGE_UNAVAILABLE" });

    const offline = new UnyxStorageProvider({ baseUrl: "http://127.0.0.1:1", apiKey: KEY_A, projectId: PROJECT_A, timeoutMs: 500 });
    await expect(offline.put("public", "t/s/offline.png", Buffer.from("offline"), { contentType: "image/png" })).rejects.toMatchObject({ code: "UNYX_STORAGE_UNAVAILABLE" });
  });
});
