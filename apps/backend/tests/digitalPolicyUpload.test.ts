import { describe, expect, it } from "vitest";
import { resolveDigitalPolicy, DEFAULT_TEST_DIGITAL_POLICY } from "../src/modules/commerce/fulfillment.service.js";
import { validateDigitalFile } from "../src/modules/commerce/commerce.service.js";
import { digitalPolicySchema, productInputSchema } from "../src/modules/commerce/commerce.schemas.js";

const MB = 1024 * 1024;
function fakeFile(name: string, mime: string, buffer: Buffer): Express.Multer.File {
  return {
    fieldname: "file",
    originalname: name,
    encoding: "7bit",
    mimetype: mime,
    size: buffer.length,
    buffer,
    destination: "",
    filename: "",
    path: "",
    stream: undefined as never,
  };
}
function pdf(sizeBytes: number): Buffer {
  const buffer = Buffer.alloc(sizeBytes, 0x20);
  Buffer.from("%PDF-1.7\n").copy(buffer, 0);
  return buffer;
}

describe("FIX-06 — política de entrega digital", () => {
  it("usa la política de prueba por defecto cuando no hay configuración", () => {
    expect(resolveDigitalPolicy({})).toEqual({ ...DEFAULT_TEST_DIGITAL_POLICY });
  });

  it("interpreta vacío/ilimitado (null), cero y límite numérico", () => {
    expect(resolveDigitalPolicy({ digitalPolicy: { maxDownloads: null, accessPeriodDays: null } })).toMatchObject({
      maxDownloads: null,
      accessPeriodDays: null,
      isDefaultTestPolicy: false,
    });
    expect(resolveDigitalPolicy({ digitalPolicy: { maxDownloads: 0, accessPeriodDays: 0 } })).toMatchObject({
      maxDownloads: 0,
      accessPeriodDays: 0,
    });
    expect(resolveDigitalPolicy({ digitalPolicy: { maxDownloads: 3, accessPeriodDays: 30, linkTtlMinutes: 120 } })).toMatchObject({
      maxDownloads: 3,
      accessPeriodDays: 30,
      linkTtlMinutes: 120,
    });
  });

  it("usa columnas del DigitalAsset como compatibilidad cuando el producto no tiene política", () => {
    expect(resolveDigitalPolicy({}, { maxDownloads: 5, accessPeriodDays: 10 })).toMatchObject({
      maxDownloads: 5,
      accessPeriodDays: 10,
      isDefaultTestPolicy: false,
    });
  });

  it("valida la política en el esquema de producto y rechaza valores negativos o no enteros", () => {
    expect(digitalPolicySchema.safeParse({ maxDownloads: 0, accessPeriodDays: null }).success).toBe(true);
    expect(digitalPolicySchema.safeParse({ maxDownloads: -1 }).success).toBe(false);
    expect(digitalPolicySchema.safeParse({ accessPeriodDays: 1.5 }).success).toBe(false);
    const base = {
      name: "Guía", slug: "guia", sku: "G-1", type: "DIGITAL", shortDescription: "", description: "", primaryImageId: null,
      priceCents: null, compareAtPriceCents: null, currency: "USD", taxConfig: null, availability: "AVAILABLE", visible: true,
      featured: false, sortOrder: 0, categoryIds: [], images: [], variants: [], relatedProductIds: [],
    };
    expect(productInputSchema.safeParse({ ...base, attributes: { digitalPolicy: { maxDownloads: 3, accessPeriodDays: 30 } } }).success).toBe(true);
    expect(productInputSchema.safeParse({ ...base, attributes: { digitalPolicy: { maxDownloads: -2 } } }).success).toBe(false);
    expect(productInputSchema.safeParse({ ...base, attributes: { digitalPolicy: { unexpected: true } } }).success).toBe(false);
  });
});

describe("FIX-07 — límites diferenciados y validación de archivos digitales", () => {
  const limits = { digitalPdfMaxUploadMb: 1, digitalOtherMaxUploadMb: 1 };

  it("acepta PDF exactamente en el límite y rechaza un byte por encima", () => {
    expect(validateDigitalFile(fakeFile("guia.pdf", "application/pdf", pdf(MB)), limits)).toBe(".pdf");
    expect(() => validateDigitalFile(fakeFile("guia.pdf", "application/pdf", pdf(MB + 1)), limits)).toThrowError(/1 MB/);
  });

  it("aplica límite separado a formatos digitales no PDF", () => {
    expect(validateDigitalFile(fakeFile("guia.txt", "text/plain", Buffer.alloc(MB, 0x41)), limits)).toBe(".txt");
    expect(() => validateDigitalFile(fakeFile("guia.txt", "text/plain", Buffer.alloc(MB + 1, 0x41)), limits)).toThrowError(/1 MB/);
  });

  it("rechaza MIME inválido, archivo corrupto y archivo vacío", () => {
    expect(() => validateDigitalFile(fakeFile("guia.exe", "application/octet-stream", Buffer.from("MZ")), limits)).toThrowError(/Formatos admitidos/);
    expect(() => validateDigitalFile(fakeFile("guia.pdf", "image/jpeg", pdf(100)), limits)).toThrowError(/Extensión y tipo MIME/);
    expect(() => validateDigitalFile(fakeFile("guia.pdf", "application/pdf", Buffer.from("no-es-pdf")), limits)).toThrowError(/no corresponde a un PDF/i);
    expect(() => validateDigitalFile(fakeFile("guia.pdf", "application/pdf", Buffer.alloc(0)), limits)).toThrowError(/vacío/);
  });
});
