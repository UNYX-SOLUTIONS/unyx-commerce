import { z } from "zod";

export const TEMPLATE_EVENTS = ["ORDER_RECEIVED", "PAYMENT_CONFIRMED", "DIGITAL_DELIVERY", "ORDER_CANCELLED", "ACCOUNT_VERIFICATION", "PASSWORD_RESET", "PASSWORD_CHANGED", "DOWNLOAD_ACCESS_RENEWED", "BOOKING_RECEIVED", "BOOKING_CONFIRMED", "BOOKING_RESCHEDULED", "BOOKING_CANCELLED", "BOOKING_REMINDER", "BOOKING_MEETING_LINK", "BOOKING_FOLLOW_UP"] as const;
export type TemplateEvent = (typeof TEMPLATE_EVENTS)[number];
export const ALLOWED_VARIABLES = ["CUSTOMER_NAME", "ORDER_NUMBER", "ORDER_DATE", "PRODUCT_NAME", "TOTAL", "CURRENCY", "PAYMENT_STATUS", "PRODUCTS_LIST", "DOWNLOAD_LINKS", "ORDER_URL", "DOWNLOAD_URL", "VERIFY_URL", "RESET_URL", "STORE_NAME", "SUPPORT_EMAIL", "SITE_URL", "BOOKING_NUMBER", "BOOKING_DATE", "BOOKING_TIME", "BOOKING_TIMEZONE", "BOOKING_DURATION", "BOOKING_MODALITY", "BOOKING_SERVICE", "BOOKING_STATUS", "BOOKING_URL", "MEETING_URL", "BOOKING_INSTRUCTIONS"] as const;
const URL_VARIABLES = ["ORDER_URL", "DOWNLOAD_URL", "VERIFY_URL", "RESET_URL", "SITE_URL", "BOOKING_URL", "MEETING_URL"] as const;
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color inválido");
export const templateDataSchema = z.object({
  subject: z.string().trim().min(1).max(180),
  preheader: z.string().trim().max(200).default(""),
  heading: z.string().trim().min(1).max(180),
  body: z.string().trim().min(1).max(4000),
  secondaryText: z.string().trim().max(600).default(""),
  buttonLabel: z.string().trim().max(80).default(""),
  buttonVariable: z.enum(["NONE", ...URL_VARIABLES]).default("NONE"),
  footerText: z.string().trim().max(600).default(""),
  signature: z.string().trim().max(120).default(""),
  contactEmail: z.string().trim().email(),
  colors: z.object({ primary: hex, accent: hex, background: hex, text: hex }).strict(),
  logoMediaId: z.string().trim().min(1).max(64).nullable().optional(),
  headerImageMediaId: z.string().trim().min(1).max(64).nullable().optional(),
}).strict();
export type TemplateData = z.infer<typeof templateDataSchema>;

