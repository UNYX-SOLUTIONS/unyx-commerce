import type { UserRole } from "@prisma/client";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        name: string;
        role: UserRole;
        tenantId: string | null;
        tenant: {
          id: string;
          name: string;
          slug: string;
        } | null;
      };
    }
  }
}

export {};
