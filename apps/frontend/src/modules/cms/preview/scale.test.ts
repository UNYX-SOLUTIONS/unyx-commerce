import { describe, expect, it } from "vitest";

import {
  DEFAULT_PREVIEW_DEVICES,
  formatViewport,
  resolvePreviewDevices,
} from "./devices";
import {
  clampPreviewScale,
  computeFitScale,
  formatZoomPercent,
  stepPreviewScale,
} from "./scale";

describe("dimensiones de vista previa", () => {
  it("expone las dimensiones virtuales de referencia", () => {
    expect(DEFAULT_PREVIEW_DEVICES.desktop).toMatchObject({ width: 1440, height: 900 });
    expect(DEFAULT_PREVIEW_DEVICES.tablet).toMatchObject({ width: 768, height: 1024 });
    expect(DEFAULT_PREVIEW_DEVICES.mobile).toMatchObject({ width: 390, height: 844 });
    expect(formatViewport(DEFAULT_PREVIEW_DEVICES.desktop)).toBe("1440 × 900 px");
  });

  it("permite sobrescribir dimensiones por renderer sin duplicar el resto", () => {
    const devices = resolvePreviewDevices({ tablet: { width: 820, height: 1180 } });
    expect(devices.tablet).toMatchObject({ width: 820, height: 1180, label: "Tablet" });
    expect(devices.desktop).toMatchObject({ width: 1440, height: 900 });
    expect(devices.mobile).toMatchObject({ width: 390, height: 844 });
  });
});

describe("escala proporcional de vista previa", () => {
  it("ajusta escritorio al ancho disponible sin ampliar por encima de 100%", () => {
    const desktop = DEFAULT_PREVIEW_DEVICES.desktop;
    expect(computeFitScale(720, 588, desktop)).toBeCloseTo(0.5);
    expect(computeFitScale(2000, 2000, desktop)).toBe(1);
  });

  it("ajusta tablet y móvil considerando ancho y alto disponibles", () => {
    expect(computeFitScale(430, 588, DEFAULT_PREVIEW_DEVICES.tablet)).toBeCloseTo(
      430 / 768
    );
    expect(computeFitScale(430, 588, DEFAULT_PREVIEW_DEVICES.mobile)).toBeCloseTo(
      588 / 844
    );
  });

  it("limita el zoom y usa pasos proporcionales", () => {
    expect(clampPreviewScale(0.01)).toBe(0.1);
    expect(clampPreviewScale(9)).toBe(2);
    expect(stepPreviewScale(0.5, "in")).toBeCloseTo(0.625);
    expect(stepPreviewScale(0.5, "out")).toBeCloseTo(0.4);
    expect(formatZoomPercent(0.5)).toBe("50%");
  });
});