export function validateTemplateVariables(data: TemplateData): string[] {
  const errors: string[] = [];
  for (const field of ["subject", "preheader", "heading", "body", "secondaryText", "footerText", "signature"] as const) {
    const matches = data[field].match(/\{\{\{?\s*([A-Z0-9_]+)\s*\}\}\}?/g) ?? [];
    for (const token of matches) {
      const name = token.replace(/[{}]/g, "").trim();
      if (!(ALLOWED_VARIABLES as readonly string[]).includes(name)) errors.push(`Variable no permitida: ${name}`);
    }
  }
  return [...new Set(errors)];
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function renderTextValue(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (_m, name: string) => vars[name] ?? "");
}
function renderHtmlValue(text: string, vars: Record<string, string>, trustedHtml: Record<string, string> = {}): string {
  return text.replace(/\{\{\{\s*([A-Z0-9_]+)\s*\}\}\}/g, (_m, name: string) => trustedHtml[name] ?? "").replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (_m, name: string) => escapeHtml(vars[name] ?? ""));
}
export function renderEmailTemplate(data: TemplateData, vars: Record<string, string>, trustedHtml: Record<string, string> = {}, assets: { logoUrl?: string | null; headerImageUrl?: string | null } = {}) {
  const subject = renderTextValue(data.subject, vars);
  const preheader = renderTextValue(data.preheader, vars);
  const heading = renderHtmlValue(data.heading, vars);
  const bodyHtml = renderHtmlValue(data.body, vars, trustedHtml).replace(/\n/g, "<br />");
  const secondary = renderHtmlValue(data.secondaryText, vars).replace(/\n/g, "<br />");
  const footer = renderHtmlValue(data.footerText, vars).replace(/\n/g, "<br />");
  const signature = renderHtmlValue(data.signature, vars);
  const buttonUrl = data.buttonVariable === "NONE" ? "" : vars[data.buttonVariable] ?? "";
  const safeButtonUrl = /^https?:\/\//i.test(buttonUrl) ? escapeHtml(buttonUrl) : "";
  const button = data.buttonLabel && safeButtonUrl ? `<tr><td style="padding:24px 32px 8px"><a href="${safeButtonUrl}" style="display:inline-block;background:${data.colors.primary};color:${data.colors.accent};padding:14px 22px;text-decoration:none;font-weight:700;border-radius:4px">${escapeHtml(data.buttonLabel)}</a></td></tr>` : "";
  const logo = assets.logoUrl ? `<img src="${escapeHtml(assets.logoUrl)}" alt="Logo" style="height:36px;display:block;margin-bottom:12px" />` : "";
  const headerImage = assets.headerImageUrl ? `<img src="${escapeHtml(assets.headerImageUrl)}" alt="" style="width:100%;max-width:600px;display:block;border-radius:4px 4px 0 0" />` : "";
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${escapeHtml(subject)}</title></head><body style="margin:0;background:${data.colors.background};font-family:Georgia,'Times New Roman',serif;color:${data.colors.text}"><div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preheader)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${data.colors.background};padding:24px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:6px;overflow:hidden">${headerImage}<tr><td style="padding:28px 32px 8px">${logo}<h1 style="margin:14px 0 0;font-size:30px;line-height:1.15;color:${data.colors.primary}">${heading}</h1></td></tr><tr><td style="padding:12px 32px 4px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:${data.colors.text}">${bodyHtml}</td></tr>${secondary ? `<tr><td style="padding:12px 32px 4px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#5b5552">${secondary}</td></tr>` : ""}${button}<tr><td style="padding:20px 32px 28px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#6b6461">${signature ? `<p style="margin:0 0 8px">${signature}</p>` : ""}${footer ? `<p style="margin:0 0 8px">${footer}</p>` : ""}<p style="margin:0"><a href="mailto:${escapeHtml(data.contactEmail)}" style="color:${data.colors.primary}">${escapeHtml(data.contactEmail)}</a></p></td></tr></table></td></tr></table></body></html>`;
  const textLines = [heading, "", renderTextValue(data.body, vars), secondary ? `\n${renderTextValue(data.secondaryText, vars)}` : "", buttonUrl && data.buttonLabel ? `\n${data.buttonLabel}: ${buttonUrl}` : "", signature ? `\n${renderTextValue(data.signature, vars)}` : "", footer ? `\n${renderTextValue(data.footerText, vars)}` : "", `\n${data.contactEmail}`];
  return { subject, preheader, html, text: textLines.join("\n") };
}

