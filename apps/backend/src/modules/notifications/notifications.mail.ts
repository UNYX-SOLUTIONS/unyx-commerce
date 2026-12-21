import nodemailer from "nodemailer";
import { env } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";

export interface SmtpConfigContext { host: string; port: number; secure: boolean; username: string | null; password: string | null; fromName: string; fromEmail: string; replyToEmail: string | null; environment: "SANDBOX" | "PRODUCTION" }
export function assertSmtpHostAllowed(host: string, port: number) {
  const normalized = host.trim().toLowerCase();
  const allowed = env.SMTP_ALLOWED_HOSTS.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(normalized)) throw new AppError(400, "SMTP_HOST_NOT_ALLOWED", `Host SMTP no permitido. Permitidos: ${allowed.join(", ")}`);
  if (![25, 465, 587, 1025, 2525].includes(port)) throw new AppError(400, "SMTP_PORT_NOT_ALLOWED", "Puerto SMTP no permitido");
}
export function assertSmtpEnvironmentAllowed(environment: "SANDBOX" | "PRODUCTION") {
  if (environment === "PRODUCTION") throw new AppError(403, "SMTP_PRODUCTION_BLOCKED", "El envío SMTP de producción está bloqueado en Fase 7B");
  if (!env.NOTIFICATIONS_SANDBOX_ENABLED) throw new AppError(403, "NOTIFICATIONS_SANDBOX_DISABLED", "Las notificaciones Sandbox no están habilitadas");
}
export class SmtpMailTransport {
  async verify(config: SmtpConfigContext) {
    assertSmtpEnvironmentAllowed(config.environment);
    assertSmtpHostAllowed(config.host, config.port);
    const transporter = this.transporter(config);
    await transporter.verify();
    return { ok: true, message: `Conexión SMTP verificada con ${config.host}:${config.port} (entorno Sandbox local)` };
  }
  private transporter(config: SmtpConfigContext) {
    return nodemailer.createTransport({ host: config.host, port: config.port, secure: config.secure, auth: config.username ? { user: config.username, pass: config.password ?? "" } : undefined, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000, tls: { rejectUnauthorized: false } });
  }
  async send(config: SmtpConfigContext, message: { to: string; toName?: string; subject: string; html: string; text: string }) {
    assertSmtpEnvironmentAllowed(config.environment);
    assertSmtpHostAllowed(config.host, config.port);
    const transporter = this.transporter(config);
    const result = await transporter.sendMail({ from: { name: config.fromName, address: config.fromEmail }, to: message.toName ? { name: message.toName, address: message.to } : message.to, replyTo: config.replyToEmail ?? undefined, subject: message.subject, html: message.html, text: message.text, headers: { "X-UNYX-Environment": config.environment } });
    return { messageId: result.messageId ?? null };
  }
}
export const smtpTransport = new SmtpMailTransport();
