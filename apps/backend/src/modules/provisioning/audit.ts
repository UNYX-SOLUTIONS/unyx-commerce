import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";

type AuditClient = Pick<typeof prisma, "adminAuditLog">;

export interface AdminAuditInput {
  action: string;
  actor: string;
  actorUserId?: string | null;
  tenantId?: string | null;
  siteId?: string | null;
  targetUserId?: string | null;
  metadata?: Record<string, unknown>;
}

/** Registra auditoría administrativa; metadata nunca debe contener contraseñas, tokens ni credenciales. */
export async function recordAdminAudit(input: AdminAuditInput, client: AuditClient = prisma): Promise<void> {
  await client.adminAuditLog.create({
    data: {
      action: input.action,
      actor: input.actor,
      actorUserId: input.actorUserId ?? null,
      tenantId: input.tenantId ?? null,
      siteId: input.siteId ?? null,
      targetUserId: input.targetUserId ?? null,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
}