const paoColors = { primary: "#390c0e", accent: "#F5ECC7", background: "#f6f2eb", text: "#282322" };
function tpl(key: TemplateEvent, name: string, subject: string, heading: string, body: string, buttonLabel = "", buttonVariable: TemplateData["buttonVariable"] = "NONE", extra: Partial<TemplateData> = {}): { key: TemplateEvent; name: string; data: TemplateData } {
  return { key, name, data: { subject, preheader: heading, heading, body, secondaryText: "", buttonLabel, buttonVariable, footerText: "Pao Barzallo · Viajes, negocios y una vida llena de posibilidades.", signature: "Pao Barzallo.", contactEmail: "info@paobarzallo.com", colors: paoColors, logoMediaId: null, headerImageMediaId: null, ...extra } };
}
export const DEFAULT_TEMPLATES: Array<{ key: TemplateEvent; name: string; data: TemplateData; mandatory: boolean }> = [
  { ...tpl("ORDER_RECEIVED", "Pedido recibido", "Recibimos tu pedido {{ORDER_NUMBER}}", "Tu pedido está en camino.", "Hola {{CUSTOMER_NAME}},\n\nRecibimos tu pedido {{ORDER_NUMBER}} del {{ORDER_DATE}} por un total de {{TOTAL}} {{CURRENCY}}.\n\nProductos:\n{{PRODUCTS_LIST}}\n\nEstado del pago: {{PAYMENT_STATUS}}.", "Ver mi pedido", "ORDER_URL"), mandatory: false },
  { ...tpl("PAYMENT_CONFIRMED", "Confirmación de pago", "Pago confirmado · {{ORDER_NUMBER}}", "Pago confirmado.", "Hola {{CUSTOMER_NAME}},\n\nConfirmamos el pago de tu pedido {{ORDER_NUMBER}} por {{TOTAL}} {{CURRENCY}}.", "Ver mi pedido", "ORDER_URL"), mandatory: true },
  { ...tpl("DIGITAL_DELIVERY", "Entrega de productos digitales", "Tu próxima aventura comienza aquí · {{ORDER_NUMBER}}", "Tu próxima aventura comienza aquí.", "Hola {{CUSTOMER_NAME}},\n\nGracias por tu compra. Tu pedido {{ORDER_NUMBER}} por {{TOTAL}} {{CURRENCY}} ya está disponible.\n\nProductos adquiridos:\n{{PRODUCTS_LIST}}\n\nDescargas autorizadas:\n{{DOWNLOAD_LINKS}}\n\nEste enlace es personal y temporal. No adjuntamos los archivos por correo.", "Descargar mi compra", "DOWNLOAD_URL", { secondaryText: "Si el enlace expira, puedes solicitar uno nuevo desde la página de recuperación de descargas." }), mandatory: true },
  { ...tpl("ORDER_CANCELLED", "Cancelación de pedido", "Pedido cancelado · {{ORDER_NUMBER}}", "Tu pedido fue cancelado.", "Hola {{CUSTOMER_NAME}},\n\nEl pedido {{ORDER_NUMBER}} fue cancelado. Si realizaste un pago, nuestro equipo revisará el caso.", "", "NONE"), mandatory: false },
  { ...tpl("ACCOUNT_VERIFICATION", "Bienvenida y verificación de cuenta", "Verifica tu cuenta en Pao Barzallo", "Confirma tu correo.", "Hola {{CUSTOMER_NAME}},\n\nGracias por crear tu cuenta. Confirma tu correo electrónico con el siguiente enlace.", "Verificar mi correo", "VERIFY_URL"), mandatory: true },
  { ...tpl("PASSWORD_RESET", "Recuperación de contraseña", "Restablece tu contraseña", "Recupera tu acceso.", "Hola {{CUSTOMER_NAME}},\n\nRecibimos una solicitud para restablecer tu contraseña. El enlace vence en 1 hora y solo puede usarse una vez.", "Restablecer contraseña", "RESET_URL"), mandatory: true },
  { ...tpl("PASSWORD_CHANGED", "Confirmación de cambio de contraseña", "Tu contraseña fue actualizada", "Contraseña actualizada.", "Hola {{CUSTOMER_NAME}},\n\nTu contraseña se actualizó correctamente. Si no reconoces este cambio, contáctanos.", "", "NONE"), mandatory: true },
  { ...tpl("DOWNLOAD_ACCESS_RENEWED", "Renovación de acceso a descargas", "Tu acceso de descarga está listo", "Nuevo enlace de descarga.", "Hola {{CUSTOMER_NAME}},\n\nGeneramos un nuevo enlace de acceso para tu pedido {{ORDER_NUMBER}}.\n\n{{DOWNLOAD_LINKS}}", "Descargar mi compra", "DOWNLOAD_URL"), mandatory: false },
  { ...tpl("BOOKING_RECEIVED", "Reserva recibida", "Recibimos tu reserva {{BOOKING_NUMBER}}", "Tu reserva está pendiente de pago.", "Hola {{CUSTOMER_NAME}},\n\nRecibimos tu reserva {{BOOKING_NUMBER}} para {{BOOKING_SERVICE}} el {{BOOKING_DATE}} a las {{BOOKING_TIME}} ({{BOOKING_TIMEZONE}}), con duración de {{BOOKING_DURATION}} y modalidad {{BOOKING_MODALITY}}.\n\nPedido asociado: {{ORDER_NUMBER}} · Total: {{TOTAL}} {{CURRENCY}}.\n\nEl horario queda bloqueado temporalmente hasta completar el pago. Si el pago no se confirma antes del vencimiento, la reserva expirará y el horario será liberado.", "Ver mi asesoría", "BOOKING_URL"), mandatory: false },
  { ...tpl("BOOKING_CONFIRMED", "Reserva confirmada", "Reserva confirmada · {{BOOKING_NUMBER}}", "Tu reserva está confirmada.", "Hola {{CUSTOMER_NAME}},\n\nConfirmamos tu reserva {{BOOKING_NUMBER}} para {{BOOKING_SERVICE}} el {{BOOKING_DATE}} a las {{BOOKING_TIME}} ({{BOOKING_TIMEZONE}}), con duración de {{BOOKING_DURATION}} y modalidad {{BOOKING_MODALITY}}.\n\nPedido: {{ORDER_NUMBER}} · Pago: {{PAYMENT_STATUS}} · Total: {{TOTAL}} {{CURRENCY}}.\n\nPuedes descargar la invitación de calendario y consultar el detalle desde tu cuenta.", "Ver mi asesoría", "BOOKING_URL", { secondaryText: "Este correo no sincroniza automáticamente calendarios externos; la invitación .ics se descarga desde tu cuenta." }), mandatory: false },
  { ...tpl("BOOKING_RESCHEDULED", "Reserva reprogramada", "Reserva reprogramada · {{BOOKING_NUMBER}}", "Tu reserva fue reprogramada.", "Hola {{CUSTOMER_NAME}},\n\nTu reserva {{BOOKING_NUMBER}} de {{BOOKING_SERVICE}} fue reprogramada para el {{BOOKING_DATE}} a las {{BOOKING_TIME}} ({{BOOKING_TIMEZONE}}), con duración de {{BOOKING_DURATION}}.\n\nEl horario anterior quedó liberado y la información financiera original se conserva sin cambios.", "Ver mi asesoría", "BOOKING_URL"), mandatory: false },
  { ...tpl("BOOKING_CANCELLED", "Reserva cancelada", "Reserva cancelada · {{BOOKING_NUMBER}}", "Tu reserva fue cancelada.", "Hola {{CUSTOMER_NAME}},\n\nTu reserva {{BOOKING_NUMBER}} de {{BOOKING_SERVICE}} del {{BOOKING_DATE}} a las {{BOOKING_TIME}} fue cancelada y el horario quedó liberado.\n\nSi la reserva estaba pagada, el caso queda registrado para revisión administrativa. La cancelación no ejecuta automáticamente un reembolso.", "", "NONE"), mandatory: false },
  { ...tpl("BOOKING_REMINDER", "Recordatorio de reserva", "Recordatorio de tu reserva · {{BOOKING_NUMBER}}", "Tu reserva está próxima.", "Hola {{CUSTOMER_NAME}},\n\nTe recordamos tu reserva {{BOOKING_NUMBER}} de {{BOOKING_SERVICE}} el {{BOOKING_DATE}} a las {{BOOKING_TIME}} ({{BOOKING_TIMEZONE}}), con duración de {{BOOKING_DURATION}} y modalidad {{BOOKING_MODALITY}}.", "Ver mi asesoría", "BOOKING_URL"), mandatory: false },
  { ...tpl("BOOKING_MEETING_LINK", "Enlace de reunión disponible", "Enlace de reunión disponible · {{BOOKING_NUMBER}}", "Tu enlace de reunión está listo.", "Hola {{CUSTOMER_NAME}},\n\nEl enlace autorizado para tu reserva {{BOOKING_NUMBER}} de {{BOOKING_SERVICE}} del {{BOOKING_DATE}} a las {{BOOKING_TIME}} ({{BOOKING_TIMEZONE}}) ya está disponible.\n\nEnlace de reunión: {{MEETING_URL}}\n\nEste enlace es privado. No lo compartas con terceros no autorizados.", "Ingresar a la reunión", "MEETING_URL", { secondaryText: "Si no reconoces esta cita o el enlace no corresponde, contacta al negocio antes de ingresar." }), mandatory: false },
  { ...tpl("BOOKING_FOLLOW_UP", "Seguimiento posterior a la asesoría", "Cómo fue tu asesoría · {{BOOKING_NUMBER}}", "Gracias por tu asesoría.", "Hola {{CUSTOMER_NAME}},\n\nGracias por asistir a tu asesoría {{BOOKING_NUMBER}} de {{BOOKING_SERVICE}}. Este es un recordatorio de seguimiento posterior a la sesión.", "Ver mi asesoría", "BOOKING_URL"), mandatory: false },
];
