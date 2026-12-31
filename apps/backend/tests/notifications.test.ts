import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES, renderEmailTemplate, templateDataSchema, validateTemplateVariables } from "../src/modules/notifications/notifications.templates.js";

const base = DEFAULT_TEMPLATES.find((t) => t.key === "DIGITAL_DELIVERY")!.data;
describe("plantillas de correo", () => {
  it("valida variables autorizadas y rechaza variables desconocidas", () => {
    expect(validateTemplateVariables(base)).toEqual([]);
    expect(validateTemplateVariables({ ...base, body: "Hola {{SECRET_TOKEN}}" })).toContain("Variable no permitida: SECRET_TOKEN");
    expect(templateDataSchema.parse({ ...base, colors: { ...base.colors, primary: "#390c0e" } }).colors.primary).toBe("#390c0e");
    expect(() => templateDataSchema.parse({ ...base, colors: { ...base.colors, primary: "rojo" } })).toThrow();
  });
  it("escapa variables en HTML y texto plano generado con identidad Pao", () => {
    const rendered = renderEmailTemplate(base, { CUSTOMER_NAME: "<script>alert(1)</script>", ORDER_NUMBER: "ORD-1", TOTAL: "24.00", CURRENCY: "USD", ORDER_DATE: "hoy", PAYMENT_STATUS: "PAID", STORE_NAME: "Pao Barzallo", SUPPORT_EMAIL: "info@paobarzallo.com", SITE_URL: "https://example.invalid", DOWNLOAD_URL: "https://example.invalid/descarga", ORDER_URL: "https://example.invalid/order" }, { PRODUCTS_LIST: "<ul><li>Guía</li></ul>", DOWNLOAD_LINKS: "<a href='#'>Descargar</a>" });
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).toContain("#390c0e");
    expect(rendered.html).toContain("Tu próxima aventura comienza aquí.");
    expect(rendered.text).toContain("ORD-1");
    expect(rendered.text).not.toContain("<ul>");
  });
  it("no usa URLs de botón que no sean http/https", () => {
    const rendered = renderEmailTemplate({ ...base, buttonLabel: "Peligro", buttonVariable: "DOWNLOAD_URL" }, { CUSTOMER_NAME: "X", ORDER_NUMBER: "O", TOTAL: "1", CURRENCY: "USD", ORDER_DATE: "h", PAYMENT_STATUS: "PAID", STORE_NAME: "P", SUPPORT_EMAIL: "a@b.co", SITE_URL: "https://x.invalid", DOWNLOAD_URL: "javascript:alert(1)", ORDER_URL: "#" }, {});
    expect(rendered.html).not.toContain("javascript:");
  });
  it("incluye las plantillas transaccionales y de reservas con variables autorizadas", () => {
    expect(DEFAULT_TEMPLATES.map((t) => t.key)).toEqual([
      "ORDER_RECEIVED", "PAYMENT_CONFIRMED", "DIGITAL_DELIVERY", "ORDER_CANCELLED", "ACCOUNT_VERIFICATION", "PASSWORD_RESET", "PASSWORD_CHANGED", "DOWNLOAD_ACCESS_RENEWED",
      "BOOKING_RECEIVED", "BOOKING_CONFIRMED", "BOOKING_RESCHEDULED", "BOOKING_CANCELLED", "BOOKING_REMINDER", "BOOKING_MEETING_LINK", "BOOKING_FOLLOW_UP",
    ]);
    expect(DEFAULT_TEMPLATES.find((t) => t.key === "PASSWORD_RESET")?.mandatory).toBe(true);
    expect(DEFAULT_TEMPLATES.find((t) => t.key === "ACCOUNT_VERIFICATION")?.mandatory).toBe(true);
    for (const template of DEFAULT_TEMPLATES) {
      expect(validateTemplateVariables(template.data)).toEqual([]);
      expect(() => templateDataSchema.parse(template.data)).not.toThrow();
    }
  });
});
