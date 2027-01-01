import { describe, expect, it } from "vitest";
import { describeUploadError, getUploadTimeoutMs, isUploadCancelledError } from "./upload";

describe("FIX-07/09/10 — timeouts, cancelación y mensajes de carga", () => {
  it("separa el timeout de subida del timeout normal y lo escala por tamaño", () => {
    expect(getUploadTimeoutMs(19 * 1024)).toBeGreaterThanOrEqual(120_000);
    expect(getUploadTimeoutMs(8 * 1024 * 1024)).toBeGreaterThan(getUploadTimeoutMs(19 * 1024));
    expect(getUploadTimeoutMs(100 * 1024 * 1024)).toBeLessThanOrEqual(1_800_000);
  });

  it("detecta cancelaciones explícitas de axios/AbortController", () => {
    expect(isUploadCancelledError({ code: "ERR_CANCELED" })).toBe(true);
    expect(isUploadCancelledError({ name: "CanceledError" })).toBe(true);
    expect(isUploadCancelledError({ name: "AbortError" })).toBe(true);
    expect(isUploadCancelledError({ message: "request aborted" })).toBe(true);
    expect(isUploadCancelledError({ response: { status: 500 } })).toBe(false);
  });

  it("mapea errores accionables con límite, permisos, cuota, integridad y correlación", () => {
    expect(describeUploadError({ response: { data: { code: "DIGITAL_FILE_TOO_LARGE", error: "El archivo PDF supera el tamaño máximo permitido de 100 MB", requestId: "req-1" } } }, "x"))
      .toBe("El archivo PDF supera el tamaño máximo permitido de 100 MB [Ref: req-1]");
    expect(describeUploadError({ response: { status: 413, data: { code: "UNYX_STORAGE_FILE_TOO_LARGE", error: "El archivo excede el tamaño permitido por UNYX Storage" } } }, "x"))
      .toContain("tamaño");
    expect(describeUploadError({ response: { status: 502, data: { code: "UNYX_STORAGE_FORBIDDEN", error: "UNYX Storage rechazó la API Key o permisos del proyecto (HTTP 403)" } } }, "x"))
      .toContain("HTTP 403");
    expect(describeUploadError({ response: { data: { code: "UNYX_STORAGE_RATE_LIMITED", error: "reintenta" } } }, "x")).toBe("reintenta");
    expect(describeUploadError({ code: "ECONNABORTED" }, "x")).toContain("Tiempo de espera agotado");
    expect(describeUploadError({ code: "ERR_CANCELED" }, "x")).toContain("cancelada");
    expect(describeUploadError({ response: { data: { code: "UNYX_STORAGE_INTEGRITY_ERROR" } } }, "x")).toContain("integridad");
    expect(describeUploadError({ response: { data: { code: "UPLOAD_PERSISTENCE_FAILED", error: "no registrado", correlationId: "corr-2" } } }, "x")).toBe("no registrado [Ref: corr-2]");
  });
});
